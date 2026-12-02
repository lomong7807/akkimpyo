package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerRole;
import io.swagger.v3.oas.annotations.media.Schema;
import tools.jackson.databind.JsonNode;

/**
 * 구성원 권한 바꾸기의 본문(계약 3절 {@code PUT /members/{userId}/role}, #613). 값은 {@code MEMBER}와 {@code VIEWER}의 글자만
 * 받는다(ADR 002 2절, 다른 형이나 소문자로 바꿔 받지 않는다). 소유자로 바꾸는 것은 서비스가 거부한다.
 */
record MemberRoleRequest(@Schema(requiredMode = REQUIRED, allowableValues = {"MEMBER", "VIEWER"},
                                 implementation = String.class) JsonNode role) {

    private static final String ROLE = "role";

    /** 읽지 못한 값은 값 없음으로 넘기고 그 까닭을 따로 둔다. 빠졌거나 {@code null}인 것은 서비스가 {@code REQUIRED}로 본다. */
    Read read() {
        if (role == null || role.isNull() || role.isMissingNode()) {
            return new Read(null, false);
        }
        if (role.isString()) {
            String text = role.stringValue();
            for (LedgerRole value : LedgerRole.values()) {
                if (value.name().equals(text)) {
                    return new Read(value, false);
                }
            }
        }
        return new Read(null, true);
    }

    /** @param unreadable 아는 권한의 글자가 아니었다. 서비스가 {@code REQUIRED}로 거부하면 {@code INVALID_FORMAT}으로 바꾼다 */
    record Read(LedgerRole role, boolean unreadable) {

        InvalidRequestException explain(InvalidRequestException rejected) {
            return unreadable && ROLE.equals(rejected.field()) && rejected.code() == FieldErrorCode.REQUIRED
                    ? new InvalidRequestException(ROLE, FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다.")
                    : rejected;
        }
    }
}
