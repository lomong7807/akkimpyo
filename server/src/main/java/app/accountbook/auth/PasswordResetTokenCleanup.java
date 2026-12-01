package app.accountbook.auth;

import java.time.Clock;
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
 * 쓴(새 비밀번호를 저장한) 비밀번호 재설정 토큰과 만료된 토큰을 매일 한 번 지운다(#503). 만료는 만든 시각부터 30분이고(P-107)
 * 그 시각부터 대상이다. 쓰지 않은 토큰은 새 요청이 지우므로 여기서 지우는 것은 쓴 것과 기한이 지난 것뿐이다. 대상 판정은 시각
 * 비교이고 작업이 도는 날만 Asia/Seoul로 정한다.
 *
 * <p>정해진 수씩 각자의 트랜잭션에서 지운다. 다른 트랜잭션이 잠근 행은 건너뛰고 다음 날 지운다. 로그에는 지운 건수만 남긴다.
 * 실패해도 예외를 스케줄러로 내지 않고 로그만 남긴다. {@link RefreshTokenCleanup}과 같은 모양이다.
 *
 * <p>공개 메서드가 없다. 스케줄러만 부른다(ServiceMethodInventoryTest).
 */
@Component
final class PasswordResetTokenCleanup {

    /**
     * 매일 04:45. 휴지통 자동 삭제(04:00), refresh token 정리(04:30)와 겹치지 않게 둔다. 설정
     * {@code accountbook.password-reset-token-cleanup.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String CRON = "0 45 4 * * *";
    static final String ZONE = "Asia/Seoul";
    /** 한 트랜잭션에서 지우는 토큰 수. */
    static final int BATCH_SIZE = 100;

    private static final Logger log = LoggerFactory.getLogger(PasswordResetTokenCleanup.class);

    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    PasswordResetTokenCleanup(JdbcClient jdbc, TransactionTemplate transactionTemplate, Clock clock) {
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    @Scheduled(cron = "${accountbook.password-reset-token-cleanup.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            Deleted deleted = deleteTokens(clock.instant().truncatedTo(ChronoUnit.MICROS), BATCH_SIZE);
            log.info("password reset token cleanup: {} tokens", deleted.tokens());
        } catch (RuntimeException e) {
            log.error("password reset token cleanup failed", e);
        }
    }

    /** 쓴 토큰과 만료가 {@code now} 이전(같은 시각 포함)인 토큰을 모두 지운다. */
    Deleted deleteTokens(Instant now, int batchSize) {
        int tokens = 0;
        int batch;
        do {
            batch = Objects.requireNonNull(transactionTemplate.execute(status -> deleteBatch(now, batchSize)));
            tokens += batch;
        } while (batch == batchSize);
        return new Deleted(tokens);
    }

    private int deleteBatch(Instant now, int batchSize) {
        List<UUID> ids = jdbc.sql("""
                        select id from password_reset_token where used_at is not null or expires_at <= :now
                         limit :limit for update skip locked
                        """)
                .param("now", now.atOffset(ZoneOffset.UTC)).param("limit", batchSize)
                .query((rs, row) -> rs.getObject("id", UUID.class)).list();
        if (ids.isEmpty()) {
            return 0;
        }
        return jdbc.sql("delete from password_reset_token where id in (:ids)").param("ids", ids).update();
    }

    /** 지운 토큰의 수. */
    record Deleted(int tokens) {
    }
}
