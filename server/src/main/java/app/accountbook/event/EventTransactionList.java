package app.accountbook.event;

/**
 * 이벤트의 거래 목록에서 고르는 쪽(계약 3절 {@code membership}, F-407). 소속은 지금 이 이벤트에 든 거래({@link
 * EventMembership#RULE}), 제외는 기간 안에서 직접 뺀 지출이다.
 */
public enum EventTransactionList {
    BOUND,
    EXCLUDED
}
