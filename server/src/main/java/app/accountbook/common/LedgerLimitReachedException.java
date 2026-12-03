package app.accountbook.common;

/**
 * 소유자인 장부가 20개라 장부를 더 만들 수 없거나(계약 2절, #664) 소유권을 넘겨받을 수 없다(계약 3절, #753). API는 409
 * {@code LEDGER_LIMIT_REACHED}로 답하고 문구는 응답에 싣지 않는다. 아무것도 바꾸지 않는다.
 */
public class LedgerLimitReachedException extends RuntimeException {

    public LedgerLimitReachedException() {
        super("소유한 장부가 가득 찼어요.");
    }
}
