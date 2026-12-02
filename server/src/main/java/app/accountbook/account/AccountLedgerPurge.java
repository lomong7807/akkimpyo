package app.accountbook.account;

import app.accountbook.ledger.LedgerContentPurge;
import java.util.UUID;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 장부 한 개의 계좌를 지운다(#506). 그 장부의 거래(라인)를 지운 뒤에 불린다. 부른 쪽의 트랜잭션에 참여한다. */
@Component
@Order(LedgerContentPurge.ACCOUNTS)
class AccountLedgerPurge implements LedgerContentPurge {

    private final AccountRepository accountRepository;

    AccountLedgerPurge(AccountRepository accountRepository) {
        this.accountRepository = accountRepository;
    }

    @Override
    public void purge(UUID ledgerId) {
        accountRepository.purgeLedger(ledgerId);
    }
}
