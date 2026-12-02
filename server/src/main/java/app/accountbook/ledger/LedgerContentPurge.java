package app.accountbook.ledger;

import java.util.UUID;

/**
 * 장부 한 개의 내용을 지운다. ledger가 선언하고 transaction, event, account, category가 구현한다(ADR 004 결정 5).
 * {@link LedgerPurge}가 FK 순서대로 부르도록 구현은 아래 순서 상수를 {@code @Order}로 단다. 트랜잭션을 열지 않고 부른 쪽의
 * 트랜잭션에 참여하며, 권한을 확인하지 않으므로 그 장부를 잠그고 지워도 되는지 확인한 뒤에만 부른다.
 */
public interface LedgerContentPurge {

    /** 변경 이력과 거래(라인은 FK cascade). 라인이 계좌와 카테고리를 가리키므로 가장 먼저다. */
    int TRANSACTIONS = 1;
    /** 이벤트. 거래의 직접 소속(E2)이 이벤트를 가리키므로 거래 다음이다(ADR 010 결정 1). */
    int EVENTS = 2;
    int ACCOUNTS = 3;
    int CATEGORIES = 4;

    void purge(UUID ledgerId);
}
