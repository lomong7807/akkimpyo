package app.accountbook.event;

/**
 * 이벤트와 그 소속 지출의 총액(계약 3절 {@code Event.totalAmount}, P-408). 원 단위 정수이고 지출이 양수다. 소속 거래가
 * 없으면 0이다.
 */
public record EventTotal(Event event, long totalAmount) {
}
