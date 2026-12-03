package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.assertj.core.api.Assertions.tuple;

import app.accountbook.account.AccountType;
import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.event.EventDetail.CategoryAmount;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.EventMode;
import app.accountbook.transaction.RefundKind;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.transaction.TransactionKey;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * 이벤트의 숫자와 거래 목록(2단계 E3, #620, 계약 3절, P-408, F-407, F-408). 소속은 E2의 규칙 그대로다(ADR 010 결정 2).
 * 기간은 장부 시간대의 벽시계 일시이고 시작 포함·종료 제외다(P-401). 기간의 첫 순간과 마지막 1분, 종료 00:00, 앞뒤 7일,
 * 달 경계를 본다. 금액은 원 단위 정수이고 지출이 양수다.
 */
@IntegrationTest
class EventNumbersTest {

    static final String DEVICE = "iphone.safari";

    @Autowired EventQuery eventQuery;
    @Autowired EventService eventService;
    @Autowired TransactionService transactionService;
    @Autowired CategoryService categoryService;
    @Autowired Fixtures fixtures;

    User user;
    UUID owner;
    UUID ledgerId;
    UUID cash;
    UUID food;
    UUID cafe;
    UUID shopping;
    UUID gift;
    UUID uncategorized;

    @BeforeEach
    void setUp() {
        user = fixtures.user("owner@example.com");
        owner = user.getId();
        ledgerId = fixtures.personalLedgerId(user);
        cash = fixtures.account(user, ledgerId, "현금", AccountType.CASH, 0, LocalDate.of(2026, 1, 1)).getId();
        food = category("여행 식비", null);
        cafe = category("여행 카페", food);
        shopping = category("여행 쇼핑", null);
        gift = category("여행 선물", null);
        uncategorized = categoryService.uncategorized(ledgerId, CategoryKind.EXPENSE).getId();
    }

    @Test
    void 상세는_소속_지출의_총액과_하루_평균과_기간_밖_건수와_상위_카테고리별_금액이다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-12 18:00");
        spend("2026-11-10", "09:30", food, 10_000);
        spend("2026-11-10", "09:29", food, 1_000); // 시작 1분 전: 밖
        spend("2026-11-12", "17:59", cafe, 2_000); // 마지막 1분. 하위는 상위로 모은다
        spend("2026-11-12", "18:00", food, 4_000); // 종료: 밖
        spend("2026-11-12", null, null, 300); // 시각 없는 마지막 날, 미분류
        spend("2026-11-09", null, food, 8_000); // 시각 없는 전날: 밖
        refund("2026-11-11", "12:00", food, 500);
        refund("2026-11-11", "13:00", gift, 800); // 환불만 있는 카테고리는 음수다
        fixtures.cancel(user, spend("2026-11-11", "14:00", food, 7_000));
        fixtures.delete(user, spend("2026-11-11", "15:00", food, 9_000));
        fixtures.income(user, ledgerId, cash, null, LocalDate.parse("2026-11-11"), 50_000);
        change(spend("2026-11-20", "10:00", shopping, 3_000), EventMode.INCLUDED, trip); // 기간 밖에서 직접 넣음
        change(spend("2026-11-11", "16:00", food, 6_000), EventMode.EXCLUDED, null);

        EventDetail detail = eventQuery.detail(owner, ledgerId, trip);

        assertThat(detail.event().getId()).isEqualTo(trip);
        // 10,000 + 2,000 + 300 - 500 - 800 + 3,000. 취소, 삭제, 수입, 직접 뺀 지출은 빠진다.
        assertThat(detail.totalAmount()).isEqualTo(14_000);
        assertThat(detail.days()).isEqualTo(3);
        // 기간 밖에서 직접 넣은 3,000은 하루 평균에서 뺀다: 11,000 / 3 = 3,666.67
        assertThat(detail.dailyAverage()).isEqualTo(3_667);
        assertThat(detail.outOfPeriodCount()).isEqualTo(1);
        assertThat(detail.categories()).containsExactly(new CategoryAmount(food, 11_500),
                new CategoryAmount(shopping, 3_000), new CategoryAmount(uncategorized, 300),
                new CategoryAmount(gift, -800));
        assertThat(eventQuery.list(owner, ledgerId)).extracting(item -> item.event().getId(), EventTotal::totalAmount)
                .containsExactly(tuple(trip, 14_000L));
    }

    @ParameterizedTest(name = "{0} ~ {1}: {2}일")
    @CsvSource({
            "2026-11-19 10:00, 2026-11-25 16:00, 7",
            "2026-11-21 07:00, 2026-11-22 00:00, 1",
            "2026-11-21 22:00, 2026-11-22 00:01, 2",
            "2026-11-21 10:00, 2026-11-21 10:01, 1",
            "2026-10-31 23:00, 2026-11-01 01:00, 2",
            "2026-10-01 00:00, 2026-11-01 00:00, 31"})
    void 일수는_기간이_걸친_달력_날짜_수이고_종료가_00시면_종료일은_세지_않는다(String start, String end, int days) {
        EventDetail detail = eventQuery.detail(owner, ledgerId, event("여행", start, end));

        assertThat(detail.days()).isEqualTo(days);
        assertThat(detail.totalAmount()).as("소속 거래가 없으면 0").isZero();
        assertThat(detail.dailyAverage()).isZero();
        assertThat(detail.outOfPeriodCount()).isZero();
        assertThat(detail.categories()).isEmpty();
    }

    @ParameterizedTest(name = "{0}원 / {1}일 = {2}원")
    @CsvSource({"11000, 3, 3667", "10000, 3, 3333", "5, 2, 3", "-5, 2, -3", "-7, 3, -2", "1, 3, 0", "0, 1, 0",
            "9, 1, 9"})
    void 하루_평균은_원_단위로_반올림하고_반은_0에서_먼_쪽이다(long amount, int days, long average) {
        assertThat(EventQuery.dailyAverage(amount, days)).isEqualTo(average);
    }

    @Test
    void 목록의_총액은_이벤트마다이고_두_이벤트에_걸친_날의_시각_없는_지출은_어디에도_들지_않는다() {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-12 18:00");
        UUID work = event("출장", "2026-11-12 20:00", "2026-11-14 10:00");
        UUID empty = event("빈 이벤트", "2026-11-20 00:00", "2026-11-21 00:00");
        spend("2026-11-11", null, food, 1_000);
        spend("2026-11-12", null, food, 2_000); // 두 이벤트에 걸친 날: 어디에도 없다
        spend("2026-11-12", "19:00", food, 4_000); // 두 이벤트 사이
        spend("2026-11-12", "20:00", food, 8_000);
        spend("2026-11-14", null, food, 16_000); // 출장의 마지막 날(10:00 종료)
        change(spend("2026-11-30", null, food, 32_000), EventMode.INCLUDED, trip);

        assertThat(eventQuery.list(owner, ledgerId)).extracting(item -> item.event().getId(), EventTotal::totalAmount)
                .containsExactly(tuple(empty, 0L), tuple(work, 24_000L), tuple(trip, 33_000L));
        assertThat(List.of(empty, work, trip)).extracting(id -> eventQuery.detail(owner, ledgerId, id).totalAmount())
                .as("목록과 상세의 총액이 같다").containsExactly(0L, 24_000L, 33_000L);
    }

    @Test
    void 달을_넘는_이벤트는_두_달의_지출을_모은다() {
        UUID night = event("야간", "2026-10-31 22:00", "2026-11-01 02:00");
        spend("2026-10-31", "21:59", food, 1); // 밖
        TransactionView start = spend("2026-10-31", "22:00", food, 10);
        TransactionView lastDayOfMonth = spend("2026-10-31", null, food, 100);
        TransactionView firstDayOfMonth = spend("2026-11-01", null, food, 1_000);
        TransactionView lastMinute = spend("2026-11-01", "01:59", food, 10_000);
        spend("2026-11-01", "02:00", food, 100_000); // 종료: 밖

        EventDetail detail = eventQuery.detail(owner, ledgerId, night);

        assertThat(detail.totalAmount()).isEqualTo(11_110);
        assertThat(detail.days()).isEqualTo(2);
        assertThat(detail.dailyAverage()).isEqualTo(5_555);
        assertThat(eventQuery.list(owner, ledgerId)).extracting(EventTotal::totalAmount).containsExactly(11_110L);
        assertThat(ids(eventQuery.transactions(owner, ledgerId, night, EventTransactionList.BOUND, null, 50)))
                .containsExactly(start.id(), lastDayOfMonth.id(), lastMinute.id(), firstDayOfMonth.id());
    }

    @Test
    void 소속_목록은_날짜_순이고_그날은_시각_순에_시각_없는_거래가_끝이며_쪽으로_나눈다() {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-12 18:00");
        TransactionView included = change(spend("2026-11-01", null, food, 1), EventMode.INCLUDED, trip);
        TransactionView firstDay = spend("2026-11-10", null, food, 1);
        TransactionView first = spend("2026-11-10", "09:30", food, 1);
        TransactionView canceled = fixtures.cancel(user, spend("2026-11-11", "08:00", food, 1));
        TransactionView noon = spend("2026-11-11", "12:00", food, 1);
        TransactionView noonToo = spend("2026-11-11", "12:00", food, 1);
        fixtures.delete(user, spend("2026-11-11", "13:00", food, 1));
        change(spend("2026-11-11", "14:00", food, 1), EventMode.EXCLUDED, null);
        fixtures.income(user, ledgerId, cash, null, LocalDate.parse("2026-11-11"), 1);
        TransactionView last = spend("2026-11-12", "17:59", food, 1);
        spend("2026-11-12", "18:00", food, 1);
        // DB의 uuid 순서는 바이트 순서라 16진 글자의 순서와 같다(UUID.compareTo는 부호 있는 비교라 다르다).
        List<UUID> noons = List.of(noon.id(), noonToo.id()).stream()
                .sorted(Comparator.comparing(UUID::toString)).toList();

        List<UUID> paged = pages(after -> eventQuery.transactions(owner, ledgerId, trip, EventTransactionList.BOUND,
                after, 2));

        // 취소한 거래도 목록에는 나온다(거래 목록과 같다). 숫자에서만 빠진다.
        assertThat(paged).containsExactly(included.id(), first.id(), firstDay.id(), canceled.id(), noons.get(0),
                noons.get(1), last.id());
        assertThat(eventQuery.transactions(owner, ledgerId, trip, EventTransactionList.BOUND, null, 7).next())
                .as("마지막 쪽이면 다음 키가 없다").isNull();
    }

    @Test
    void 제외_목록은_기간_안에서_직접_뺀_지출이다() {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-12 18:00");
        TransactionView firstDay = change(spend("2026-11-10", null, food, 1), EventMode.EXCLUDED, null);
        TransactionView inside = change(spend("2026-11-11", "12:00", food, 1), EventMode.EXCLUDED, null);
        TransactionView lastMinute = change(spend("2026-11-12", "17:59", food, 1), EventMode.EXCLUDED, null);
        change(spend("2026-11-10", "09:29", food, 1), EventMode.EXCLUDED, null); // 기간 밖
        change(spend("2026-11-12", "18:00", food, 1), EventMode.EXCLUDED, null); // 종료: 밖
        change(spend("2026-11-09", null, food, 1), EventMode.EXCLUDED, null); // 전날
        fixtures.delete(user, change(spend("2026-11-11", "13:00", food, 1), EventMode.EXCLUDED, null));
        change(fixtures.income(user, ledgerId, cash, null, LocalDate.parse("2026-11-11"), 1), EventMode.EXCLUDED, null);
        spend("2026-11-11", "14:00", food, 1); // 소속

        assertThat(pages(after -> eventQuery.transactions(owner, ledgerId, trip, EventTransactionList.EXCLUDED, after,
                1)))
                .containsExactly(firstDay.id(), inside.id(), lastMinute.id());
    }

    @Test
    void 넣을_수_있는_거래는_기간_앞뒤_7일의_이_이벤트_소속이_아닌_지출이고_날짜_역순이다() {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-12 18:00");
        UUID other = event("출장", "2026-11-15 00:00", "2026-11-16 00:00");
        spend("2026-11-02", null, food, 1); // 시작일 8일 전
        TransactionView weekBefore = spend("2026-11-03", null, food, 1);
        change(spend("2026-11-04", null, food, 1), EventMode.INCLUDED, trip); // 이 이벤트에 직접 넣음
        TransactionView refund = refund("2026-11-05", null, food, 1);
        fixtures.cancel(user, spend("2026-11-06", null, food, 1));
        fixtures.delete(user, spend("2026-11-06", null, food, 1));
        fixtures.income(user, ledgerId, cash, null, LocalDate.parse("2026-11-06"), 1);
        TransactionView beforeStart = spend("2026-11-10", "09:29", food, 1);
        spend("2026-11-10", "09:30", food, 1); // 이 이벤트 소속
        TransactionView excluded = change(spend("2026-11-11", "12:00", food, 1), EventMode.EXCLUDED, null);
        TransactionView includedOther = change(spend("2026-11-11", "15:00", food, 1), EventMode.INCLUDED, other);
        TransactionView atEnd = spend("2026-11-12", "18:00", food, 1);
        TransactionView otherEvent = spend("2026-11-15", "10:00", food, 1);
        TransactionView weekAfter = spend("2026-11-19", null, food, 1); // 마지막 날 7일 뒤
        spend("2026-11-20", null, food, 1); // 8일 뒤

        List<UUID> paged = pages(after -> eventQuery.candidates(owner, ledgerId, trip, after, 3));

        assertThat(paged).containsExactly(weekAfter.id(), otherEvent.id(), atEnd.id(), includedOther.id(),
                excluded.id(), beforeStart.id(), refund.id(), weekBefore.id());
    }

    @Test
    void 넣을_수_있는_거래의_앞뒤_7일은_종료가_00시면_그_전날부터_세고_달을_넘는다() {
        UUID day = event("하루", "2026-11-01 00:00", "2026-11-02 00:00");
        spend("2026-10-24", null, food, 1);
        TransactionView first = spend("2026-10-25", null, food, 1);
        TransactionView last = spend("2026-11-08", "23:59", food, 1);
        spend("2026-11-09", "00:00", food, 1); // 종료일(11-02)부터 세면 들지만 기간의 마지막 날은 11-01이다

        assertThat(ids(eventQuery.candidates(owner, ledgerId, day, null, 50))).containsExactly(last.id(), first.id());
    }

    @Test
    void 다른_장부의_이벤트나_없는_이벤트는_404다() {
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        UUID otherEvent = eventService.create(other.getId(), otherLedger, command("남의 여행", "2026-11-10 09:30",
                "2026-11-12 18:00")).getId();

        for (UUID eventId : List.of(otherEvent, UUID.randomUUID())) {
            assertThatThrownBy(() -> eventQuery.detail(owner, ledgerId, eventId))
                    .isInstanceOf(NotLedgerMemberException.class);
            assertThatThrownBy(() -> eventQuery.transactions(owner, ledgerId, eventId, EventTransactionList.BOUND,
                    null, 50)).isInstanceOf(NotLedgerMemberException.class);
            assertThatThrownBy(() -> eventQuery.transactions(owner, ledgerId, eventId,
                    EventTransactionList.EXCLUDED, null, 50)).isInstanceOf(NotLedgerMemberException.class);
            assertThatThrownBy(() -> eventQuery.candidates(owner, ledgerId, eventId, null, 50))
                    .isInstanceOf(NotLedgerMemberException.class);
        }
    }

    @ParameterizedTest(name = "limit {0}")
    @CsvSource({"0", "51"})
    void 한_쪽은_1건부터_50건까지다(int limit) {
        UUID trip = event("여행", "2026-11-10 09:30", "2026-11-12 18:00");

        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> eventQuery.transactions(owner, ledgerId, trip, EventTransactionList.BOUND, null, limit))))
                .containsExactly("limit:OUT_OF_RANGE");
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> eventQuery.candidates(owner, ledgerId, trip, null, limit))))
                .containsExactly("limit:OUT_OF_RANGE");
    }

    private static List<UUID> ids(EventTransactions page) {
        return page.items().stream().map(TransactionView::id).toList();
    }

    /** 다음 키가 없을 때까지 쪽을 이어 읽은 거래 id. */
    private static List<UUID> pages(Function<TransactionKey, EventTransactions> page) {
        List<UUID> ids = new ArrayList<>();
        TransactionKey after = null;
        for (int read = 0; read < 20; read++) {
            EventTransactions next = page.apply(after);
            ids.addAll(ids(next));
            after = next.next();
            if (after == null) {
                return ids;
            }
        }
        throw new AssertionError("쪽이 끝나지 않는다: " + ids);
    }

    private static List<String> codes(InvalidRequestException rejected) {
        assertThat(rejected).isNotNull();
        return rejected.errors().stream().map(error -> error.field() + ":" + error.code()).toList();
    }

    private UUID category(String name, UUID parentId) {
        return categoryService.create(owner, ledgerId, new CategoryCommand(name, CategoryKind.EXPENSE, parentId))
                .getId();
    }

    private TransactionView change(TransactionView tx, EventMode mode, UUID eventId) {
        return eventService.changeTransactionEvent(owner, tx.id(), transactionService.get(owner, tx.id()).version(),
                mode, eventId, DEVICE);
    }

    private UUID event(String name, String start, String end) {
        return eventService.create(owner, ledgerId, command(name, start, end)).getId();
    }

    private static EventCommand command(String name, String start, String end) {
        String[] from = start.split(" ");
        String[] to = end.split(" ");
        return new EventCommand(name, LocalDate.parse(from[0]), LocalTime.parse(from[1]), LocalDate.parse(to[0]),
                LocalTime.parse(to[1]), true);
    }

    private TransactionView spend(String on, String time, UUID categoryId, long amount) {
        return entry(on, time, categoryId, amount, null);
    }

    private TransactionView refund(String on, String time, UUID categoryId, long amount) {
        return entry(on, time, categoryId, amount, RefundKind.REFUND);
    }

    private TransactionView entry(String on, String time, UUID categoryId, long amount, RefundKind refundKind) {
        return transactionService.create(owner, ledgerId, new Entry(UUID.randomUUID(), TransactionType.EXPENSE,
                LocalDate.parse(on), time == null ? null : LocalTime.parse(time), cash, categoryId, amount, refundKind,
                null, null, null), DEVICE);
    }
}
