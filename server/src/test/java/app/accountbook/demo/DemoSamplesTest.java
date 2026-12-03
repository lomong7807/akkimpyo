package app.accountbook.demo;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.demo.DemoSamples.Sample;
import app.accountbook.transaction.TransactionType;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 데모 거래의 날짜와 값(#349, #726). DB를 쓰지 않는다. */
class DemoSamplesTest {

    /** 해의 첫날, 달 초(이번 달에 오늘 이전 거래가 거의 없다), 짧은 2월 뒤의 달 끝, 윤년 2월 29일, 해의 끝, 달의 중간. */
    private static final String[] TODAYS = {"2026-01-01", "2026-03-01", "2026-03-31", "2028-02-29", "2026-12-31",
            "2026-12-03", "2026-11-27"};

    @ParameterizedTest
    @ValueSource(strings = {"2026-01-01", "2026-03-01", "2026-03-31", "2028-02-29", "2026-12-31", "2026-12-03"})
    void 거래는_두_달_전_1일부터_오늘까지_세_달에_걸치고_하루_네_건을_넘지_않는다(LocalDate today) {
        List<LocalDate> dates = DemoSamples.on(today).stream().map(sample -> sample.date(today)).toList();
        assertThat(dates).allMatch(date -> !date.isBefore(DemoSamples.openingDate(today)) && !date.isAfter(today));
        for (int monthsAgo = 0; monthsAgo <= DemoSamples.MONTHS_BACK; monthsAgo++) {
            YearMonth month = YearMonth.from(today).minusMonths(monthsAgo);
            assertThat(dates).anyMatch(date -> YearMonth.from(date).equals(month));
        }
        assertThat(dates.stream().collect(Collectors.groupingBy(date -> date, Collectors.counting())).values())
                .allMatch(perDay -> perDay <= 4);
    }

    @Test
    void 지난_두_달은_날마다_고르게_퍼지고_오늘_하루에_몰리지_않는다() {
        LocalDate today = LocalDate.of(2026, 12, 3);
        assertThat(DemoSamples.on(today)).hasSizeBetween(55, 75);
        Map<LocalDate, Long> perDay = DemoSamples.on(today).stream()
                .collect(Collectors.groupingBy(sample -> sample.date(today), Collectors.counting()));
        assertThat(perDay.get(today)).isLessThanOrEqualTo(3);
        assertThat(perDay.keySet().stream().filter(date -> date.isBefore(YearMonth.from(today).atDay(1))))
                .hasSizeGreaterThanOrEqualTo(30);
    }

    /** 실행일이 달 초이든 끝이든, 월세·통신비·인터넷이 세 달 모두 한 번씩 들어간다. */
    @Test
    void 월세와_통신비는_어느_실행일에도_달마다_한_번씩_들어간다() {
        for (String text : TODAYS) {
            LocalDate today = LocalDate.parse(text);
            Map<String, List<LocalDate>> byPayee = DemoSamples.on(today).stream().filter(Sample::monthly)
                    .collect(Collectors.groupingBy(Sample::text,
                            Collectors.mapping(sample -> sample.date(today), Collectors.toList())));
            assertThat(byPayee.keySet()).as(text).containsExactlyInAnyOrder("월세", "누리모바일 통신요금", "푸른망 인터넷");
            byPayee.forEach((payee, dates) -> assertThat(dates.stream().map(YearMonth::from).distinct().toList())
                    .as(text + " " + payee).hasSize(DemoSamples.MONTHS_BACK + 1).hasSameSizeAs(dates));
        }
    }

    @Test
    void 이름은_상호와_품목이고_금액은_끝자리가_있다_딱_떨어지는_것은_월세_이체_축의금뿐이다() {
        assertThat(DemoSamples.ACCOUNTS).extracting(DemoSamples.DemoAccount::label)
                .containsExactly("지갑", "새봄은행 생활통장", "누리카드 신용");
        assertThat(DemoSamples.SAMPLES).filteredOn(sample -> sample.amount() % 100 == 0)
                .allSatisfy(sample -> assertThat(sample.type() == TransactionType.TRANSFER
                        || sample.text().equals("월세") || sample.text().contains("축의금")).isTrue());
        // 실재 상호를 쓰지 않았는지는 사람이 보지만, 숫자 열이 가맹점·메모에 섞이지 않게는 막는다(카드·계좌번호 금지).
        assertThat(DemoSamples.SAMPLES).extracting(Sample::text).noneMatch(text -> text.matches(".*\\d{4,}.*"));
    }

    @Test
    void 이벤트_둘이_지난_달에_있고_겹치지_않으며_기간_안에_지출이_있다() {
        LocalDate today = LocalDate.of(2026, 12, 3);
        assertThat(DemoSamples.EVENTS).hasSize(2);
        for (DemoSamples.DemoEvent event : DemoSamples.EVENTS) {
            assertThat(event.name()).hasSizeBetween(1, 30);
            assertThat(event.startDate(today)).isBefore(event.endDate(today)).isBefore(YearMonth.from(today).atDay(1));
            assertThat(DemoSamples.on(today)).filteredOn(sample -> sample.type() == TransactionType.EXPENSE
                    && !sample.date(today).isBefore(event.startDate(today))
                    && sample.date(today).isBefore(event.endDate(today))).hasSizeGreaterThanOrEqualTo(2);
        }
        assertThat(DemoSamples.EVENTS.get(0).endDate(today)).isBefore(DemoSamples.EVENTS.get(1).startDate(today));
    }

    @Test
    void 지출_수입_이체가_섞이고_금액은_입력_범위_안이며_카드_잔액은_언제나_0_이하다() {
        assertThat(DemoSamples.SAMPLES).extracting(Sample::type).contains(TransactionType.values());
        for (String text : TODAYS) {
            LocalDate today = LocalDate.parse(text);
            long balance = DemoSamples.CARD.openingBalance();
            // 같은 날은 지출을 먼저 보고(가장 나쁜 순서) 이체를 나중에 본다.
            for (Sample sample : DemoSamples.on(today).stream().sorted(java.util.Comparator
                    .comparing((Sample s) -> s.date(today)).thenComparing(s -> s.type() == TransactionType.TRANSFER))
                    .toList()) {
                balance += sample.toAccount() == DemoSamples.CARD ? sample.amount()
                        : sample.account() == DemoSamples.CARD ? -sample.amount() : 0;
                assertThat(balance).as("카드(부채) 잔액 " + text + " " + sample.text()).isNotPositive();
            }
        }
        assertThat(DemoSamples.SAMPLES).allSatisfy(sample -> {
            assertThat(sample.amount()).isBetween(1L, 9_999_999_999L);
            assertThat(sample.day()).isBetween(1, 28);
            assertThat(sample.text()).isNotBlank().isEqualTo(sample.text().strip());
            if (sample.type() == TransactionType.TRANSFER) {
                assertThat(sample.category()).isNull();
                assertThat(sample.toAccount()).isNotNull().isNotEqualTo(sample.account());
            } else {
                assertThat(sample.category()).isNotBlank();
                assertThat(sample.toAccount()).isNull();
            }
        });
    }
}
