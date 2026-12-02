package app.accountbook.ledger;

/**
 * 지난 구성원 기록({@code ledger_past_member.reason})의 사유(#612, ADR 009 결정 3). 값 목록은 DB의 CHECK와 같다
 * ({@code SchemaValueMatchTest}).
 */
public enum PastMemberReason {
    /** 스스로 나갔다. */
    LEFT,
    /** 소유자가 내보냈다. 내보내기 전에 만든 초대로는 다시 들어올 수 없다(ADR 009 결정 6). */
    REMOVED
}
