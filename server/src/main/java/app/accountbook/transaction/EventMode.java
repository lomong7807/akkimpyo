package app.accountbook.transaction;

/**
 * 거래의 이벤트 소속 방식(F-405, F-408~F-410, P-405, #619). 값 목록은 {@code ck_transaction_event_mode_values}와 같다.
 */
public enum EventMode {
    /** 기간 규칙으로 판단한다. 지출만 든다(P-405). */
    AUTO,
    /** 직접 넣었다. 기간과 상관없이 그 이벤트에 든다. 지출만 넣을 수 있다. */
    INCLUDED,
    /** 직접 뺐다. 어느 이벤트에도 들지 않는다. */
    EXCLUDED
}
