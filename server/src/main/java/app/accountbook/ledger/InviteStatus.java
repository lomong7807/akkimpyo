package app.accountbook.ledger;

/** 초대 보기(계약 2절 {@code lookup}, #617)가 알리는 상태. 판정 순서는 ADR 009 결정 7의 표다({@link LedgerInviteService}). */
public enum InviteStatus {
    /** 참여할 수 있다. */
    USABLE,
    /** 이미 그 장부의 구성원이다(로그인한 요청만). */
    ALREADY_MEMBER,
    /** 장부 삭제, 멈춤(초대한 사람의 탈퇴 유예), 소유권 이전, 내보내진 사람이 내보내기 전에 만든 초대. */
    UNUSABLE,
    /** 소유자가 취소했다. */
    CANCELED,
    /** 만료 시각이 지났다. */
    EXPIRED,
    /** 장부의 구성원이 정원(20명)이다. */
    FULL
}
