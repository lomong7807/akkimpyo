package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;

/**
 * 이벤트의 숫자와 거래 목록 경로(#620, 계약 3절, F-407, F-408). 규칙과 경계는 {@code EventNumbersTest}가, 다른 장부의 이벤트
 * id는 {@link ForeignIdAccessTest}가, 권한 단계는 {@link LedgerPermissionTableTest}가 본다.
 */
@LedgerApiTest
class EventNumbersHttpTest {

    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired EventService eventService;
    @Autowired CategoryService categoryService;

    private User owner;
    private UUID ledgerId;
    private UUID cash;
    private UUID trip;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, DAY).getId();
        // 11-17 09:00 ~ 11-19 09:00: 사흘
        trip = event("제주 여행", DAY.minusDays(1), DAY.plusDays(1));
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    @Test
    void 상세는_목록의_항목에_일수와_하루_평균과_기간_밖_건수와_카테고리를_더한다() throws Exception {
        expense(DAY, 10_000);
        expense(DAY.plusDays(1), 2_001);

        Reply reply = client.get(events() + "/" + trip);

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        JsonNode detail = reply.json();
        assertThat(detail.propertyNames()).containsExactly("id", "name", "startDate", "startTime", "endDate", "endTime",
                "excludeRecurring", "totalAmount", "createdAt", "updatedAt", "days", "dailyAverage",
                "outOfPeriodCount", "categories");
        assertThat(detail.get("totalAmount").asLong()).isEqualTo(12_001);
        assertThat(detail.get("days").asInt()).isEqualTo(3);
        assertThat(detail.get("dailyAverage").asLong()).as("4,000.33").isEqualTo(4_000);
        assertThat(detail.get("outOfPeriodCount").asInt()).isZero();
        JsonNode category = detail.get("categories").get(0);
        assertThat(category.propertyNames()).containsExactly("categoryId", "amount");
        assertThat(category.get("categoryId").asString())
                .isEqualTo(categoryService.uncategorized(ledgerId, CategoryKind.EXPENSE).getId().toString());
        assertThat(category.get("amount").asLong()).isEqualTo(12_001);
        JsonNode item = client.get(events()).json().get("items").get(0);
        assertThat(item.propertyNames()).containsExactly("id", "name", "startDate", "startTime", "endDate", "endTime",
                "excludeRecurring", "totalAmount", "createdAt", "updatedAt");
        item.propertyNames().forEach(name -> assertThat(detail.get(name)).as(name).isEqualTo(item.get(name)));
    }

    @Test
    void 만들고_고친_응답에도_그_때의_총액이_있다() throws Exception {
        expense(DAY.plusDays(3), 5_000);
        String body = "{\"name\":\"출장\",\"startDate\":\"2026-11-21\",\"startTime\":\"00:00\","
                + "\"endDate\":\"2026-11-22\",\"endTime\":\"00:00\"}";

        Reply created = client.postJson(events(), body);

        assertThat(created.status()).as(created.body()).isEqualTo(201);
        assertThat(created.json().get("totalAmount").asLong()).isEqualTo(5_000);
        Reply updated = client.send("PUT", events() + "/" + created.json().get("id").asString(),
                body.replace("2026-11-21", "2026-11-22").replace("2026-11-22\",\"endTime", "2026-11-23\",\"endTime"),
                "Content-Type", "application/json");
        assertThat(updated.status()).as(updated.body()).isEqualTo(200);
        assertThat(updated.json().get("totalAmount").asLong()).isZero();
    }

    @Test
    void 소속_목록은_거래_목록과_같은_모양이고_cursor로_이어_읽는다() throws Exception {
        TransactionView first = expense(DAY.minusDays(1), 1_000);
        TransactionView second = expense(DAY, 2_000);
        TransactionView third = expense(DAY.plusDays(1), 3_000);

        Reply firstPage = client.get(events() + "/" + trip + "/transactions?limit=2");

        assertThat(firstPage.status()).as(firstPage.body()).isEqualTo(200);
        assertThat(firstPage.json().propertyNames()).containsExactly("items", "nextCursor");
        assertThat(ids(firstPage)).containsExactly(first.id().toString(), second.id().toString());
        JsonNode listed = client.get(transactions() + "?month=2026-11").json().get("items");
        firstPage.json().get("items").valueStream().forEach(item -> assertThat(item)
                .as("거래 목록의 항목과 같다").isEqualTo(byId(listed, item.get("id").asString())));
        String cursor = firstPage.json().get("nextCursor").asString();
        Reply secondPage = client.get(events() + "/" + trip + "/transactions?membership=BOUND&cursor=" + cursor);
        assertThat(ids(secondPage)).containsExactly(third.id().toString());
        assertThat(secondPage.json().get("nextCursor").isNull()).isTrue();
        Reply excluded = client.get(events() + "/" + trip + "/transactions?membership=EXCLUDED");
        assertThat(excluded.status()).as(excluded.body()).isEqualTo(200);
        assertThat(ids(excluded)).isEmpty();
        assertThat(excluded.json().get("nextCursor").isNull()).isTrue();
    }

    @Test
    void 넣을_수_있는_거래는_날짜_역순이고_cursor로_이어_읽는다() throws Exception {
        TransactionView weekBefore = expense(DAY.minusDays(8), 1_000);
        expense(DAY.minusDays(9), 1_000);
        TransactionView weekAfter = expense(DAY.plusDays(8), 1_000);
        expense(DAY, 1_000);

        Reply firstPage = client.get(events() + "/" + trip + "/candidates?limit=1");

        assertThat(firstPage.status()).as(firstPage.body()).isEqualTo(200);
        assertThat(firstPage.json().propertyNames()).containsExactly("items", "nextCursor");
        assertThat(ids(firstPage)).containsExactly(weekAfter.id().toString());
        Reply secondPage = client.get(events() + "/" + trip + "/candidates?cursor="
                + firstPage.json().get("nextCursor").asString());
        assertThat(ids(secondPage)).containsExactly(weekBefore.id().toString());
        assertThat(secondPage.json().get("nextCursor").isNull()).isTrue();
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', value = {
            "/transactions?membership=bound | membership:INVALID_FORMAT",
            "/transactions?membership=AUTO | membership:INVALID_FORMAT",
            "/transactions?membership= | membership:INVALID_FORMAT",
            "/transactions?limit=abc | limit:INVALID_FORMAT",
            "/transactions?limit=0 | limit:OUT_OF_RANGE",
            "/transactions?limit=51 | limit:OUT_OF_RANGE",
            "/transactions?cursor=abc | cursor:INVALID_FORMAT",
            "/candidates?limit=1.5 | limit:INVALID_FORMAT",
            "/candidates?limit=51 | limit:OUT_OF_RANGE",
            "/candidates?cursor=abc | cursor:INVALID_FORMAT"})
    void 틀린_쿼리는_400이다(String query, String expected) throws Exception {
        client.get(events() + "/" + trip + query).assertFieldErrors(expected);
    }

    @Test
    void cursor는_받은_목록에서만_쓴다() throws Exception {
        expense(DAY.minusDays(1), 1_000);
        expense(DAY, 1_000);
        expense(DAY.minusDays(5), 1_000);
        expense(DAY.minusDays(6), 1_000);
        UUID other = event("출장", DAY.plusDays(2), DAY.plusDays(3));
        String bound = client.get(events() + "/" + trip + "/transactions?limit=1").json().get("nextCursor").asString();
        String candidate = client.get(events() + "/" + trip + "/candidates?limit=1").json().get("nextCursor")
                .asString();

        client.get(events() + "/" + trip + "/transactions?membership=EXCLUDED&cursor=" + bound)
                .assertFieldErrors("cursor:INVALID_FORMAT");
        client.get(events() + "/" + trip + "/candidates?cursor=" + bound).assertFieldErrors("cursor:INVALID_FORMAT");
        client.get(events() + "/" + trip + "/transactions?cursor=" + candidate)
                .assertFieldErrors("cursor:INVALID_FORMAT");
        client.get(events() + "/" + other + "/transactions?cursor=" + bound).assertFieldErrors("cursor:INVALID_FORMAT");
        client.get(transactions() + "?cursor=" + bound).assertFieldErrors("cursor:INVALID_FORMAT");
        assertThat(client.get(events() + "/" + trip + "/transactions?cursor=" + bound).status()).isEqualTo(200);
    }

    private UUID event(String name, LocalDate start, LocalDate end) {
        return eventService.create(owner.getId(), ledgerId, new EventCommand(name, start, LocalTime.of(9, 0), end,
                LocalTime.of(9, 0), true)).getId();
    }

    private TransactionView expense(LocalDate on, long amount) {
        return fixtures.expense(owner, ledgerId, cash, null, on, amount);
    }

    private static List<String> ids(Reply reply) {
        return reply.json().get("items").valueStream().map(item -> item.get("id").asString()).toList();
    }

    private static JsonNode byId(JsonNode items, String id) {
        return items.valueStream().filter(item -> item.get("id").asString().equals(id)).findFirst().orElseThrow();
    }

    private String events() {
        return "/api/v1/ledgers/" + ledgerId + "/events";
    }

    private String transactions() {
        return "/api/v1/ledgers/" + ledgerId + "/transactions";
    }
}
