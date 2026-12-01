package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** 마지막 취소 가능일은 접수한 서울 날짜 + 30일이다(P-110). 서울 자정과 달·해 경계를 본다. DB 없이 돈다. */
class WithdrawalLastDayTest {

    @ParameterizedTest
    @CsvSource({
            "2026-12-01T14:59:59.999999Z, 2026-12-31", // 서울 12-01 23:59:59
            "2026-12-01T15:00:00Z,        2027-01-01", // 서울 12-02 00:00, 해가 바뀐다
            "2027-01-31T03:00:00Z,        2027-03-02", // 2월은 28일이다
            "2027-12-31T14:59:59Z,        2028-01-30", // 서울 해의 마지막 순간
    })
    void 접수한_서울_날짜에_30일을_더한다(Instant requestedAt, LocalDate lastDay) {
        assertThat(UserService.lastDayOf(requestedAt)).isEqualTo(lastDay);
    }
}
