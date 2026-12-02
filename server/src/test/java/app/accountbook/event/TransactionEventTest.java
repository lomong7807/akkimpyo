package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import app.accountbook.account.AccountType;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.NotFoundException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.EventMode;
import app.accountbook.transaction.StaleVersionException;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 거래의 이벤트 소속(2단계 E2, #619, 계약 3절, ADR 010 결정 2·3). 소속 바꾸기는 거래의 version과 이력을 따르고, 지금 소속된
 * 이벤트는 직접 넣음·직접 뺌·기간 규칙(P-405, P-408)으로 정한다. 기간은 장부 시간대의 벽시계 일시이고 시작 포함·종료
 * 제외다(P-401). 거래의 날짜와 시각도 입력한 그대로라(P-202) 둘을 바꾸지 않고 비교한다.
 */
@IntegrationTest
class TransactionEventTest {

    static final String DEVICE = "iphone.safari";

    @Autowired EventService eventService;
    @Autowired TransactionService transactionService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;

    User user;
    UUID owner;
    UUID ledgerId;
    UUID cash;

    @BeforeEach
    void setUp() {
        user = fixtures.user("owner@example.com");
        owner = user.getId();
        ledgerId = fixtures.personalLedgerId(user);
        cash = fixtures.account(user, ledgerId, "현금", AccountType.CASH, 0, LocalDate.of(2026, 1, 1)).getId();
    }

    @Test
    void 넣고_빼고_자동으로_되돌리면_version이_오르고_이력이_남는다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        UUID outside = event("서울 출장", "2026-11-20 00:00", "2026-11-21 00:00");
        TransactionView tx = expense("2026-11-11", "12:00");
        assertThat(current(tx)).as("기간 안의 지출은 자동으로 든다").isEqualTo(trip);

        TransactionView included = change(tx, EventMode.INCLUDED, outside);
        assertThat(included.eventMode()).isEqualTo(EventMode.INCLUDED);
        assertThat(included.version()).isEqualTo(2);
        assertThat(current(tx)).as("직접 넣으면 기간과 상관없이 그 이벤트다").isEqualTo(outside);

        TransactionView excluded = change(included, EventMode.EXCLUDED, null);
        assertThat(excluded.version()).isEqualTo(3);
        assertThat(current(tx)).as("직접 빼면 기간 안이어도 없다").isNull();

        TransactionView auto = change(excluded, EventMode.AUTO, null);
        assertThat(auto.version()).isEqualTo(4);
        assertThat(current(tx)).isEqualTo(trip);

        assertThat(jdbc.queryForList("""
                select action || ':' || format_version from change_log where transaction_id = ? order by version
                """, String.class, tx.id()))
                .as("소속이 전후 모두 자동인 행만 형식 2다")
                .containsExactly("CREATE:2", "EVENT_CHANGE:3", "EVENT_CHANGE:3", "EVENT_CHANGE:3");
        assertThat(jdbc.queryForObject("""
                select after_value ->> 'manualEventId' from change_log where transaction_id = ? and version = 2
                """, String.class, tx.id())).isEqualTo(outside.toString());
    }

    @Test
    void 소속이_같으면_version을_올리지_않고_이력도_남기지_않는다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView tx = expense("2026-11-11", null);
        TransactionView untouched = expense("2026-11-11", null);
        TransactionView included = change(tx, EventMode.INCLUDED, trip);

        assertThat(change(included, EventMode.INCLUDED, trip).version()).isEqualTo(2);
        assertThat(change(untouched, EventMode.AUTO, null).version()).as("처음 값과 같은 자동").isEqualTo(1);
        entityManager.flush();
        assertThat(logCount(tx)).isEqualTo(2);
        assertThat(logCount(untouched)).isEqualTo(1);
    }

    /** 넣은 채로 고치면 소속은 남고 이력은 형식 3이다. 소속이 자동인 거래를 고친 이력은 형식 2 그대로다. */
    @Test
    void 넣은_거래를_고쳐도_소속은_남는다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView tx = change(expense("2026-11-11", null), EventMode.INCLUDED, trip);
        TransactionView other = expense("2026-11-11", null);

        TransactionView updated = transactionService.update(owner, tx.id(), tx.version(),
                entry(tx.id(), TransactionType.EXPENSE, "2026-11-25", null, 3_000), DEVICE);
        transactionService.update(owner, other.id(), other.version(),
                entry(other.id(), TransactionType.EXPENSE, "2026-11-25", null, 3_000), DEVICE);

        assertThat(updated.eventMode()).isEqualTo(EventMode.INCLUDED);
        assertThat(current(updated)).isEqualTo(trip);
        assertThat(formatVersion(tx, 3)).isEqualTo((short) 3);
        assertThat(formatVersion(other, 2)).isEqualTo((short) 2);
    }

    /** 거래 종류는 바꿀 수 없다(P-213). 그래서 "종류를 고칠 때 AUTO로 돌리기"는 일어나지 않는다(#619 수용 기준). */
    @Test
    void 종류를_바꾸는_수정은_거부되고_넣은_소속이_남는다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView tx = change(expense("2026-11-11", null), EventMode.INCLUDED, trip);

        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> transactionService.update(owner, tx.id(), tx.version(),
                        entry(tx.id(), TransactionType.INCOME, "2026-11-11", null, 1_000), DEVICE))))
                .containsExactly("type:NOT_ALLOWED");
        TransactionView kept = transactionService.get(owner, tx.id());
        assertThat(kept.eventMode()).isEqualTo(EventMode.INCLUDED);
        assertThat(kept.version()).isEqualTo(2);
    }

    /** 검사 순서: 구성원(404) → 형식(400) → 지출이 아닌 거래 넣기(400) → version(409) → 휴지통(409) → 이벤트(400). */
    @Test
    void 형식과_종류와_version과_휴지통과_이벤트를_차례로_본다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView tx = expense("2026-11-11", null);
        TransactionView income = fixtures.income(user, ledgerId, cash, null, LocalDate.of(2026, 11, 11), 5_000);

        assertThat(codes(rejected(tx, tx.version(), null, null))).containsExactly("eventMode:REQUIRED");
        assertThat(codes(rejected(tx, tx.version(), EventMode.INCLUDED, null))).containsExactly("eventId:REQUIRED");
        assertThat(codes(rejected(tx, tx.version(), EventMode.EXCLUDED, trip))).containsExactly("eventId:NOT_ALLOWED");
        assertThat(codes(rejected(income, 99, EventMode.INCLUDED, trip)))
                .as("지출이 아닌 거래는 넣을 수 없다. version보다 먼저다").containsExactly("eventMode:NOT_ALLOWED");
        assertThat(change(income, EventMode.EXCLUDED, null).eventMode()).as("빼기는 종류와 상관없다")
                .isEqualTo(EventMode.EXCLUDED);
        assertThat(catchThrowableOfType(StaleVersionException.class,
                () -> eventService.changeTransactionEvent(owner, tx.id(), 99, EventMode.INCLUDED, UUID.randomUUID(),
                        DEVICE))).as("이벤트보다 version이 먼저다").isNotNull();
        assertThat(codes(rejected(tx, tx.version(), EventMode.INCLUDED, UUID.randomUUID())))
                .containsExactly("eventId:NOT_FOUND");
        assertThat(catchThrowableOfType(NotFoundException.class,
                () -> eventService.changeTransactionEvent(owner, UUID.randomUUID(), 1, EventMode.AUTO, null, DEVICE)))
                .isNotNull();

        TransactionView trashed = fixtures.delete(user, expense("2026-11-11", null));
        assertThat(catchThrowableOfType(InvalidStateException.class,
                () -> eventService.changeTransactionEvent(owner, trashed.id(), trashed.version(), EventMode.INCLUDED,
                        UUID.randomUUID(), DEVICE))).as("휴지통은 이벤트보다 먼저다").isNotNull();
        TransactionView canceled = fixtures.cancel(user, expense("2026-11-11", null));
        assertThat(change(canceled, EventMode.INCLUDED, trip).eventMode()).as("취소한 거래도 바꿀 수 있다")
                .isEqualTo(EventMode.INCLUDED);
    }

    /** 다른 장부의 이벤트는 본문 값이라 400 eventId:NOT_FOUND다(계약 3절). 거래는 바뀌지 않는다. */
    @Test
    void 다른_장부의_이벤트에는_넣지_못한다() {
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        UUID otherEvent = eventService.create(other.getId(), otherLedger, command("남의 여행", "2026-11-10 09:30",
                "2026-11-13 18:00")).getId();
        TransactionView tx = expense("2026-11-11", null);

        assertThat(codes(rejected(tx, tx.version(), EventMode.INCLUDED, otherEvent)))
                .containsExactly("eventId:NOT_FOUND");
        assertThat(transactionService.get(owner, tx.id()).version()).isEqualTo(1);
        assertThat(eventService.currentEvents(otherLedger, List.of(tx.id()))).as("다른 장부로 물으면 없다").isEmpty();
    }

    /** 휴지통의 거래도 풀린다. 사람이 고친 것이 아니라 version, 고친 시각, 이력은 그대로다(ADR 010 결정 2). */
    @Test
    void 이벤트를_지우면_직접_넣은_거래는_자동으로_돌아가고_version과_이력은_그대로다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        UUID kept = event("서울 출장", "2026-11-20 00:00", "2026-11-21 00:00");
        TransactionView included = change(expense("2026-11-25", null), EventMode.INCLUDED, trip);
        TransactionView trashed = fixtures.delete(user, change(expense("2026-11-25", null), EventMode.INCLUDED, trip));
        TransactionView excluded = change(expense("2026-11-11", null), EventMode.EXCLUDED, null);
        TransactionView elsewhere = change(expense("2026-11-25", null), EventMode.INCLUDED, kept);
        entityManager.flush();
        Map<String, Object> before = row(included);
        long logs = jdbc.queryForObject("select count(*) from change_log where ledger_id = ?", Long.class, ledgerId);

        eventService.delete(owner, ledgerId, trip);

        assertThat(row(included)).containsEntry("event_mode", "AUTO").containsEntry("manual_event_id", null)
                .containsEntry("version", before.get("version")).containsEntry("updated_at", before.get("updated_at"));
        assertThat(row(trashed)).containsEntry("event_mode", "AUTO").containsEntry("version", trashed.version());
        assertThat(row(excluded)).containsEntry("event_mode", "EXCLUDED");
        assertThat(row(elsewhere)).containsEntry("event_mode", "INCLUDED").containsEntry("manual_event_id", kept);
        assertThat(jdbc.queryForObject("select count(*) from change_log where ledger_id = ?", Long.class, ledgerId))
                .isEqualTo(logs);
    }

    /** 시작 포함, 종료 제외. 시각 없는 거래는 그날 하루가 기간과 겹치면 든다. 자정에 끝나면 그날은 아니다. */
    @Test
    void 기간_규칙은_시작을_넣고_종료를_뺀다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        UUID weekend = event("주말", "2026-11-20 00:00", "2026-11-22 00:00");

        assertThat(current(expense("2026-11-10", "09:30"))).as("시작 그대로").isEqualTo(trip);
        assertThat(current(expense("2026-11-10", "09:29"))).as("시작 1분 전").isNull();
        assertThat(current(expense("2026-11-13", "17:59"))).isEqualTo(trip);
        assertThat(current(expense("2026-11-13", "18:00"))).as("종료 그대로").isNull();
        assertThat(current(expense("2026-11-10", null))).as("시작하는 날").isEqualTo(trip);
        assertThat(current(expense("2026-11-13", null))).as("끝나는 날").isEqualTo(trip);
        assertThat(current(expense("2026-11-09", null))).isNull();
        assertThat(current(expense("2026-11-14", null))).isNull();
        assertThat(current(expense("2026-11-20", null))).isEqualTo(weekend);
        assertThat(current(expense("2026-11-21", null))).isEqualTo(weekend);
        assertThat(current(expense("2026-11-22", null))).as("자정에 끝나면 그날은 아니다").isNull();
        assertThat(current(expense("2026-11-19", null))).isNull();
    }

    /** 자동은 지출만 든다. 환불·돌려받음도 지출로 본다(ADR 010 결정 2). 수입·이체는 들지 않는다. */
    @Test
    void 기간_규칙은_지출만_본다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        LocalDate day = LocalDate.of(2026, 11, 11);
        UUID bank = fixtures.account(user, ledgerId, "은행", AccountType.BANK, 0, LocalDate.of(2026, 1, 1)).getId();

        assertThat(current(fixtures.refund(user, ledgerId, cash, null, day, 1_000))).isEqualTo(trip);
        assertThat(current(fixtures.reimbursement(user, ledgerId, cash, null, day, 1_000))).isEqualTo(trip);
        assertThat(current(fixtures.income(user, ledgerId, cash, null, day, 1_000))).isNull();
        assertThat(current(fixtures.transfer(user, ledgerId, cash, bank, day, 1_000))).isNull();
    }

    /** 시각 없는 거래는 그날 겹치는 이벤트가 하나뿐일 때만 든다(P-408). 시각이 있으면 그 시각의 이벤트다. */
    @Test
    void 하루에_이벤트가_둘이면_시각_없는_거래는_어느_쪽에도_들지_않는다() {
        UUID morning = event("오전 행사", "2026-11-10 00:00", "2026-11-10 12:00");
        UUID afternoon = event("오후 행사", "2026-11-10 12:00", "2026-11-11 00:00");

        assertThat(current(expense("2026-11-10", null))).isNull();
        assertThat(current(expense("2026-11-10", "11:59"))).isEqualTo(morning);
        assertThat(current(expense("2026-11-10", "12:00"))).isEqualTo(afternoon);
    }

    @Test
    void 달을_넘는_이벤트는_두_달의_거래를_모두_본다() {
        UUID night = event("송년 여행", "2026-10-31 22:00", "2026-11-01 02:00");

        assertThat(current(expense("2026-10-31", "21:59"))).isNull();
        assertThat(current(expense("2026-10-31", "23:30"))).isEqualTo(night);
        assertThat(current(expense("2026-11-01", "01:59"))).isEqualTo(night);
        assertThat(current(expense("2026-11-01", "02:00"))).isNull();
        assertThat(current(expense("2026-10-31", null))).isEqualTo(night);
        assertThat(current(expense("2026-11-01", null))).isEqualTo(night);
    }

    /** 장부 시간대는 비교에 쓰지 않는다. 뉴욕 장부여도 저장된 벽시계 값끼리 본다(P-202). */
    @Test
    void 서울이_아닌_장부도_저장된_일시_그대로_비교한다() {
        jdbc.update("update ledger set timezone = 'America/New_York' where id = ?", ledgerId);
        UUID trip = event("뉴욕 여행", "2026-11-10 09:30", "2026-11-10 10:00");

        assertThat(current(expense("2026-11-10", "09:30"))).isEqualTo(trip);
        assertThat(current(expense("2026-11-10", "09:59"))).isEqualTo(trip);
        assertThat(current(expense("2026-11-10", "10:00"))).isNull();
        assertThat(current(expense("2026-11-10", null))).isEqualTo(trip);
    }

    @Test
    void 지금_소속은_거래_id로_한_번에_묻고_소속이_없는_거래는_빠진다() {
        UUID trip = event("제주 여행", "2026-11-10 09:30", "2026-11-13 18:00");
        TransactionView in = expense("2026-11-11", null);
        TransactionView out = expense("2026-11-25", null);

        assertThat(eventService.currentEvents(ledgerId, List.of(in.id(), out.id(), UUID.randomUUID())))
                .containsOnlyKeys(in.id())
                .containsEntry(in.id(), new CurrentEvent(trip, "제주 여행"));
        assertThat(eventService.currentEvents(ledgerId, List.of())).isEmpty();
    }

    private TransactionView change(TransactionView tx, EventMode mode, UUID eventId) {
        return eventService.changeTransactionEvent(owner, tx.id(), transactionService.get(owner, tx.id()).version(),
                mode, eventId, DEVICE);
    }

    private InvalidRequestException rejected(TransactionView tx, long version, EventMode mode, UUID eventId) {
        return catchThrowableOfType(InvalidRequestException.class,
                () -> eventService.changeTransactionEvent(owner, tx.id(), version, mode, eventId, DEVICE));
    }

    private UUID current(TransactionView tx) {
        CurrentEvent event = eventService.currentEvents(ledgerId, List.of(tx.id())).get(tx.id());
        return event == null ? null : event.id();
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

    private TransactionView expense(String on, String time) {
        UUID id = UUID.randomUUID();
        return transactionService.create(owner, ledgerId, entry(id, TransactionType.EXPENSE, on, time, 1_000), DEVICE);
    }

    private Entry entry(UUID id, TransactionType type, String on, String time, long amount) {
        return new Entry(id, type, LocalDate.parse(on), time == null ? null : LocalTime.parse(time), cash, null, amount,
                null, null, null, null);
    }

    private Map<String, Object> row(TransactionView tx) {
        return jdbc.queryForMap("select event_mode, manual_event_id, version, updated_at from transaction where id = ?",
                tx.id());
    }

    private long logCount(TransactionView tx) {
        return jdbc.queryForObject("select count(*) from change_log where transaction_id = ?", Long.class, tx.id());
    }

    private short formatVersion(TransactionView tx, long version) {
        return jdbc.queryForObject("select format_version from change_log where transaction_id = ? and version = ?",
                Short.class, tx.id(), version);
    }

    private static List<String> codes(InvalidRequestException rejected) {
        assertThat(rejected).isNotNull();
        return rejected.errors().stream().map(error -> error.field() + ":" + error.code()).toList();
    }
}
