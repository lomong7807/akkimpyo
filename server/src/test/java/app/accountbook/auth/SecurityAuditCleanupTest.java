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
 * 보안 감사 기록의 매일 정리(#567). 기록 시각부터 14일(처리방침의 접근 로그 보관 기간)이 되는 순간부터 대상이다. 대상 판정은
 * 시각 비교라 서울 날짜가 바뀌는 것으로 먼저 지우지 않는다. 행은 테스트의 트랜잭션에서 직접 넣어 롤백된다. 다른 테스트가
 * 커밋하는 기록(2030년, 지금)과 겹치지 않게 2021년에 둔다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
class SecurityAuditCleanupTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    /** 서울 2021-01-10 23:59:59.5. 서울 날짜가 바뀌기 0.5초 전이다. */
    private static final Instant BEFORE_MIDNIGHT =
            LocalDateTime.of(2021, 1, 10, 23, 59, 59, 500_000_000).atZone(SEOUL).toInstant();
    /** 서울 2021-01-11 00:00. */
    private static final Instant MIDNIGHT = LocalDateTime.of(2021, 1, 11, 0, 0).atZone(SEOUL).toInstant();
    private static final Duration FOURTEEN_DAYS = Duration.ofDays(14);
    private static final int BATCH = SecurityAuditCleanup.BATCH_SIZE;

    @Autowired SecurityAuditCleanup cleanup;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient jdbcClient;

    @Test
    void 기록_시각부터_14일에_1마이크로초_모자라면_남기고_14일부터_지운다() {
        UUID late = insert(BEFORE_MIDNIGHT);
        UUID next = insert(MIDNIGHT);

        cleanup.deleteEvents(BEFORE_MIDNIGHT.plus(FOURTEEN_DAYS).minusNanos(1_000), BATCH);
        assertThat(exists(late)).as("서울 2021-01-24 23:59:59.499999, 14일에 1µs 모자람").isTrue();

        cleanup.deleteEvents(BEFORE_MIDNIGHT.plus(FOURTEEN_DAYS), BATCH);
        assertThat(exists(late)).as("서울 2021-01-24 23:59:59.5, 14일").isFalse();
        assertThat(exists(next)).as("서울 날짜는 하루 뒤(1월 11일)지만 0.5초 뒤의 기록이라 아직 14일이 되지 않았다").isTrue();

        cleanup.deleteEvents(MIDNIGHT.plus(FOURTEEN_DAYS), BATCH);
        assertThat(exists(next)).as("서울 2021-01-25 00:00, 14일").isFalse();
    }

    /** 서울 2021-01-25 05:15에 도는 작업은 서울 2021-01-11 05:15까지의 기록을 지우고 그 뒤의 기록은 다음 날 지운다. */
    @Test
    void 매일_도는_작업은_지금부터_14일_전까지의_기록을_지우고_지운_건수만_로그에_남긴다() {
        Instant run = LocalDateTime.of(2021, 1, 25, 5, 15).atZone(SEOUL).toInstant();
        UUID old = insert(MIDNIGHT);
        UUID due = insert(run.minus(FOURTEEN_DAYS));
        UUID kept = insert(run.minus(FOURTEEN_DAYS).plusNanos(1_000));
        clock.stopAt(run);

        try (CapturedLogs logs = CapturedLogs.start()) {
            cleanup.run();

            assertThat(exists(old)).isFalse();
            assertThat(exists(due)).isFalse();
            assertThat(exists(kept)).as("14일에 1µs 모자람").isTrue();
            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.INFO);
                assertThat(event.getFormattedMessage()).matches("security audit cleanup: \\d+ events");
            });
            assertThat(logs.text()).doesNotContain("198.51.100", old.toString());
        }
    }

    /**
     * 탈퇴 영구 삭제(#599)의 줄과 출처 거부의 1분 묶음(#598)도 다른 줄과 같이 기록 시각부터 14일에 지운다. 묶음의 기록 시각은
     * 그 1분의 시작이다.
     */
    @Test
    void 탈퇴_영구_삭제와_출처_거부_묶음의_줄도_14일에_지운다() {
        UUID purge = insert(MIDNIGHT, "WITHDRAWAL_PURGE", "SUCCEEDED", 1);
        UUID origin = insert(MIDNIGHT, "ORIGIN_CHECK", "REJECTED", 1000);
        UUID login = insert(MIDNIGHT, "LOGIN_FAILURE", "WRONG_PASSWORD", 1);

        cleanup.deleteEvents(MIDNIGHT.plus(FOURTEEN_DAYS).minusNanos(1_000), BATCH);
        assertThat(List.of(purge, origin, login)).allSatisfy(id -> assertThat(exists(id)).isTrue());

        cleanup.deleteEvents(MIDNIGHT.plus(FOURTEEN_DAYS), BATCH);
        assertThat(List.of(purge, origin, login)).allSatisfy(id -> assertThat(exists(id)).isFalse());
    }

    @Test
    void 정해진_수씩_나눠_남김없이_지우고_두_번_돌아도_결과가_같다() {
        List<UUID> ids = IntStream.range(0, 5).mapToObj(i -> insert(MIDNIGHT.plusSeconds(i))).toList();
        Instant now = MIDNIGHT.plus(FOURTEEN_DAYS).plusSeconds(10);

        SecurityAuditCleanup.Deleted deleted = cleanup.deleteEvents(now, 2);

        assertThat(ids).allSatisfy(id -> assertThat(exists(id)).isFalse());
        assertThat(deleted.events()).isGreaterThanOrEqualTo(5);
        assertThat(cleanup.deleteEvents(now, 2)).isEqualTo(new SecurityAuditCleanup.Deleted(0));
    }

    @Test
    void 정리가_실패해도_예외를_내지_않고_로그를_남긴다() {
        SecurityAuditCleanup failing = new SecurityAuditCleanup(jdbcClient, new TransactionTemplate(new DatabaseDown()),
                clock);

        try (CapturedLogs logs = CapturedLogs.start()) {
            assertThatNoException().isThrownBy(failing::run);

            assertThat(cleanupEvents(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                assertThat(event.getFormattedMessage()).isEqualTo("security audit cleanup failed");
                assertThat(event.getThrowableProxy().getClassName())
                        .isEqualTo(CannotCreateTransactionException.class.getName());
            });
        }
    }

    // ---------------------------------------------------------------- 도우미

    private UUID insert(Instant occurredAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into security_audit_event (id, kind, outcome, occurred_at, ip)
                values (?, 'LOGIN_FAILURE', 'WRONG_PASSWORD', ?, '198.51.100.21'::inet)
                """, id, Timestamp.from(occurredAt));
        return id;
    }

    private UUID insert(Instant occurredAt, String kind, String outcome, long occurrences) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into security_audit_event (id, kind, outcome, occurred_at, occurrences)
                values (?, ?, ?, ?, ?)
                """, id, kind, outcome, Timestamp.from(occurredAt), occurrences);
        return id;
    }

    private boolean exists(UUID id) {
        return jdbc.queryForObject("select count(*) from security_audit_event where id = ?", Integer.class, id) == 1;
    }

    private static List<ILoggingEvent> cleanupEvents(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(SecurityAuditCleanup.class.getName()))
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
