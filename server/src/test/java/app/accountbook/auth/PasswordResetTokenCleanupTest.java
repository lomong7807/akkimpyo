package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 쓴 비밀번호 재설정 토큰과 만료된 토큰의 매일 정리(#503). 만료는 만든 시각부터 30분이고(P-107) 그 시각부터 대상이다. 요청은
 * 테스트의 트랜잭션에서 돌아 롤백되므로 메일은 나가지 않는다. 다른 테스트가 커밋하는 토큰(2030년)과 겹치지 않게 2021년에 만든다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
class PasswordResetTokenCleanupTest {

    /** 서울 23:45. 만료는 서울의 다음 날 00:15다. */
    private static final Instant CREATED = Instant.parse("2021-01-10T14:45:00Z");
    private static final Instant EXPIRY = CREATED.plus(Duration.ofMinutes(30));
    private static final int BATCH = PasswordResetTokenCleanup.BATCH_SIZE;

    @Autowired PasswordResetTokenCleanup cleanup;
    @Autowired PasswordResetService service;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient jdbcClient;

    private UUID userId;

    @BeforeEach
    void setUp() {
        clock.stopAt(CREATED);
        userId = RefreshTokenRows.insertUser(jdbc);
    }

    @Test
    void 만든_지_29분_59초에는_남기고_30분부터_지운다() {
        service.request(emailOf(userId));
        assertThat(LocalDateTime.ofInstant(expiresAt(userId), ZoneId.of("Asia/Seoul")))
                .isEqualTo(LocalDateTime.of(2021, 1, 11, 0, 15));

        cleanup.deleteTokens(CREATED.plus(Duration.ofMinutes(29)).plusSeconds(59), BATCH);
        assertThat(tokenCount(userId)).as("29분 59초").isOne();

        cleanup.deleteTokens(EXPIRY, BATCH);
        assertThat(tokenCount(userId)).as("30분").isZero();
        assertThat(jdbc.queryForObject("select count(*) from users where id = ?", Integer.class, userId))
                .as("사용자는 지우지 않는다").isOne();
    }

    @Test
    void 새_비밀번호를_저장한_토큰은_만료_전이어도_지운다() {
        service.request(emailOf(userId));
        jdbc.update("update password_reset_token set used_at = ? where user_id = ?",
                Timestamp.from(CREATED.plusSeconds(300)), userId);

        cleanup.deleteTokens(CREATED.plusSeconds(301), BATCH);

        assertThat(tokenCount(userId)).isZero();
    }

    @Test
    void 정해진_수씩_나눠_남김없이_지우고_두_번_돌아도_결과가_같다() {
        List<UUID> owners = IntStream.range(0, 5).mapToObj(i -> RefreshTokenRows.insertUser(jdbc)).toList();
        owners.forEach(owner -> service.request(emailOf(owner)));
        assertThat(owners).allSatisfy(owner -> assertThat(tokenCount(owner)).isOne());

        PasswordResetTokenCleanup.Deleted deleted = cleanup.deleteTokens(EXPIRY, 2);

        assertThat(owners).allSatisfy(owner -> assertThat(tokenCount(owner)).isZero());
        assertThat(deleted.tokens()).isGreaterThanOrEqualTo(5);
        assertThat(cleanup.deleteTokens(EXPIRY, 2)).isEqualTo(new PasswordResetTokenCleanup.Deleted(0));
    }

    @Test
    void 매일_도는_작업은_지운_건수만_로그에_남기고_사용자와_이메일과_해시는_남기지_않는다() {
        service.request(emailOf(userId));
        String hash = jdbc.queryForObject("select encode(token_hash, 'hex') from password_reset_token where user_id = ?",
                String.class, userId);
        clock.stopAt(EXPIRY);

        try (CapturedLogs logs = CapturedLogs.start()) {
            cleanup.run();

            assertThat(tokenCount(userId)).isZero();
            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.INFO);
                assertThat(event.getFormattedMessage()).matches("password reset token cleanup: \\d+ tokens");
            });
            assertThat(logs.text()).doesNotContain(userId.toString(), emailOf(userId)).doesNotContainIgnoringCase(hash);
        }
    }

    @Test
    void 정리가_실패해도_예외를_내지_않고_로그를_남긴다() {
        PasswordResetTokenCleanup failing = new PasswordResetTokenCleanup(jdbcClient,
                new TransactionTemplate(new DatabaseDown()), clock);

        try (CapturedLogs logs = CapturedLogs.start()) {
            assertThatNoException().isThrownBy(failing::run);

            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                assertThat(event.getFormattedMessage()).isEqualTo("password reset token cleanup failed");
                assertThat(event.getThrowableProxy().getClassName())
                        .isEqualTo(CannotCreateTransactionException.class.getName());
            });
        }
    }

    // ---------------------------------------------------------------- 도우미

    private String emailOf(UUID id) {
        return jdbc.queryForObject("select email from users where id = ?", String.class, id);
    }

    private int tokenCount(UUID id) {
        return jdbc.queryForObject("select count(*) from password_reset_token where user_id = ?", Integer.class, id);
    }

    private Instant expiresAt(UUID id) {
        return jdbc.queryForObject("select expires_at from password_reset_token where user_id = ?", Timestamp.class, id)
                .toInstant();
    }

    private static List<ILoggingEvent> cleanupEvents(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(PasswordResetTokenCleanup.class.getName()))
                .toList();
    }

    /** 트랜잭션을 시작할 수 없는(DB에 닿지 않는) 트랜잭션 관리자. */
    private static final class DatabaseDown implements PlatformTransactionManager {

        @Override
        public TransactionStatus getTransaction(TransactionDefinition definition) {
            throw new CannotCreateTransactionException("DB에 닿지 않는다");
        }

        @Override
        public void commit(TransactionStatus status) {
        }

        @Override
        public void rollback(TransactionStatus status) {
        }
    }
}
