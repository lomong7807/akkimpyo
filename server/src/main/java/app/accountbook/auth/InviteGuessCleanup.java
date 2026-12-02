package app.accountbook.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 초대 추측의 실패 횟수({@link InviteGuessGuard}, #617)를 매일 한 번 정리한다(계약 6절 5번, dba). 막힘이 끝나고(막힌 적이 없거나
 * 그 뒤에 새 창이 열렸으면 늦은 쪽인 창이 끝나고) {@link #QUIET}이 지난 행과, 처음 만든 지 {@link #CAP}이 된 행을 지운다. 대상
 * 판정은 시각 비교이고 작업이 도는 날만 Asia/Seoul로 정한다. 매일 도므로 한 행은 길어야 14일과 하루 가까이 남는다.
 *
 * <p>정해진 수씩 각자의 트랜잭션에서 지운다. 다른 트랜잭션이 잠근 행(지금 세는 중)은 건너뛰고 다음 날 지운다. 로그에는 지운
 * 건수만 남긴다. 실패해도 예외를 스케줄러로 내지 않고 로그만 남긴다. {@link SecurityAuditCleanup}과 같은 모양이다.
 *
 * <p>공개 메서드가 없다. 스케줄러만 부른다(ServiceMethodInventoryTest).
 */
@Component
final class InviteGuessCleanup {

    /**
     * 매일 05:45. 휴지통 자동 삭제(04:00), 장부 자동 영구 삭제(04:15), refresh token 정리(04:30), 재설정 토큰 정리(04:45), 탈퇴
     * 영구 삭제(05:00), 보안 감사 기록 정리(05:15), 삭제 기록 정리(05:30)와 겹치지 않게 둔다. 설정
     * {@code accountbook.invite-guess-cleanup.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String CRON = "0 45 5 * * *";
    static final String ZONE = "Asia/Seoul";
    /** 막힘(또는 창)이 끝나고 남겨 두는 동안. */
    static final Duration QUIET = Duration.ofDays(1);
    /** 어떤 행도 넘기지 않는 보관 상한. 기획의 접근 로그(IP 포함) 보관 14일과 같다. */
    static final Duration CAP = Duration.ofDays(14);
    /** 한 트랜잭션에서 지우는 행 수. */
    static final int BATCH_SIZE = 100;

    private static final Logger log = LoggerFactory.getLogger(InviteGuessCleanup.class);

    private static final String DELETE_ACCOUNTS = """
            delete from invite_guess_account where user_id in (
                select user_id from invite_guess_account
                 where (blocked_until is null or blocked_until <= :quietCutoff)
                       and window_started_at <= :windowCutoff
                    or created_at <= :capCutoff
                 limit :limit for update skip locked)
            """;
    private static final String DELETE_IPS = """
            delete from invite_guess_ip where ip in (
                select ip from invite_guess_ip
                 where (blocked_until is null or blocked_until <= :quietCutoff)
                       and window_started_at <= :windowCutoff
                    or created_at <= :capCutoff
                 limit :limit for update skip locked)
            """;

    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    InviteGuessCleanup(JdbcClient jdbc, TransactionTemplate transactionTemplate, Clock clock) {
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    @Scheduled(cron = "${accountbook.invite-guess-cleanup.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            Deleted deleted = deleteRows(clock.instant().truncatedTo(ChronoUnit.MICROS), BATCH_SIZE);
            log.info("invite guess cleanup: {} accounts, {} ips", deleted.accounts(), deleted.ips());
        } catch (RuntimeException e) {
            log.error("invite guess cleanup failed", e);
        }
    }

    /**
     * 막힘과 창의 늦은 끝이 {@code now - QUIET} 이전(같은 시각 포함)이거나 만든 시각이 {@code now - CAP} 이전(같은 시각 포함)인
     * 행을 모두 지운다.
     */
    Deleted deleteRows(Instant now, int batchSize) {
        return new Deleted(deleteAll(DELETE_ACCOUNTS, now, batchSize), deleteAll(DELETE_IPS, now, batchSize));
    }

    private int deleteAll(String sql, Instant now, int batchSize) {
        int deleted = 0;
        int batch;
        do {
            batch = Objects.requireNonNull(transactionTemplate.execute(status -> jdbc.sql(sql)
                    .param("quietCutoff", now.minus(QUIET).atOffset(ZoneOffset.UTC))
                    // 창의 끝(첫 실패 + 1시간)이 quietCutoff 이전 ⇔ 창의 시작이 quietCutoff - 1시간 이전.
                    .param("windowCutoff", now.minus(QUIET).minus(InviteGuessGuard.WINDOW).atOffset(ZoneOffset.UTC))
                    .param("capCutoff", now.minus(CAP).atOffset(ZoneOffset.UTC))
                    .param("limit", batchSize).update()));
            deleted += batch;
        } while (batch == batchSize);
        return deleted;
    }

    /** 지운 계정 행과 IP 행의 수. */
    record Deleted(int accounts, int ips) {
    }
}
