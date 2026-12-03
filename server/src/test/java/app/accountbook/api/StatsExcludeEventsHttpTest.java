package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * 통계 네 경로의 {@code excludeEvents}(#621, 계약 3절)의 HTTP 쪽: 없으면 {@code false}와 같고, {@code true}면 이벤트에 소속된
 * 지출을 빼며, 다른 값은 {@code excludeEvents}의 400이다. 소속 규칙과 경계는 {@code StatsExcludeEventsTest}가 본다.
 * 시계는 서울 2026-11-27 12:00이다.
 */
@LedgerApiTest
class StatsExcludeEventsHttpTest {

    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final JsonMapper JSON = new JsonMapper();
    private static final List<String> PATHS = List.of("daily?month=2026-11", "monthly?month=2026-11",
            "categories?month=2026-11", "yearly?year=2026");

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired CategoryService categoryService;
    @Autowired EventService eventService;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private UUID ledgerId;
    private UUID food;
    private ServerClient client;

    /** 이벤트 11-10 09:30 ~ 11-13 18:00. 그 안의 지출 1,000원은 빠지고 그 뒤의 지출 2,000원은 남는다. */
    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = user();
        ledgerId = fixtures.personalLedgerId(owner);
        UUID cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, LocalDate.of(2026, 1, 1)).getId();
        food = categoryService.create(owner.getId(), ledgerId, new CategoryCommand("식비", CategoryKind.EXPENSE, null))
                .getId();
        eventService.create(owner.getId(), ledgerId, new EventCommand("여행", LocalDate.of(2026, 11, 10),
                LocalTime.of(9, 30), LocalDate.of(2026, 11, 13), LocalTime.of(18, 0), true));
        fixtures.expense(owner, ledgerId, cash, food, LocalDate.of(2026, 11, 11), 1_000);
        fixtures.expense(owner, ledgerId, cash, food, LocalDate.of(2026, 11, 14), 2_000);
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    @AfterEach
    void removeTransactionsAndEvents() {
        jdbc.update("delete from change_log where ledger_id = ?", ledgerId);
        jdbc.update("delete from transaction where ledger_id = ?", ledgerId);
        jdbc.update("delete from event where ledger_id = ?", ledgerId);
    }

    @Test
    void 없으면_false와_같다() throws Exception {
        for (String path : PATHS) {
            Reply absent = stats(path);
            assertThat(absent.status()).as(path + " " + absent.body()).isEqualTo(200);
            assertThat(stats(path + "&excludeEvents=false").json()).as(path).isEqualTo(absent.json());
        }
        assertThat(stats("monthly?month=2026-11").json().get("expense").asLong()).isEqualTo(3_000);
    }

    @Test
    void true면_이벤트에_소속된_지출을_뺀다() throws Exception {
        assertThat(stats("daily?month=2026-11&excludeEvents=true").json()).isEqualTo(JSON.readTree(
                "{\"month\":\"2026-11\",\"days\":[{\"date\":\"2026-11-14\",\"income\":0,\"expense\":2000}]}"));
        assertThat(stats("monthly?month=2026-11&excludeEvents=true").json().get("expense").asLong())
                .isEqualTo(2_000);
        assertThat(stats("categories?month=2026-11&excludeEvents=true").json().get("categories")).isEqualTo(
                JSON.readTree("[{\"categoryId\":\"" + food + "\",\"amount\":2000,\"kind\":\"EXPENSE\","
                        + "\"children\":[]}]"));
        Reply yearly = stats("yearly?year=2026&excludeEvents=true");
        assertThat(yearly.json().get("expense").asLong()).isEqualTo(2_000);
        assertThat(yearly.json().get("months").get(10).get("expense").asLong()).isEqualTo(2_000);
    }

    /** true와 false만 받는다(ADR 002 2절). 대소문자, 숫자, 빈 값, 두 번 준 값은 형식 오류다. */
    @Test
    void true나_false가_아니면_excludeEvents의_400이다() throws Exception {
        for (String path : PATHS) {
            for (String value : List.of("TRUE", "1", "", "yes", "true&excludeEvents=false")) {
                stats(path + "&excludeEvents=" + value).assertFieldErrors("excludeEvents:INVALID_FORMAT");
            }
        }
    }

    @Test
    void 구성원이_아닌_장부는_excludeEvents가_틀려도_404다() throws Exception {
        UUID strangerLedger = fixtures.personalLedgerId(user());
        for (String path : PATHS) {
            for (String value : List.of("true", "bad")) {
                client.get("/api/v1/ledgers/" + strangerLedger + "/stats/" + path + "&excludeEvents=" + value)
                        .assertProblem(404, "Not Found", "NOT_FOUND");
            }
        }
    }

    private Reply stats(String pathAndQuery) throws Exception {
        return client.get("/api/v1/ledgers/" + ledgerId + "/stats/" + pathAndQuery);
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
