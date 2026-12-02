package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.NOT_REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.InviteKey;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.List;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * 초대 보기·참여의 본문(계약 2절 {@code lookup}·{@code accept}, #617). 링크 토큰이나 8자리 코드 가운데 하나만 글자로 받는다. 값은
 * 본문으로만 받고(경로·쿼리 아님, ADR 009 결정 7) 오류 문구와 로그에 싣지 않는다. 형식은 보지 않는다(틀린 값은 찾지 못한 것이다).
 */
@Schema(name = "InviteKeyRequest")
record InviteKeyRequest(
        @Schema(requiredMode = NOT_REQUIRED, implementation = String.class,
                description = "초대 링크의 # 뒤 값. code와 함께 보내지 않는다")
        JsonNode token,
        @Schema(requiredMode = NOT_REQUIRED, implementation = String.class,
                description = "8자리 초대 코드(로그인 필요). token과 함께 보내지 않는다")
        JsonNode code) {

    private static final String TOKEN = "token";
    private static final String CODE = "code";

    /** 둘 다 없으면 둘 다 {@code REQUIRED}, 둘 다 있으면 {@code code} {@code NOT_ALLOWED}, 글자가 아니면 {@code INVALID_FORMAT}이다. */
    InviteKey read() {
        List<InvalidRequestException> errors = new ArrayList<>();
        String readToken = text(token, TOKEN, errors);
        String readCode = text(code, CODE, errors);
        if (errors.isEmpty() && readToken == null && readCode == null) {
            errors.add(new InvalidRequestException(TOKEN, FieldErrorCode.REQUIRED, "초대 링크나 코드를 보내 주세요."));
            errors.add(new InvalidRequestException(CODE, FieldErrorCode.REQUIRED, "초대 링크나 코드를 보내 주세요."));
        } else if (errors.isEmpty() && readToken != null && readCode != null) {
            errors.add(new InvalidRequestException(CODE, FieldErrorCode.NOT_ALLOWED,
                    "초대 링크와 코드 가운데 하나만 보내 주세요."));
        }
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return readToken != null ? InviteKey.ofToken(readToken) : InviteKey.ofCode(readCode);
    }

    /** 빠졌거나 {@code null}이면 null. 빈 글자나 글자가 아닌 값은 {@code INVALID_FORMAT}이다. */
    private static @Nullable String text(@Nullable JsonNode node, String field, List<InvalidRequestException> errors) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return null;
        }
        if (!node.isString() || node.stringValue().isEmpty()) {
            errors.add(new InvalidRequestException(field, FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다."));
            return null;
        }
        return node.stringValue();
    }

    /** 스프링이 요청 객체를 로그에 남길 때 토큰과 코드가 나가지 않게 한다. */
    @Override
    public String toString() {
        return "InviteKeyRequest[]";
    }
}
