package app.accountbook.common;

/**
 * 참여하려는 초대를 지금 쓸 수 없다(계약 2절 {@code POST /invites/accept}, 5절, #617). API는 이유마다 409
 * {@code INVITE_EXPIRED}·{@code INVITE_CANCELED}·{@code INVITE_UNUSABLE}로 답하고 문구는 응답에 싣지 않는다. 문구와
 * 이유에 토큰과 코드를 넣지 않는다. 아무것도 바꾸지 않는다. 정원이 찬 것은 {@link MemberLimitReachedException}이다.
 */
public class InviteNotUsableException extends RuntimeException {

    private final Reason reason;

    public InviteNotUsableException(Reason reason) {
        super("쓸 수 없는 초대예요: " + reason);
        this.reason = reason;
    }

    public Reason reason() {
        return reason;
    }

    public enum Reason {
        /** 만료 시각이 지났다. */
        EXPIRED,
        /** 소유자가 취소했다. */
        CANCELED,
        /** 장부 삭제, 소유권 이전, 초대한 사람의 탈퇴 유예, 내보내진 사람이 내보내기 전에 만든 초대(ADR 009 결정 7). */
        UNUSABLE
    }
}
