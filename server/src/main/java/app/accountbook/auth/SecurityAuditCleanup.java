package app.accountbook.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 보안 감사 기록({@link SecurityAudit}, #567) 가운데 기록 시각부터 14일이 된 줄을 매일 한 번 지운다. 대상 판정은 시각 비교이고
 * 작업이 도는 날만 Asia/Seoul로 정한다. 매일 도므로 한 줄은 길어야 14일과 하루 가까이 남는다.
 *
 * <p>정해진 수씩 각자의 트랜잭션에서 지운다. 다른 트랜잭션이 잠근 행은 건너뛰고 다음 날 지운다. 로그에는 지운 건수만 남긴다.
 * 실패해도 예외를 스케줄러로 내지 않고 로그만 남긴다. {@link PasswordResetTokenCleanup}과 같은 모양이다.
 *
 * <p>공개 메서드가 없다. 스케줄러만 부른다(ServiceMethodInventoryTest).
 */
@Component
final class SecurityAuditCleanup {

    /**
     * 매일 05:15. 휴지통 자동 삭제(04:00), refresh token 정리(04:30), 재설정 토큰 정리(04:45), 탈퇴 영구 삭제(05:00)와 겹치지
     * 않게 둔다. 설정 {@code accountbook.security-audit-cleanup.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String CRON = "0 15 5 * * *";
    static final String ZONE = "Asia/Seoul";
    /**
     * 보관 기간. 기획의 개인정보 처리 기준(docs/planning/03-feature-spec.md)의 "접근 로그(IP 포함) 보관 14일"과 같다.
     * 그 값이 바뀌면 SecurityAuditCleanupScheduleTest가 실패한다.
     */
    static final Duration RETENTION = Duration.ofDays(14);
    /** 한 트랜잭션에서 지우는 줄 수. */
    static final int BATCH_SIZE = 100;

    private static final Logger log = LoggerFactory.getLogger(SecurityAuditCleanup.class);

    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    SecurityAuditCleanup(JdbcClient jdbc, TransactionTemplate transactionTemplate, Clock clock) {
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    @Scheduled(cron = "${accountbook.security-audit-cleanup.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            Deleted deleted = deleteEvents(clock.instant().truncatedTo(ChronoUnit.MICROS), BATCH_SIZE);
            log.info("security audit cleanup: {} events", deleted.events());
        } catch (RuntimeException e) {
            log.error("security audit cleanup failed", e);
        }
    }

    /** 기록 시각이 {@code now - RETENTION} 이전(같은 시각 포함)인 줄을 모두 지운다. */
    Deleted deleteEvents(Instant now, int batchSize) {
        Instant cutoff = now.minus(RETENTION);
        int events = 0;
        int batch;
        do {
            batch = Objects.requireNonNull(transactionTemplate.execute(status -> deleteBatch(cutoff, batchSize)));
            events += batch;
        } while (batch == batchSize);
        return new Deleted(events);
    }

    private int deleteBatch(Instant cutoff, int batchSize) {
        List<UUID> ids = jdbc.sql("""
                        select id from security_audit_event where occurred_at <= :cutoff
                         limit :limit for update skip locked
                        """)
                .param("cutoff", cutoff.atOffset(ZoneOffset.UTC)).param("limit", batchSize)
                .query((rs, row) -> rs.getObject("id", UUID.class)).list();
        if (ids.isEmpty()) {
            return 0;
        }
        return jdbc.sql("delete from security_audit_event where id in (:ids)").param("ids", ids).update();
    }

    /** 지운 줄의 수. */
    record Deleted(int events) {
    }
}
