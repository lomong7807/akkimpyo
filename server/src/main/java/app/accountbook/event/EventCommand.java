package app.accountbook.event;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * 이벤트 만들기·고치기 요청(계약 3절 {@code EventRequest}, P-402). 값이 모두 있어야 한다. 없는 값({@code null})은 서비스가 그
 * 입력란의 {@code REQUIRED}로 거부한다. {@code excludeRecurring}을 빼면 참으로 보는 것은 요청을 읽는 api가 한다.
 * 시각은 분 단위로 읽은 값이다(초 이하가 있으면 서비스가 거부한다).
 */
public record EventCommand(String name, LocalDate startDate, LocalTime startTime, LocalDate endDate,
                           LocalTime endTime, Boolean excludeRecurring) {
}
