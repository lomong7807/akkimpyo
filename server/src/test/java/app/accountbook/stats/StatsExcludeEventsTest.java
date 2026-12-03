package app.accountbook.stats;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.stats.YearlySummary.MonthTotals;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.EventMode;
import app.accountbook.transaction.RefundKind;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.transaction.TransactionPage.DayTotals;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * 통계 경로 넷의 {@code excludeEvents}(#621, 계약 3절, ADR 010 결정 4). 참이면 지금 이벤트에 소속된 거래를 빼고, 소속 규칙은
 * 거래 응답의 소속({@link EventService#currentEvents})과 같다. 거짓이면 결과와 문장이 이 값이 생기기 전과 같다.
 * 날짜와 시각, 이벤트 기간은 장부 시간대(Asia/Seoul)의 벽시계 값 그대로 견준다(P-202).
 */
@IntegrationTest
class StatsExcludeEventsTest {

    private static final YearMonth NOVEMBER = YearMonth.of(2026, 11);
    private static final String DEVICE = "test-device";

    /**
     * {@code excludeEvents}가 생기기 전 main(5c96f60c)의 CI 로그에 찍힌 문장. 거짓일 때 글자 하나까지 같아야 한다.
     */
    private static final String MONTHLY_SQL = "select coalesce(c1_0.parent_id,c1_0.id),c1_0.id,c1_0.kind,"
            + "cast(sum(tl1_0.amount) as numeric(38,0)) from transaction_line tl1_0 join transaction t1_0 on "
            + "t1_0.id=tl1_0.transaction_id join category c1_0 on c1_0.id=tl1_0.category_id where tl1_0.ledger_id=? "
            + "and t1_0.ledger_id=? and t1_0.occurred_on>=? and t1_0.occurred_on<? and t1_0.deleted_at is null and "
            + "t1_0.status<>? group by c1_0.parent_id,c1_0.id,c1_0.kind having sum(tl1_0.amount)<>0";
    private static final String YEARLY_SQL = "select extract(month from t1_0.occurred_on),"
            + "coalesce(c1_0.parent_id,c1_0.id),c1_0.id,c1_0.kind,cast(sum(tl1_0.amount) as numeric(38,0)) from "
            + "transaction_line tl1_0 join transaction t1_0 on t1_0.id=tl1_0.transaction_id join category c1_0 on "
            + "c1_0.id=tl1_0.category_id where tl1_0.ledger_id=? and t1_0.ledger_id=? and t1_0.occurred_on>=? and "
            + "t1_0.occurred_on<? and t1_0.deleted_at is null and t1_0.status<>? group by extract(month from "
            + "t1_0.occurred_on),c1_0.parent_id,c1_0.id,c1_0.kind having sum(tl1_0.amount)<>0";
    private static final String DAILY_SQL = "select t1_0.type,cast(sum(tl1_0.amount) as numeric(38,0)),"
            + "t1_0.occurred_on from transaction_line tl1_0 join transaction t1_0 on t1_0.id=tl1_0.transaction_id "
            + "where tl1_0.ledger_id=? and t1_0.ledger_id=? and t1_0.occurred_on>=? and t1_0.occurred_on<? and "
            + "t1_0.type<>? and t1_0.deleted_at is null and t1_0.status<>? group by t1_0.occurred_on,t1_0.type";

    @Autowired DailyStatsQuery dailyStatsQuery;
    @Autowired MonthlyStatsQuery monthlyStatsQuery;
    @Autowired YearlyStatsQuery yearlyStatsQuery;
    @Autowired EventService eventService;
    @Autowired TransactionService transactionService;
    @Autowired CategoryService categoryService;
    @Autowired Fixtures fixtures;

    private User owner;
    private UUID ledgerId;
    private UUID cash;
    private UUID food;
    private UUID salary;

    @BeforeEach
    void setUp() {
        owner = fixtures.user("owner@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, LocalDate.of(2025, 1, 1)).getId();
        food = categoryService.create(owner.getId(), ledgerId, new CategoryCommand("식비", CategoryKind.EXPENSE, null))
                .getId();
        salary = categoryService.create(owner.getId(), ledgerId,
                new CategoryCommand("급여", CategoryKind.INCOME, null)).getId();
    }

    /**
     * 이벤트 11-10 09:30 ~ 11-13 18:00(시작 포함, 종료 제외). 금액은 자리마다 하나라 합에서 어느 거래가 들었는지 읽힌다.
     * 빠지는 것: 기간 안의 시각 있는 지출(시작 시각 포함), 기간과 겹치는 날의 시각 없는 지출, 기간 안의 환불, 직접 넣은 지출(기간 밖).
     * 남는 것: 시작 1분 전, 종료 시각, 겹치지 않는 날, 직접 뺀 지출, 수입. 취소·휴지통은 어느 쪽이든 빠진다.
     */
    @Test
    void 참이면_지금_이벤트에_소속된_거래만_빼고_거짓이면_모두_센다() {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView atStart = expense("2026-11-10", "09:30", 1_000);
        TransactionView beforeStart = expense("2026-11-10", "09:29", 2_000);
        TransactionView beforeEnd = expense("2026-11-13", "17:59", 4_000);
        TransactionView atEnd = expense("2026-11-13", "18:00", 8_000);
        TransactionView firstDay = expense("2026-11-10", null, 16_000);
        TransactionView lastDay = expense("2026-11-13", null, 32_000);
        TransactionView dayAfter = expense("2026-11-14", null, 64_000);
        TransactionView refund = entry(TransactionType.EXPENSE, RefundKind.REFUND, "2026-11-11", "12:00", food, 500);
        TransactionView excluded = change(expense("2026-11-11", "12:00", 256_000), EventMode.EXCLUDED, null);
        TransactionView included = change(expense("2026-11-20", null, 512_000), EventMode.INCLUDED, trip);
        TransactionView income = entry(TransactionType.INCOME, null, "2026-11-11", "12:00", salary, 1_000_000);
        fixtures.cancel(owner, expense("2026-11-11", "12:00", 7));
        fixtures.delete(owner, expense("2026-11-18", null, 9));

        // 빼는 거래는 거래 응답이 이벤트에 소속됐다고 보여 주는 거래와 같다(ADR 010 결정 2).
        assertThat(eventService.currentEvents(ledgerId, Stream.of(atStart, beforeStart, beforeEnd, atEnd, firstDay,
                lastDay, dayAfter, refund, excluded, included, income).map(TransactionView::id).toList()).keySet())
                .containsExactlyInAnyOrder(atStart.id(), beforeEnd.id(), firstDay.id(), lastDay.id(), refund.id(),
                        included.id());

        MonthlySummary all = monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, false);
        assertThat(all.expense()).isEqualTo(1_000 + 2_000 + 4_000 + 8_000 + 16_000 + 32_000 + 64_000 - 500 + 256_000
                + 512_000);
        assertThat(all.income()).isEqualTo(1_000_000);
        MonthlySummary withoutEvents = monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, true);
        assertThat(withoutEvents.expense()).isEqualTo(2_000 + 8_000 + 64_000 + 256_000);
        assertThat(withoutEvents.categories()).containsExactlyInAnyOrder(
                new CategoryTotal(food, CategoryKind.EXPENSE, 330_000),
                new CategoryTotal(salary, CategoryKind.INCOME, 1_000_000));

        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, false)).containsExactly(
                day("2026-11-10", 0, 1_000 + 2_000 + 16_000), day("2026-11-11", 1_000_000, 256_000 - 500),
                day("2026-11-13", 0, 4_000 + 8_000 + 32_000), day("2026-11-14", 0, 64_000),
                day("2026-11-20", 0, 512_000));
        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, true)).as("직접 넣은 지출만 있던 날은 없다")
                .containsExactly(day("2026-11-10", 0, 2_000), day("2026-11-11", 1_000_000, 256_000),
                        day("2026-11-13", 0, 8_000), day("2026-11-14", 0, 64_000));

        YearlySummary year = yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), true);
        assertThat(year.expense()).isEqualTo(330_000);
        assertThat(year.months()).contains(new MonthTotals(NOVEMBER, 1_000_000, 330_000));
        assertThat(yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), false).expense())
                .isEqualTo(all.expense());
    }

    /** 거짓이면 문장이 {@code excludeEvents}가 생기기 전과 같다. 참이면 같은 문장의 조건 끝에 이벤트 조건 하나가 붙는다. */
    @Test
    void 거짓이면_문장이_전과_같고_참이면_조건_하나만_더한다() {
        event("여행", "2026-11-10 09:30", "2026-11-13 18:00");
        expense("2026-11-11", "12:00", 1_000);

        assertThat(sums(() -> monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, false)))
                .containsExactly(MONTHLY_SQL);
        assertThat(sums(() -> yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), false)))
                .containsExactly(YEARLY_SQL);
        assertThat(sums(() -> dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, false)))
                .containsExactly(DAILY_SQL);

        assertAddsEventCondition(sums(() -> monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, true)),
                MONTHLY_SQL);
        assertAddsEventCondition(sums(() -> yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), true)),
                YEARLY_SQL);
        assertAddsEventCondition(sums(() -> dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, true)),
                DAILY_SQL);
    }

    /**
     * 시각 없는 지출은 그날과 겹치는 이벤트가 하나뿐일 때만 소속된다(P-405). 11-22는 두 이벤트에 걸려 남고, 두 이벤트 사이의
     * 시각 있는 지출도 남는다.
     */
    @Test
    void 시각_없는_지출은_그날에_걸친_이벤트가_둘이면_남는다() {
        event("1박", "2026-11-21 10:00", "2026-11-22 12:00");
        event("2박", "2026-11-22 15:00", "2026-11-23 09:00");
        expense("2026-11-21", null, 1_000);
        expense("2026-11-22", null, 2_000);
        expense("2026-11-22", "11:00", 4_000);
        expense("2026-11-22", "13:00", 8_000);
        expense("2026-11-23", null, 16_000);

        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, true).expense())
                .isEqualTo(2_000 + 8_000);
        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, true))
                .containsExactly(day("2026-11-22", 0, 2_000 + 8_000));
    }

    /** 달을 넘는 이벤트(10-30 20:00 ~ 11-02 08:00). 두 달 모두에서 기간 안의 지출만 빠진다. 달은 거래의 날짜로 가른다. */
    @Test
    void 달을_넘는_이벤트는_두_달_모두에서_기간_안의_지출만_뺀다() {
        event("연휴", "2026-10-30 20:00", "2026-11-02 08:00");
        expense("2026-10-30", "19:59", 1_000);
        expense("2026-10-30", null, 2_000);
        expense("2026-10-31", "23:59", 4_000);
        expense("2026-11-01", "00:00", 8_000);
        expense("2026-11-02", null, 16_000);
        expense("2026-11-02", "08:00", 32_000);
        expense("2026-10-29", null, 64_000);

        YearMonth october = YearMonth.of(2026, 10);
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, october, false).expense())
                .isEqualTo(1_000 + 2_000 + 4_000 + 64_000);
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, october, true).expense())
                .isEqualTo(1_000 + 64_000);
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, false).expense())
                .isEqualTo(8_000 + 16_000 + 32_000);
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, true).expense()).isEqualTo(32_000);
        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, october, true))
                .containsExactly(day("2026-10-29", 0, 64_000), day("2026-10-30", 0, 1_000));
        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, true))
                .containsExactly(day("2026-11-02", 0, 32_000));
    }

    /** 해를 넘는 이벤트(2025-12-31 22:00 ~ 2026-01-01 02:00). 연 통계는 두 해 모두에서 기간 안의 지출만 뺀다. */
    @Test
    void 해를_넘는_이벤트는_두_해_모두에서_기간_안의_지출만_뺀다() {
        event("새해", "2025-12-31 22:00", "2026-01-01 02:00");
        expense("2025-12-31", "21:59", 1_000);
        expense("2025-12-31", "23:59", 2_000);
        expense("2025-12-31", null, 4_000);
        expense("2026-01-01", "00:00", 8_000);
        expense("2026-01-01", null, 16_000);
        expense("2026-01-01", "02:00", 32_000);

        assertThat(yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2025), false).expense())
                .isEqualTo(1_000 + 2_000 + 4_000);
        YearlySummary lastYear = yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2025), true);
        assertThat(lastYear.expense()).isEqualTo(1_000);
        assertThat(lastYear.months()).contains(new MonthTotals(YearMonth.of(2025, 12), 0, 1_000));
        assertThat(yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), false).expense())
                .isEqualTo(8_000 + 16_000 + 32_000);
        YearlySummary thisYear = yearlyStatsQuery.yearly(owner.getId(), ledgerId, Year.of(2026), true);
        assertThat(thisYear.expense()).isEqualTo(32_000);
        assertThat(thisYear.months()).contains(new MonthTotals(YearMonth.of(2026, 1), 0, 32_000));
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, YearMonth.of(2025, 12), true).expense())
                .isEqualTo(1_000);
        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, YearMonth.of(2026, 1), true).expense())
                .isEqualTo(32_000);
    }

    /**
     * 다른 장부의 이벤트는 섞이지 않는다. B의 이벤트 기간 안의 A의 지출은 남고, A의 이벤트 기간 안의 B의 지출도 남는다.
     * 시각 없는 지출의 "그날 겹치는 이벤트가 하나뿐"도 그 장부의 이벤트만 센다.
     */
    @Test
    void 다른_장부의_이벤트는_섞이지_않는다() {
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        UUID otherCash = fixtures.account(other, otherLedger, "현금", AccountType.CASH, 0, LocalDate.of(2025, 1, 1))
                .getId();
        UUID otherFood = categoryService.create(other.getId(), otherLedger,
                new CategoryCommand("식비", CategoryKind.EXPENSE, null)).getId();
        event("A의 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        eventService.create(other.getId(), otherLedger, command("B의 여행", "2026-11-13 20:00", "2026-11-18 12:00"));
        expense("2026-11-13", null, 1_000);
        expense("2026-11-15", "12:00", 2_000);
        create(other, otherLedger, otherCash, otherFood, "2026-11-11", "12:00", 4_000);
        create(other, otherLedger, otherCash, otherFood, "2026-11-15", "12:00", 8_000);

        assertThat(monthlyStatsQuery.monthly(owner.getId(), ledgerId, NOVEMBER, true).expense()).isEqualTo(2_000);
        assertThat(dailyStatsQuery.daily(owner.getId(), ledgerId, NOVEMBER, true))
                .containsExactly(day("2026-11-15", 0, 2_000));
        assertThat(monthlyStatsQuery.monthly(other.getId(), otherLedger, NOVEMBER, true).expense()).isEqualTo(4_000);
        assertThat(yearlyStatsQuery.yearly(other.getId(), otherLedger, Year.of(2026), true).expense())
                .isEqualTo(4_000);
        assertThat(dailyStatsQuery.daily(other.getId(), otherLedger, NOVEMBER, true))
                .containsExactly(day("2026-11-11", 0, 4_000));
    }

    private UUID event(String name, String start, String end) {
        return eventService.create(owner.getId(), ledgerId, command(name, start, end)).getId();
    }

    private static EventCommand command(String name, String start, String end) {
        String[] from = start.split(" ");
        String[] to = end.split(" ");
        return new EventCommand(name, LocalDate.parse(from[0]), LocalTime.parse(from[1]), LocalDate.parse(to[0]),
                LocalTime.parse(to[1]), true);
    }

    private TransactionView expense(String on, String time, long amount) {
        return entry(TransactionType.EXPENSE, null, on, time, food, amount);
    }

    private TransactionView entry(TransactionType type, RefundKind refund, String on, String time, UUID category,
                                  long amount) {
        return transactionService.create(owner.getId(), ledgerId, new Entry(UUID.randomUUID(), type,
                LocalDate.parse(on), time == null ? null : LocalTime.parse(time), cash, category, amount, refund, null,
                null, null), DEVICE);
    }

    private TransactionView create(User actor, UUID ledger, UUID account, UUID category, String on, String time,
                                   long amount) {
        return transactionService.create(actor.getId(), ledger, new Entry(UUID.randomUUID(), TransactionType.EXPENSE,
                LocalDate.parse(on), LocalTime.parse(time), account, category, amount, null, null, null, null), DEVICE);
    }

    private TransactionView change(TransactionView tx, EventMode mode, UUID eventId) {
        return eventService.changeTransactionEvent(owner.getId(), tx.id(), tx.version(), mode, eventId, DEVICE);
    }

    private static DayTotals day(String date, long income, long expense) {
        return new DayTotals(LocalDate.parse(date), income, expense);
    }

    /** 참의 문장은 거짓의 문장에서 마지막 where 조건 뒤에 이벤트 조건 하나만 더한 것이다. */
    private static void assertAddsEventCondition(List<String> statements, String withoutCondition) {
        assertThat(statements).hasSize(1);
        String where = withoutCondition.substring(0, withoutCondition.indexOf(" group by"));
        String rest = withoutCondition.substring(where.length());
        String sql = statements.getFirst();
        assertThat(sql).startsWith(where + " and (not exists (").endsWith(rest);
        assertThat(sql.substring(where.length(), sql.length() - rest.length())).as(sql)
                .startsWith(" and (not exists (select 1 from event e where e.ledger_id = t1_0.ledger_id and ")
                .doesNotContainPattern("\\bt\\.");
    }

    /** call이 Hibernate로 보낸 합계 문장. 구성원 확인과 장부 읽기 문장은 뺀다. */
    private static List<String> sums(Runnable call) {
        Logger sqlLog = (Logger) LoggerFactory.getLogger("org.hibernate.SQL");
        Level level = sqlLog.getLevel();
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        sqlLog.addAppender(appender);
        sqlLog.setLevel(Level.DEBUG);
        try {
            call.run();
        } finally {
            sqlLog.setLevel(level);
            sqlLog.detachAppender(appender);
        }
        return appender.list.stream().map(event -> event.getFormattedMessage().strip())
                .filter(sql -> sql.contains("sum(")).toList();
    }
}
