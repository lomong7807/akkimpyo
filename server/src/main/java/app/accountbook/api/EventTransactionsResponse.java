package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * 이벤트의 거래 목록 또는 넣을 수 있는 거래의 한 쪽(#620, 계약 3절). 거래는 거래 목록(#15)의 항목과 같은 모양이다. 마지막
 * 쪽이면 {@code nextCursor}가 null이다. 합계는 없다(이벤트 상세가 준다).
 *
 * @param nextCursor {@link TransactionCursor}. 같은 목록의 다음 요청에 그대로 보낸다
 */
@Schema(name = "EventTransactionPage")
record EventTransactionsResponse(List<TransactionResponse> items, @Nullable String nextCursor) {

    /** 스프링이 응답 객체를 로그에 남길 때 가맹점, 메모, 이름이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "EventTransactionsResponse[]";
    }
}
