package app.accountbook.common;

/**
 * 호출자가 속한 살아 있는 마지막 장부라 나갈 수 없다(P-307, 계약 5절). 아무것도 바꾸지 않는다. API는 입력란 없이
 * 409 {@code LAST_LEDGER}로 답한다. 장부 삭제(#614)도 같은 것을 쓴다.
 */
public class LastLedgerException extends RuntimeException {

    public LastLedgerException() {
        super("마지막 장부는 나갈 수 없습니다.");
    }
}
