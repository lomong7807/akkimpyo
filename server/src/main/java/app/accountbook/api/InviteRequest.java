package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerRole;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * 초대 만들기의 본문(계약 3절 {@code POST /invites}, #616). 권한은 {@code MEMBER}와 {@code VIEWER}의 글자만, 만료는 정수
 * 1·7·30만 받는다(ADR 002 2절, 다른 형으로 바꿔 받지 않는다). 소유자 권한과 그 밖의 날 수는 서비스가 거부한다.
 */
record InviteRequest(
        @Schema(requiredMode = REQUIRED, allowableValues = {"MEMBER", "VIEWER"}, implementation = String.class)
        JsonNode role,
        @Schema(requiredMode = REQUIRED, implementation = Integer.class, description = "1, 7, 30 가운데 하나(일)")
        JsonNode expiresInDays) {

    private static final String ROLE = "role";
    private static final String EXPIRES_IN_DAYS = "expiresInDays";

    /** 읽지 못한 값은 값 없음으로 넘기고 그 까닭을 따로 둔다. 빠졌거나 {@code null}인 것은 서비스가 {@code REQUIRED}로 본다. */
    Read read() {
        LedgerRole readRole = null;
        boolean roleUnreadable = false;
        if (present(role)) {
            if (role.isString()) {
                for (LedgerRole value : LedgerRole.values()) {
                    if (value.name().equals(role.stringValue())) {
                        readRole = value;
                    }
                }
            }
            roleUnreadable = readRole == null;
        }
        Integer readDays = null;
        boolean daysUnreadable = false;
        if (present(expiresInDays)) {
            if (expiresInDays.isIntegralNumber()) {
                // 정수인데 int 밖이면 1·7·30이 아니므로 그런 값(0)으로 넘겨 서비스가 NOT_ALLOWED로 거부한다.
                readDays = expiresInDays.canConvertToInt() ? expiresInDays.intValue() : 0;
            }
            daysUnreadable = readDays == null;
        }
        return new Read(readRole, roleUnreadable, readDays, daysUnreadable);
    }

    private static boolean present(@Nullable JsonNode node) {
        return node != null && !node.isNull() && !node.isMissingNode();
    }

    /** @param roleUnreadable 아는 권한의 글자가 아니었다. @param daysUnreadable 정수가 아니었다 */
    record Read(@Nullable LedgerRole role, boolean roleUnreadable, @Nullable Integer expiresInDays,
                boolean daysUnreadable) {

        /** 서비스가 {@code REQUIRED}로 거부한 입력란 가운데 읽지 못한 것은 {@code INVALID_FORMAT}으로 바꾼다. */
        InvalidRequestException explain(InvalidRequestException rejected) {
            List<InvalidRequestException> errors = rejected.errors().stream().map(this::explainOne).toList();
            return InvalidRequestException.ofAll(errors);
        }

        private InvalidRequestException explainOne(InvalidRequestException error) {
            boolean unreadable = ROLE.equals(error.field()) && roleUnreadable
                    || EXPIRES_IN_DAYS.equals(error.field()) && daysUnreadable;
            return unreadable && error.code() == FieldErrorCode.REQUIRED
                    ? new InvalidRequestException(error.field(), FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다.")
                    : error;
        }
    }
}
