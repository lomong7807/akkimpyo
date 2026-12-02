package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/**
 * 소유권 넘기기의 본문(계약 3절 {@code POST /transfer-ownership}, #615). 받는 사람의 사용자 id를 36자 표준 표기의 글자로만
 * 받는다({@link TransactionRequest#UUID_TEXT}). 이 장부의 구성원인지는 서비스가 본다.
 */
record OwnershipTransferRequest(@Schema(requiredMode = REQUIRED, format = "uuid",
                                        implementation = String.class) JsonNode userId) {

    private static final String USER_ID = "userId";

    /** 읽지 못한 값은 값 없음으로 넘기고 그 까닭을 따로 둔다. 빠졌거나 {@code null}인 것은 서비스가 {@code REQUIRED}로 본다. */
    Read read() {
        if (userId == null || userId.isNull() || userId.isMissingNode()) {
            return new Read(null, false);
        }
        if (userId.isString() && TransactionRequest.UUID_TEXT.matcher(userId.stringValue()).matches()) {
            return new Read(UUID.fromString(userId.stringValue()), false);
        }
        return new Read(null, true);
    }

    /** @param unreadable 사용자 id의 글자가 아니었다. 서비스가 {@code REQUIRED}로 거부하면 {@code INVALID_FORMAT}으로 바꾼다 */
    record Read(UUID userId, boolean unreadable) {

        InvalidRequestException explain(InvalidRequestException rejected) {
            return unreadable && USER_ID.equals(rejected.field()) && rejected.code() == FieldErrorCode.REQUIRED
                    ? new InvalidRequestException(USER_ID, FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다.")
                    : rejected;
        }
    }
}
