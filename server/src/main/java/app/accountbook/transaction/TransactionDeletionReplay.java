package app.accountbook.transaction;

import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.DeletionReplay;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 거래 완전·자동 삭제의 다시 적용(#140). 자동 삭제({@link TrashAutoPurge})와 같은 문장으로 지우고 기록 한 행만 남긴다(ADR 007,
 * "누가"는 빈다). 휴지통에 넣은 일도 백업 뒤라 되돌아갔을 수 있어 휴지통 밖이어도 지운다.
 */
@Component
class TransactionDeletionReplay implements DeletionReplay {

    private final TransactionPurgeRepository purgeRepository;
    private final ChangeLogRepository changeLogRepository;

    TransactionDeletionReplay(TransactionPurgeRepository purgeRepository, ChangeLogRepository changeLogRepository) {
        this.purgeRepository = purgeRepository;
        this.changeLogRepository = changeLogRepository;
    }

    @Override
    public Set<DeletionKind> kinds() {
        return Set.of(DeletionKind.TRANSACTION_PURGE, DeletionKind.TRANSACTION_AUTO_PURGE);
    }

    @Override
    public boolean holds(UUID targetId) {
        return purgeRepository.lock(targetId).isPresent();
    }

    @Override
    public Outcome apply(DeletionRecord record, LocalDate today) {
        TransactionPurgeRepository.Expired tx = purgeRepository.lock(record.targetId()).orElseThrow();
        ChangeAction action = record.kind() == DeletionKind.TRANSACTION_PURGE ? ChangeAction.PURGE : ChangeAction.AUTO_PURGE;
        purgeRepository.deleteLogs(List.of(tx.getId()));
        purgeRepository.deleteTransactions(List.of(tx.getId()));
        changeLogRepository.save(ChangeLog.of(tx.getId(), tx.getLedgerId(), tx.getVersion() + 1, action, null, null,
                null, null, record.at()));
        return Outcome.APPLIED;
    }
}
