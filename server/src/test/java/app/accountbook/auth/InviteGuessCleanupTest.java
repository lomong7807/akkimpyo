package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.Fixtures;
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
import org.jspecify.annotations.Nullable;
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
 * 초대 추측 실패 횟수의 매일 정리(#617, 계약 6절 5번). 막힘이 끝나고(막힌 적이 없으면 1시간 창이 끝나고) 하루가 되는 순간부터,
 * 그리고 처음 만든 지 14일이 되는 순간부터 지운다. 대상 판정은 시각 비교다. 행은 테스트 트랜잭션에서 직접 넣어 롤백된다.
 * 다른 테스트가 커밋하는 행(2026년)과 겹치지 않게 2021년에 둔다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
class InviteGuessCleanupTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    /** 서울 2021-01-10 23:59:59.5. 서울 날짜가 바뀌기 0.5초 전이다. */
    private static final Instant BEFORE_MIDNIGHT =
            LocalDateTime.of(2021, 1, 10, 23, 59, 59, 500_000_000).atZone(SEOUL).toInstant();
    private static final Duration DAY = Duration.ofDays(1);
    private static final Duration HOUR = Duration.ofHours(1);
    private static final Duration MICRO = Duration.ofNanos(1_000);
    private static final int BATCH = InviteGuessCleanup.BATCH_SIZE;

    @Autowired InviteGuessCleanup cleanup;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient jdbcClient;
    @Autowired Fixtures fixtures;

    @Test
    void 막힘이_끝나고_하루가_되는_순간부터_지우고_1마이크로초_모자라면_남긴다() {
        Instant blockEnd = BEFORE_MIDNIGHT.plus(HOUR);
        String ip = insertIp("198.51.100.1/32", BEFORE_MIDNIGHT, blockEnd, BEFORE_MIDNIGHT);
        UUID user = insertAccount(BEFORE_MIDNIGHT, blockEnd, BEFORE_MIDNIGHT);

        cleanup.deleteRows(blockEnd.plus(DAY).minus(MICRO), BATCH);
        assertThat(ipExists(ip)).as("막힘 끝 + 하루에 1µs 모자람").isTrue();
        assertThat(accountExists(user)).isTrue();

        cleanup.deleteRows(blockEnd.plus(DAY), BATCH);
        assertThat(ipExists(ip)).as("막힘 끝 + 하루").isFalse();
        assertThat(accountExists(user)).isFalse();
    }

    @Test
    void 막힌_적이_없으면_창이_끝나고_하루가_되는_순간부터_지운다() {
        String ip = insertIp("2001:db8:1:2::/64", BEFORE_MIDNIGHT, null, BEFORE_MIDNIGHT);
        Instant windowEnd = BEFORE_MIDNIGHT.plus(HOUR);

        cleanup.deleteRows(windowEnd.plus(DAY).minus(MICRO), BATCH);
        assertThat(ipExists(ip)).as("창 끝 + 하루에 1µs 모자람").isTrue();

        cleanup.deleteRows(windowEnd.plus(DAY), BATCH);
        assertThat(ipExists(ip)).as("창 끝 + 하루").isFalse();
    }

    /** 막힘이 끝난 뒤 다시 틀려 새 창이 열렸으면 늦은 쪽(새 창의 끝)부터 하루를 센다. */
    @Test
    void 막힘이_끝난_뒤_새_창이_열렸으면_그_창이_끝나고_하루를_기다린다() {
        Instant blockEnd = BEFORE_MIDNIGHT.plus(HOUR);
        Instant newWindow = blockEnd.plus(Duration.ofHours(5));
        String ip = insertIp("198.51.100.2/32", newWindow, blockEnd, BEFORE_MIDNIGHT);

        cleanup.deleteRows(newWindow.plus(HOUR).plus(DAY).minus(MICRO), BATCH);
        assertThat(ipExists(ip)).as("막힘 끝 + 하루는 지났지만 새 창 끝 + 하루에 1µs 모자람").isTrue();

        cleanup.deleteRows(newWindow.plus(HOUR).plus(DAY), BATCH);
        assertThat(ipExists(ip)).isFalse();
    }

    /** 매일 틀려 창이 이어지거나 아직 막혀 있어도 처음 만든 지 14일이 되면 지운다(dba). */
    @Test
    void 처음_만든_지_14일이_되면_아직_막혀_있어도_지운다() {
        Instant created = BEFORE_MIDNIGHT;
        Instant now = created.plus(Duration.ofDays(14));
        String ip = insertIp("198.51.100.3/32", now.minus(Duration.ofMinutes(10)), now.plus(HOUR), created);
        UUID user = insertAccount(now.minus(Duration.ofMinutes(10)), now.plus(HOUR), created);
        String younger = insertIp("198.51.100.4/32", now.minus(Duration.ofMinutes(10)), now.plus(HOUR),
                created.plus(MICRO));

        cleanup.deleteRows(now.minus(MICRO), BATCH);
        assertThat(ipExists(ip)).as("14일에 1µs 모자람").isTrue();
        assertThat(accountExists(user)).isTrue();

        cleanup.deleteRows(now, BATCH);
        assertThat(ipExists(ip)).as("14일").isFalse();
        assertThat(accountExists(user)).isFalse();
        assertThat(ipExists(younger)).as("14일에 1µs 모자람").isTrue();
    }

    @Test
    void 정해진_수씩_나눠_남김없이_지우고_두_번_돌아도_결과가_같다() {
        List<String> ips = IntStream.range(0, 5)
                .mapToObj(i -> insertIp("198.51.100." + (10 + i) + "/32", BEFORE_MIDNIGHT, null, BEFORE_MIDNIGHT))
                .toList();
        Instant now = BEFORE_MIDNIGHT.plus(Duration.ofDays(3));

        InviteGuessCleanup.Deleted deleted = cleanup.deleteRows(now, 2);

        assertThat(ips).allSatisfy(ip -> assertThat(ipExists(ip)).isFalse());
        assertThat(deleted.ips()).isGreaterThanOrEqualTo(5);
        assertThat(cleanup.deleteRows(now, 2)).isEqualTo(new InviteGuessCleanup.Deleted(0, 0));
    }

    /** 서울 2021-01-12 05:45에 도는 작업. 그 시각을 시계로 읽고 지운 건수만 로그에 남긴다(IP와 사용자는 남기지 않는다). */
    @Test
    void 매일_도는_작업은_지금의_시계로_지우고_지운_건수만_로그에_남긴다() {
        Instant run = LocalDateTime.of(2021, 1, 12, 5, 45).atZone(SEOUL).toInstant();
        String due = insertIp("198.51.100.30/32", run.minus(DAY).minus(HOUR), null, run.minus(DAY).minus(HOUR));
        String kept = insertIp("198.51.100.31/32", run.minus(DAY).minus(HOUR).plus(MICRO), null,
                run.minus(DAY).minus(HOUR));
        UUID user = insertAccount(run.minus(Duration.ofDays(2)), run.minus(DAY), run.minus(Duration.ofDays(2)));
        clock.stopAt(run);

        try (CapturedLogs logs = CapturedLogs.start()) {
            cleanup.run();

            assertThat(ipExists(due)).isFalse();
            assertThat(ipExists(kept)).isTrue();
            assertThat(accountExists(user)).isFalse();
            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.INFO);
                assertThat(event.getFormattedMessage()).matches("invite guess cleanup: \\d+ accounts, \\d+ ips");
            });
            assertThat(logs.text()).doesNotContain("198.51.100", user.toString());
        }
    }

    @Test
    void 정리가_실패해도_예외를_내지_않고_로그를_남긴다() {
        InviteGuessCleanup failing = new InviteGuessCleanup(jdbcClient, new TransactionTemplate(new DatabaseDown()),
                clock);

        try (CapturedLogs logs = CapturedLogs.start()) {
            assertThatNoException().isThrownBy(failing::run);

            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                assertThat(event.getFormattedMessage()).isEqualTo("invite guess cleanup failed");
                assertThat(event.getThrowableProxy().getClassName())
                        .isEqualTo(CannotCreateTransactionException.class.getName());
            });
        }
    }

    // ---------------------------------------------------------------- 도우미

    private String insertIp(String ip, Instant windowStartedAt, @Nullable Instant blockedUntil, Instant createdAt) {
        jdbc.update("""
                insert into invite_guess_ip (ip, window_started_at, failures, blocked_until, created_at)
                values (cast(? as cidr), ?, 3, ?, ?)
                """, ip, Timestamp.from(windowStartedAt), blockedUntil == null ? null : Timestamp.from(blockedUntil),
                Timestamp.from(createdAt));
        return ip;
    }

    private UUID insertAccount(Instant windowStartedAt, @Nullable Instant blockedUntil, Instant createdAt) {
        UUID user = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com").getId();
        jdbc.update("""
                insert into invite_guess_account (user_id, window_started_at, failures, blocked_until, created_at)
                values (?, ?, 10, ?, ?)
                """, user, Timestamp.from(windowStartedAt), blockedUntil == null ? null : Timestamp.from(blockedUntil),
                Timestamp.from(createdAt));
        return user;
    }

    private boolean ipExists(String ip) {
        return jdbc.queryForObject("select count(*) from invite_guess_ip where ip = cast(? as cidr)", Integer.class,
                ip) == 1;
    }

    private boolean accountExists(UUID user) {
        return jdbc.queryForObject("select count(*) from invite_guess_account where user_id = ?", Integer.class,
                user) == 1;
    }

    private static List<ILoggingEvent> cleanupEvents(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(InviteGuessCleanup.class.getName()))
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
