package app.accountbook.demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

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

/** 데모 거래의 날짜와 값(#349, #726, #780). DB를 쓰지 않는다. */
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

    /**
     * 월세(25일)·통신비(8일)·인터넷(12일)은 지난 두 달에 한 번씩 들고, 이번 달에는 그 날이 와야 든다(앞당기지 않는다, #780).
     * 급여(10일)만 이번 달에 늘 들고 오늘이 10일 전이면 오늘 날짜다.
     */
    @Test
    void 고정_지출은_지난_두_달에_한_번씩_들고_이번_달에는_그_날이_와야_들며_급여만_오늘로_앞당긴다() {
        Map<String, Integer> fixed = Map.of("월세", 25, "누리모바일 통신요금", 8, "푸른망 인터넷", 12);
        for (String text : TODAYS) {
            LocalDate today = LocalDate.parse(text);
            YearMonth thisMonth = YearMonth.from(today);
            fixed.forEach((payee, day) -> {
                List<LocalDate> dates = DemoSamples.on(today).stream().filter(sample -> sample.text().equals(payee))
                        .map(sample -> sample.date(today)).toList();
                assertThat(dates).as(text + " " + payee).allMatch(date -> date.getDayOfMonth() == day)
                        .containsAll(List.of(thisMonth.minusMonths(2).atDay(day), thisMonth.minusMonths(1).atDay(day)))
                        .hasSize(today.getDayOfMonth() >= day ? 3 : 2);
            });
            List<Sample> pulled = DemoSamples.on(today).stream().filter(Sample::pulled).toList();
            assertThat(pulled).as(text).extracting(Sample::category, Sample::monthsAgo)
                    .containsExactly(tuple("급여", 0));
            assertThat(pulled.getFirst().date(today)).as(text)
                    .isEqualTo(thisMonth.atDay(Math.min(pulled.getFirst().day(), today.getDayOfMonth())));
        }
    }

    /**
     * 시드를 넣은 날이 월초든 월말이든 2월 끝이든, 이번 달에 급여가 있고(수입 &gt; 0) 지출이 수입보다 작으며(넘은 돈 없음), 세 개
     * 이상의 카테고리에서 어느 것도 이번 달 지출의 절반을 넘지 않는다. 이번 달 거래는 1일부터 오늘까지이고 하루 네 건을 넘지 않는다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"2026-03-01", "2026-12-01", "2027-01-01", "2026-01-31", "2026-03-31", "2026-04-30",
            "2026-12-31", "2026-02-28", "2027-02-28", "2028-02-29", "2026-03-08", "2026-03-12", "2026-03-25"})
    void 이번_달에_급여가_있고_지출은_급여보다_작으며_한_카테고리가_절반을_넘지_않는다(LocalDate today) {
        assertThisMonthLooksLived(today);
    }

    @Test
    void 삼_년의_모든_날에_이번_달_수입_지출_카테고리_조건이_맞는다() {
        for (LocalDate today = LocalDate.of(2026, 1, 1); today.isBefore(LocalDate.of(2029, 1, 1));
                today = today.plusDays(1)) {
            assertThisMonthLooksLived(today);
        }
    }

    private static void assertThisMonthLooksLived(LocalDate today) {
        LocalDate first = YearMonth.from(today).atDay(1);
        List<Sample> thisMonth = DemoSamples.on(today).stream()
                .filter(sample -> !sample.date(today).isBefore(first)).toList();
        assertThat(thisMonth).as(today + " 이번 달 날짜").allMatch(sample -> sample.monthsAgo() == 0
                && !sample.date(today).isAfter(today));
        assertThat(thisMonth.stream().collect(Collectors.groupingBy(sample -> sample.date(today),
                Collectors.counting())).values()).as(today + " 하루 건수").allMatch(perDay -> perDay <= 4);
        long income = sum(thisMonth, TransactionType.INCOME);
        long expense = sum(thisMonth, TransactionType.EXPENSE);
        Map<String, Long> byCategory = thisMonth.stream().filter(sample -> sample.type() == TransactionType.EXPENSE)
                .collect(Collectors.groupingBy(Sample::category, Collectors.summingLong(Sample::amount)));
        assertThat(thisMonth).as(today + " 급여").anyMatch(sample -> "급여".equals(sample.category()));
        assertThat(expense).as(today + " 지출 < 수입").isPositive().isLessThan(income);
        assertThat(byCategory).as(today + " 카테고리").hasSizeGreaterThanOrEqualTo(3);
        assertThat(byCategory.values()).as(today + " 한 카테고리 ≤ 지출의 절반 " + byCategory)
                .allMatch(amount -> amount * 2 <= expense);
    }

    private static long sum(List<Sample> samples, TransactionType type) {
        return samples.stream().filter(sample -> sample.type() == type).mapToLong(Sample::amount).sum();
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
