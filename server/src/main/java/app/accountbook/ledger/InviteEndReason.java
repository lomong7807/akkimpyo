package app.accountbook.ledger;

/** 초대가 끝난 이유(ADR 009 결정 7, 계약 6절 4번). DB의 {@code ck_ledger_invite_end_reason_values}와 같다. */
public enum InviteEndReason {
    /** 소유자가 취소했다. */
    CANCELED,
    /** 소유권이 넘어가 그 장부의 끝나지 않은 초대를 모두 끝냈다(S6). */
    OWNERSHIP_TRANSFERRED,
    /** 장부가 삭제되어 그 장부의 끝나지 않은 초대를 모두 끝냈다(S5). */
    LEDGER_DELETED
}
