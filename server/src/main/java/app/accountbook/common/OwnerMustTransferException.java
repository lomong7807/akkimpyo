package app.accountbook.common;

/**
 * 소유자는 소유권을 넘긴 뒤에만 장부에서 나갈 수 있다(P-306, 계약 5절). 아무것도 바꾸지 않는다. API는 입력란 없이
 * 409 {@code OWNER_MUST_TRANSFER}로 답한다.
 */
public class OwnerMustTransferException extends RuntimeException {

    public OwnerMustTransferException() {
        super("소유자는 소유권을 넘긴 뒤에 나갈 수 있습니다.");
    }
}
