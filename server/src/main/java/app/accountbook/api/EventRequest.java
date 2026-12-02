package app.accountbook.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.event.EventCommand;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.JsonNode;

/**
 * 이벤트 만들기·고치기 요청의 본문(계약 3절 {@code EventRequest}, #611). 입력란을 하나씩 읽어 여러 칸이 틀려도 모두 알린다.
 * 값을 다른 형으로 바꿔 받지 않는다(ADR 002 2절): 날짜는 {@code YYYY-MM-DD}, 시각은 {@code HH:mm} 글자이고 반복 거래 제외는
 * JSON 참거짓이다. 글자 수, 범위, 종료가 시작보다 뒤인지, 겹침은 서비스가 본다.
 */
record EventRequest(@Schema(requiredMode = REQUIRED, implementation = String.class) JsonNode name,
                    @Schema(requiredMode = REQUIRED, implementation = LocalDate.class) JsonNode startDate,
                    @Schema(requiredMode = REQUIRED, implementation = String.class,
                            pattern = TransactionRequest.TIME_PATTERN) JsonNode startTime,
                    @Schema(requiredMode = REQUIRED, implementation = LocalDate.class) JsonNode endDate,
                    @Schema(requiredMode = REQUIRED, implementation = String.class,
                            pattern = TransactionRequest.TIME_PATTERN) JsonNode endTime,
                    @Schema(implementation = Boolean.class,
                            description = "없거나 null이면 true")
                    @Nullable JsonNode excludeRecurring) {

    private static final Pattern TIME = Pattern.compile(TransactionRequest.TIME_PATTERN);

    /**
     * 읽지 못한 입력란은 값 없음으로 넘기고 그 까닭을 따로 둔다. 빠졌거나 {@code null}인 것은 서비스가 {@code REQUIRED}로
     * 본다. 반복 거래 제외만 빠졌거나 {@code null}이면 참이다.
     */
    Read read() {
        Map<String, FieldErrorCode> unreadable = new LinkedHashMap<>();
        String nameText = text("name", name, unreadable);
        LocalDate start = date("startDate", startDate, unreadable);
        LocalTime startAt = time("startTime", startTime, unreadable);
        LocalDate end = date("endDate", endDate, unreadable);
        LocalTime endAt = time("endTime", endTime, unreadable);
        return new Read(new EventCommand(nameText, start, startAt, end, endAt, excludeRecurring(unreadable)),
                unreadable);
    }

    private Boolean excludeRecurring(Map<String, FieldErrorCode> unreadable) {
        if (isAbsent(excludeRecurring)) {
            return true;
        }
        if (excludeRecurring.isBoolean()) {
            return excludeRecurring.booleanValue();
        }
        unreadable.put("excludeRecurring", FieldErrorCode.INVALID_FORMAT);
        return null;
    }

    private static String text(String field, JsonNode node, Map<String, FieldErrorCode> unreadable) {
        if (isAbsent(node)) {
            return null;
        }
        if (node.isString()) {
            return node.stringValue();
        }
        unreadable.put(field, FieldErrorCode.INVALID_FORMAT);
        return null;
    }

    /** 있는 날짜만 받는다(2026-02-30은 아니다). 시각이 붙은 것은 받지 않는다(계좌 기준일과 같다). */
    private static LocalDate date(String field, JsonNode node, Map<String, FieldErrorCode> unreadable) {
        String text = text(field, node, unreadable);
        if (text == null) {
            return null;
        }
        if (TransactionRequest.DATE.matcher(text).matches()) {
            try {
                return LocalDate.parse(text);
            } catch (DateTimeParseException e) {
                // 아래에서 형식 오류로 알린다.
            }
        }
        unreadable.put(field, FieldErrorCode.INVALID_FORMAT);
        return null;
    }

    /** {@code HH:mm}만 받는다(거래 시각과 같다). 초가 붙은 것과 24:00은 아니다. */
    private static LocalTime time(String field, JsonNode node, Map<String, FieldErrorCode> unreadable) {
        String text = text(field, node, unreadable);
        if (text == null) {
            return null;
        }
        if (TIME.matcher(text).matches()) {
            try {
                return LocalTime.parse(text);
            } catch (DateTimeParseException e) {
                // 아래에서 형식 오류로 알린다.
            }
        }
        unreadable.put(field, FieldErrorCode.INVALID_FORMAT);
        return null;
    }

    private static boolean isAbsent(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode();
    }

    /**
     * @param command    서비스에 넘길 값. 읽지 못한 입력란은 {@code null}이라 서비스가 반드시 거부한다
     * @param unreadable 읽지 못한 입력란과 그 까닭
     */
    record Read(EventCommand command, Map<String, FieldErrorCode> unreadable) {

        /** 서비스는 읽지 못한 입력란을 값 없음({@code REQUIRED})으로 본다. 그 입력란은 읽지 못한 까닭으로 바꾼다. */
        InvalidRequestException explain(InvalidRequestException rejected) {
            return InvalidRequestException.ofAll(rejected.errors().stream()
                    .map(error -> unreadable.containsKey(error.field())
                            ? new InvalidRequestException(error.field(), unreadable.get(error.field()),
                                    "읽을 수 없는 값입니다.")
                            : error)
                    .toList());
        }
    }
}
