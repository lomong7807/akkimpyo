package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.transaction.EventMode;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * 거래의 이벤트 소속 바꾸기의 본문(계약 3절 {@code {version, eventMode, eventId}}, #619). 입력란을 하나씩 읽어 여러 칸이
 * 틀려도 모두 알린다. 값을 다른 형으로 바꿔 받지 않는다(ADR 002 2절). {@code eventId}는 {@code INCLUDED}일 때만 준다.
 * 그 이벤트가 장부에 있는지는 서비스가 본다.
 *
 * @param version   바꾸기 전에 본 그 거래의 version
 * @param eventMode {@code AUTO}(기간 규칙으로 되돌림), {@code INCLUDED}(직접 넣음), {@code EXCLUDED}(직접 뺌)
 * @param eventId   넣을 이벤트. {@code INCLUDED}일 때만 준다
 */
record TransactionEventRequest(
        @Schema(requiredMode = REQUIRED, implementation = Long.class, description = "바꾸기 전에 본 version")
        JsonNode version,
        @Schema(requiredMode = REQUIRED, implementation = EventMode.class) JsonNode eventMode,
        @Schema(implementation = UUID.class, description = "eventMode가 INCLUDED일 때만 준다") @Nullable JsonNode eventId) {

    /** 빠지거나 {@code null}이면 {@code REQUIRED}, 그 밖의 읽을 수 없는 값은 {@code INVALID_FORMAT}이다. */
    Change read() {
        List<InvalidRequestException> errors = new ArrayList<>();
        long expected = TransactionUpdateRequest.readVersion(version, errors);
        EventMode mode = mode(errors);
        UUID event = event(mode, errors);
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return new Change(expected, mode, event);
    }

    private EventMode mode(List<InvalidRequestException> errors) {
        if (isAbsent(eventMode)) {
            errors.add(new InvalidRequestException("eventMode", FieldErrorCode.REQUIRED, "값이 없습니다."));
            return null;
        }
        if (eventMode.isString()) {
            String text = eventMode.stringValue();
            if (Arrays.stream(EventMode.values()).anyMatch(mode -> mode.name().equals(text))) {
                return EventMode.valueOf(text);
            }
        }
        errors.add(new InvalidRequestException("eventMode", FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다."));
        return null;
    }

    /** 넣을 때는 있어야 하고, 넣지 않을 때는 없어야 한다. 소속 방식을 읽지 못했으면 형식만 본다. */
    private UUID event(EventMode mode, List<InvalidRequestException> errors) {
        if (isAbsent(eventId)) {
            if (mode == EventMode.INCLUDED) {
                errors.add(new InvalidRequestException("eventId", FieldErrorCode.REQUIRED, "넣을 이벤트가 없습니다."));
            }
            return null;
        }
        if (mode != null && mode != EventMode.INCLUDED) {
            errors.add(new InvalidRequestException("eventId", FieldErrorCode.NOT_ALLOWED, "이벤트에 넣을 때만 줍니다."));
            return null;
        }
        if (eventId.isString() && TransactionRequest.UUID_TEXT.matcher(eventId.stringValue()).matches()) {
            return UUID.fromString(eventId.stringValue());
        }
        errors.add(new InvalidRequestException("eventId", FieldErrorCode.INVALID_FORMAT, "읽을 수 없는 값입니다."));
        return null;
    }

    private static boolean isAbsent(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode();
    }

    /** 읽은 본문. 오류가 없을 때만 만든다. */
    record Change(long expectedVersion, EventMode eventMode, UUID eventId) {
    }
}
