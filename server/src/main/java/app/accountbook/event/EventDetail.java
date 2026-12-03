package app.accountbook.event;

import java.util.List;
import java.util.UUID;

/**
 * 이벤트 상세의 숫자(계약 3절 {@code EventDetail}, P-408). 금액은 원 단위 정수이고 지출이 양수다. 취소한 거래와 지운 거래는
 * 세지 않고, 승인 대기는 센다.
 *
 * @param totalAmount      소속 지출의 총액(환불은 뺀다)
 * @param days             장부 시간대로 기간이 걸친 달력 날짜 수. 최소 1이고 종료가 00:00이면 종료일은 세지 않는다
 * @param dailyAverage     기간 밖에서 직접 넣은 거래를 뺀 총액을 일수로 나눠 원 단위로 반올림한 값
 * @param outOfPeriodCount 기간 밖에서 직접 넣은 거래 수
 * @param categories       상위 카테고리별 금액. 금액이 큰 순이고 0인 카테고리는 없다. 환불이 더 크면 음수로 끝에 온다
 */
public record EventDetail(Event event, long totalAmount, int days, long dailyAverage, int outOfPeriodCount,
                          List<CategoryAmount> categories) {

    /** 상위 카테고리 하나의 금액. 하위 카테고리의 금액은 상위로 모은다. */
    public record CategoryAmount(UUID categoryId, long amount) {
    }
}
