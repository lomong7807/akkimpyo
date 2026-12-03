package app.accountbook.api;

import app.accountbook.event.Event;
import app.accountbook.event.EventTotal;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;

/**
 * 이벤트 하나(계약 3절 {@code Event}, #611, 목록·만들기·고치기가 같은 모양). 시작과 종료는 장부 시간대의 날짜와
 * {@code HH:mm}이고 기간은 시작 포함·종료 제외다(P-401).
 *
 * @param excludeRecurring 반복 거래를 자동 소속에서 뺀다(P-404). 지금은 저장만 한다
 * @param totalAmount      소속 지출의 합계(P-408, #620). 원 단위이고 환불을 뺀다. 취소·삭제한 거래는 빼고 승인 대기는
 *                         넣는다. 기간 밖에 직접 넣은 거래도 든다. 환불이 더 크면 음수다
 * @param createdAt        서버가 기록한 시각(ADR 002 2절)
 * @param updatedAt        마지막으로 고친 시각. 고친 적이 없으면 {@code createdAt}과 같다
 */
record EventResponse(UUID id, String name, LocalDate startDate,
                     @Schema(pattern = TransactionRequest.TIME_PATTERN) String startTime, LocalDate endDate,
                     @Schema(pattern = TransactionRequest.TIME_PATTERN) String endTime, boolean excludeRecurring,
                     long totalAmount, String createdAt, String updatedAt) {

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");

    static EventResponse of(EventTotal item) {
        return of(item.event(), item.totalAmount());
    }

    static EventResponse of(Event event, long totalAmount) {
        return new EventResponse(event.getId(), event.getName(), event.getStartsAt().toLocalDate(),
                TIME.format(event.getStartsAt()), event.getEndsAt().toLocalDate(), TIME.format(event.getEndsAt()),
                event.isExcludeRecurring(), totalAmount, TransactionResponse.serverTime(event.getCreatedAt()),
                TransactionResponse.serverTime(event.getUpdatedAt()));
    }

    /** 이벤트 목록. 시작이 늦은 순이고 나누지 않고 전부 담는다(계약 3절). */
    @Schema(name = "EventItems")
    record Items(List<EventResponse> items) {
    }
}
