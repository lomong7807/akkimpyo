package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code PUT /api/v1/ledgers/{ledgerId}/transactions/{transactionId}/event}(#619, 계약 3절). 규칙과 경계는
 * {@code TransactionEventTest}가, 다른 장부의 거래·이벤트 id는 {@link ForeignIdAccessTest}가, 보기 전용과 지난 구성원은
 * {@link LedgerPermissionTableTest}가 본다.
 */
@LedgerApiTest
class TransactionEventHttpTest {

    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    private static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired EventService eventService;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private UUID ledgerId;
    private UUID cash;
    private UUID trip;
    private TransactionView expense;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, DAY).getId();
        trip = eventService.create(owner.getId(), ledgerId, new EventCommand("제주 여행", DAY.minusDays(1),
                LocalTime.of(9, 0), DAY.plusDays(1), LocalTime.of(9, 0), true)).getId();
        expense = fixtures.expense(owner, ledgerId, cash, null, DAY, 12_000);
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    /** HTTP 테스트는 롤백되지 않는다. */
    @AfterEach
    void removeRows() {
        jdbc.update("delete from change_log where ledger_id = ?", ledgerId);
        jdbc.update("delete from transaction where ledger_id = ?", ledgerId);
        jdbc.update("delete from event where ledger_id = ?", ledgerId);
    }

    @Test
    void 바꾸면_200이고_거래_응답에_소속_방식과_지금_이벤트가_있다() throws Exception {
        JsonNode auto = client.get(detail()).json();
        assertThat(auto.get("eventMode").asString()).isEqualTo("AUTO");
        assertThat(auto.get("event")).as("기간 안의 지출").isEqualTo(event(trip, "제주 여행"));

        Reply excluded = put("{\"version\":1,\"eventMode\":\"EXCLUDED\"}");
        assertThat(excluded.status()).as(excluded.body()).isEqualTo(200);
        assertThat(excluded.header("Content-Type")).isEqualTo("application/json");
        assertThat(excluded.json().get("eventMode").asString()).isEqualTo("EXCLUDED");
        assertThat(excluded.json().get("event").isNull()).isTrue();
        assertThat(excluded.json().get("version").asLong()).isEqualTo(2);

        Reply included = put("{\"version\":2,\"eventMode\":\"INCLUDED\",\"eventId\":\""
                + trip.toString().toUpperCase() + "\"}");
        assertThat(included.status()).as(included.body()).isEqualTo(200);
        assertThat(included.json().get("eventMode").asString()).isEqualTo("INCLUDED");
        assertThat(included.json().get("event")).isEqualTo(event(trip, "제주 여행"));
        assertThat(included.json()).as("상세와 같은 모양").isEqualTo(client.get(detail()).json());

        JsonNode history = client.get(detail() + "/history").json().get("items");
        assertThat(history.valueStream().map(item -> item.get("action").asString()))
                .containsExactlyInAnyOrder("CREATE", "EVENT_CHANGE", "EVENT_CHANGE");
        assertThat(history.valueStream().filter(item -> item.get("action").asString().equals("EVENT_CHANGE"))
                .flatMap(item -> item.get("changes").valueStream())
                .map(change -> change.get("field").asString())).containsOnly("eventMode", "eventId");
    }

    @Test
    void 낡은_version이면_지금_거래가_든_409_STALE_VERSION이다() throws Exception {
        JsonNode current = put("{\"version\":5,\"eventMode\":\"EXCLUDED\"}")
                .assertProblem(409, "Conflict", "STALE_VERSION").json().get("current");

        assertThat(current.get("version").asLong()).isEqualTo(1);
        assertThat(current.get("eventMode").asString()).isEqualTo("AUTO");
        assertThat(current.get("event")).isEqualTo(event(trip, "제주 여행"));
    }

    @Test
    void 본문을_읽을_수_없거나_넣을_수_없으면_400이고_거래는_그대로다() throws Exception {
        TransactionView income = fixtures.income(owner, ledgerId, cash, null, DAY, 5_000);

        put("{}").assertFieldErrors("version:REQUIRED", "eventMode:REQUIRED");
        put("{\"version\":\"1\",\"eventMode\":\"included\"}")
                .assertFieldErrors("version:INVALID_FORMAT", "eventMode:INVALID_FORMAT");
        put("{\"version\":1,\"eventMode\":\"INCLUDED\"}").assertFieldErrors("eventId:REQUIRED");
        put("{\"version\":1,\"eventMode\":\"AUTO\",\"eventId\":\"" + trip + "\"}")
                .assertFieldErrors("eventId:NOT_ALLOWED");
        put("{\"version\":1,\"eventMode\":\"INCLUDED\",\"eventId\":\"제주\"}").assertFieldErrors("eventId:INVALID_FORMAT");
        put("{\"version\":1,\"eventMode\":\"INCLUDED\",\"eventId\":\"" + UUID.randomUUID() + "\"}")
                .assertFieldErrors("eventId:NOT_FOUND");
        client.send("PUT", path() + "/" + income.id() + "/event",
                "{\"version\":1,\"eventMode\":\"INCLUDED\",\"eventId\":\"" + trip + "\"}",
                "Content-Type", "application/json").assertFieldErrors("eventMode:NOT_ALLOWED");

        assertThat(jdbc.queryForList("select event_mode || ' ' || version from transaction where ledger_id = ?",
                String.class, ledgerId)).containsOnly("AUTO 1");
    }

    /** 이벤트를 지우면 넣은 거래는 자동으로 돌아간다. 사람이 고친 것이 아니라 version은 그대로다(ADR 010 결정 2). */
    @Test
    void 이벤트를_지우면_넣은_거래는_AUTO로_돌아가고_version은_그대로다() throws Exception {
        UUID later = eventService.create(owner.getId(), ledgerId, new EventCommand("서울 출장", DAY.plusDays(3),
                LocalTime.of(9, 0), DAY.plusDays(4), LocalTime.of(9, 0), true)).getId();
        assertThat(put("{\"version\":1,\"eventMode\":\"INCLUDED\",\"eventId\":\"" + later + "\"}").status())
                .isEqualTo(200);

        assertThat(client.send("DELETE", "/api/v1/ledgers/" + ledgerId + "/events/" + later, null).status())
                .isEqualTo(204);

        JsonNode released = client.get(detail()).json();
        assertThat(released.get("eventMode").asString()).isEqualTo("AUTO");
        assertThat(released.get("event")).as("기간 규칙으로 돌아간다").isEqualTo(event(trip, "제주 여행"));
        assertThat(released.get("version").asLong()).isEqualTo(2);
    }

    private Reply put(String body) throws Exception {
        return client.send("PUT", detail() + "/event", body, "Content-Type", "application/json");
    }

    private String path() {
        return "/api/v1/ledgers/" + ledgerId + "/transactions";
    }

    private String detail() {
        return path() + "/" + expense.id();
    }

    private static JsonNode event(UUID id, String name) {
        return JSON.readTree("{\"id\":\"" + id + "\",\"name\":\"" + name + "\"}");
    }
}
