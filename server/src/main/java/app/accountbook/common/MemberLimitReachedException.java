package app.accountbook.common;

/**
 * 장부의 구성원이 정원(20명, P-303)이라 초대를 만들거나 참여할 수 없다(계약 5절). API는 409 {@code MEMBER_LIMIT_REACHED}로
 * 답하고 문구는 응답에 싣지 않는다. 아무것도 바꾸지 않는다.
 */
public class MemberLimitReachedException extends RuntimeException {

    public MemberLimitReachedException() {
        super("장부의 구성원이 가득 찼어요.");
    }
}
