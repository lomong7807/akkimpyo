package app.accountbook.transaction;

import app.accountbook.ledger.LedgerContentPurge;
import java.util.UUID;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 장부 한 개의 변경 이력과 거래를 지운다(#506). 이력, 거래 순이고 라인은 거래와 같이 지워진다. 부른 쪽의 트랜잭션에 참여한다. */
@Component
@Order(LedgerContentPurge.TRANSACTIONS)
class TransactionLedgerPurge implements LedgerContentPurge {

    private final TransactionPurgeRepository purgeRepository;

    TransactionLedgerPurge(TransactionPurgeRepository purgeRepository) {
        this.purgeRepository = purgeRepository;
    }

    @Override
    public void purge(UUID ledgerId) {
        purgeRepository.deleteLogsOfLedger(ledgerId);
        purgeRepository.deleteTransactionsOfLedger(ledgerId);
    }
}
