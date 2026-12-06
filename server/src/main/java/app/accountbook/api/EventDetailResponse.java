package app.accountbook.api;

import app.accountbook.event.EventDetail;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * 이벤트 상세(#620, 계약 3절 {@code EventDetail}, F-404, P-408). 목록의 항목({@link EventResponse})과 같은 값에 숫자를 더한
 * 것이다. 금액은 모두 원 단위 정수이고 지출은 양수다.
 *
 * @param days             기간의 날 수. 첫날(시작의 날짜)부터 마지막 날({@code date(종료 − 1분)})까지 둘을 포함해 센다
 * @param dailyAverage     (총액 − 기간 밖에 직접 넣은 거래의 금액) ÷ 일수를 원 단위로 반올림한 값. .5는 0에서 먼 쪽이다
 * @param outOfPeriodCount 기간 밖에 직접 넣은 거래의 수. 총액에는 들고 하루 평균에서는 빠진다
 * @param categories       최상위 카테고리마다의 금액. 금액이 큰 순이고 같으면 id 순이며 0인 카테고리는 없다
 */
record EventDetailResponse(UUID id, String name, LocalDate startDate,
                           @Schema(pattern = TransactionRequest.TIME_PATTERN) String startTime, LocalDate endDate,
                           @Schema(pattern = TransactionRequest.TIME_PATTERN) String endTime,
                           boolean excludeRecurring, long totalAmount, String createdAt, String updatedAt, int days,
                           long dailyAverage, int outOfPeriodCount, List<Category> categories) {

    static EventDetailResponse of(EventDetail detail) {
        EventResponse event = EventResponse.of(detail.event(), detail.totalAmount());
        return new EventDetailResponse(event.id(), event.name(), event.startDate(), event.startTime(), event.endDate(),
                event.endTime(), event.excludeRecurring(), event.totalAmount(), event.createdAt(), event.updatedAt(),
                detail.days(), detail.dailyAverage(), detail.outOfPeriodCount(),
                detail.categories().stream().map(c -> new Category(c.categoryId(), c.amount())).toList());
    }

    /** 최상위 카테고리 하나의 금액. 하위 카테고리의 금액을 더한 것이고, 환불이 더 크면 음수다. */
    @Schema(name = "EventCategoryAmount")
    record Category(UUID categoryId, long amount) {
    }
}
