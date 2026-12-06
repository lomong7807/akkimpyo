package app.accountbook.event;

import app.accountbook.transaction.TransactionKey;
import app.accountbook.transaction.TransactionView;
import java.util.List;

/**
 * 이벤트의 거래 목록이나 넣을 수 있는 거래의 한 쪽(F-407, F-408). 거래는 거래 목록과 같은 모양이다.
 *
 * @param next 이 쪽 마지막 거래의 정렬 키. 마지막 쪽이면 null
 */
public record EventTransactions(List<TransactionView> items, TransactionKey next) {
}
