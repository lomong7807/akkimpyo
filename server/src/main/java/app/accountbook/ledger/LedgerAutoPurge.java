package app.accountbook.ledger;

import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionLog;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 삭제한 지 30일이 지난 장부를 매일 한 번 영구 삭제한다(#614, ADR 009 결정 4, F-807). 대상 판정은 시각 비교라 장부
 * 시간대를 쓰지 않는다. 작업이 도는 때만 Asia/Seoul로 정한다. 그래서 실제 삭제는 {@code deletedAt + 30일}부터 최대 하루
 * 늦다.
 *
 * <p>장부마다 각자의 트랜잭션에서 장부 행을 {@link LedgerRepository#lockForMemberChange}로 잠근 뒤 삭제 시각을 다시 읽고,
 * 그사이 복구됐거나 이미 지워졌으면 건너뛴다. 복구·삭제·구성원 바꾸기와 탈퇴 영구 삭제가 같은 장부 행 잠금을 쓴다. 지우기는
 * 탈퇴 영구 삭제와 같은 {@link LedgerPurge}이고, 같은 트랜잭션에서 삭제 기록 한 줄(장부 id와 시각, 이름이나 내용 없음)을
 * 커밋 뒤에 쓴다(ADR 008 결정 8, #140). 지운 장부는 다시 대상이 되지 않으므로 두 번 돌아도 결과가 같다. 한 장부가 실패하면
 * 그 장부만 되돌리고 다음 장부로 넘어가며 다음 날 다시 시도한다. 로그에는 건수와 실패한 장부 id만 남긴다.
 *
 * <p>공개 메서드가 없다. 스케줄러만 부르고 API가 부를 수 없게 한다(ServiceMethodInventoryTest).
 */
@Component
public class LedgerAutoPurge {

    /** 삭제된 장부를 두는 기간(ADR 009 결정 4). 응답의 {@code purgeAt}도 이 값으로 계산한다. */
    public static final Duration RETENTION = Duration.ofDays(30);

    /**
     * 매일 04:15. 휴지통 자동 삭제(04:00), refresh token 정리(04:30), 비밀번호 재설정 토큰 정리(04:45), 탈퇴 영구
     * 삭제(05:00)와 겹치지 않게 둔다. 설정 {@code accountbook.ledger-purge.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String CRON = "0 15 4 * * *";
    static final String ZONE = "Asia/Seoul";

    private static final Logger log = LoggerFactory.getLogger(LedgerAutoPurge.class);

    private final LedgerRepository ledgerRepository;
    private final LedgerPurge ledgerPurge;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final DeletionLog deletionLog;

    LedgerAutoPurge(LedgerRepository ledgerRepository, LedgerPurge ledgerPurge, TransactionTemplate transactionTemplate,
                    Clock clock, DeletionLog deletionLog) {
        this.ledgerRepository = ledgerRepository;
        this.ledgerPurge = ledgerPurge;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.deletionLog = deletionLog;
    }

    @Scheduled(cron = "${accountbook.ledger-purge.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            Result result = purgeExpired(clock.instant().truncatedTo(ChronoUnit.MICROS));
            log.info("ledger auto purge: {} purged, {} skipped, failed ledgers {}", result.purged(), result.skipped(),
                    result.failed());
        } catch (RuntimeException e) {
            log.error("ledger auto purge failed", e);
        }
    }

    /**
     * {@code now - 30일} 이전(같은 시각 포함)에 삭제한 장부를 하나씩 지운다.
     *
     * @param now 삭제 기록의 시각이기도 하다
     */
    Result purgeExpired(Instant now) {
        Instant cutoff = now.minus(RETENTION);
        int purged = 0;
        int skipped = 0;
        List<UUID> failed = new ArrayList<>();
        for (UUID ledgerId : ledgerRepository.findPurgeDue(cutoff)) {
            try {
                if (Boolean.TRUE.equals(transactionTemplate.execute(status -> purge(ledgerId, cutoff, now)))) {
                    purged++;
                } else {
                    skipped++;
                }
            } catch (RuntimeException e) {
                failed.add(ledgerId);
                log.error("ledger auto purge failed: ledger {}", ledgerId, e);
            }
        }
        return new Result(purged, skipped, List.copyOf(failed));
    }

    /** 잠근 뒤에도 기한이 지난 삭제된 장부면 지우고 참이다. 그사이 복구됐거나 지워졌으면 거짓이다. */
    private boolean purge(UUID ledgerId, Instant cutoff, Instant now) {
        if (ledgerRepository.lockForMemberChange(ledgerId).isEmpty()) {
            return false;
        }
        Instant deletedAt = ledgerRepository.findDeletedAt(ledgerId);
        if (deletedAt == null || deletedAt.isAfter(cutoff)) {
            return false;
        }
        ledgerPurge.purge(ledgerId);
        deletionLog.record(DeletionKind.LEDGER_PURGE, ledgerId, now);
        return true;
    }

    /** 지운 장부 수, 그사이 복구돼 건너뛴 장부 수, 실패한 장부 id. */
    record Result(int purged, int skipped, List<UUID> failed) {
    }
}
