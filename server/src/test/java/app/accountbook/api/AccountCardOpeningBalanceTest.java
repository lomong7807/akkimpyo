package app.accountbook.api;

import static app.accountbook.api.AccountCreateTest.NOW;
import static app.accountbook.api.AccountCreateTest.body;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 카드 계좌의 시작 잔액은 0 이하다(#376). 카드는 "지금 갚을 금액"을 양수로 입력받아 음수로 저장하고(F-502),
 * 카드 잔액이 음수이면 갚을 금액이 있다는 뜻이다(P-207). 추가(#13)와 수정(#33)에서 0보다 크면
 * {@code openingBalance}의 {@code OUT_OF_RANGE}다. 이미 저장된 양수 값은 바꾸지 않고, 수정이 그 값을 그대로 두면 막지 않는다.
 */
@LedgerApiTest
class AccountCardOpeningBalanceTest {

    private static final LocalDate OPENING = LocalDate.of(2026, 11, 1);

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private UUID ledgerId;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    @ParameterizedTest(name = "카드 {0} → {1}")
    @CsvSource({"-1, 201", "0, 201", "1, 400", "9999999999, 400"})
    void 카드를_만들_때_시작_잔액이_0보다_크면_400이다(String openingBalance, int expected) throws Exception {
        Reply reply = create(body("\"신한카드\"", "\"CARD\"", openingBalance, "\"2026-11-01\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(expected);
        if (expected == 400) {
            reply.assertFieldErrors("openingBalance:OUT_OF_RANGE");
            assertThat(count()).isZero();
        } else {
            assertThat(reply.json().get("openingBalance").asString()).isEqualTo(openingBalance);
        }
    }

    @ParameterizedTest(name = "{0} 1원은 받는다")
    @CsvSource({"BANK", "CASH"})
    void 카드가_아닌_계좌는_양수를_그대로_받는다(String type) throws Exception {
        Reply reply = create(body("\"" + type + "\"", "\"" + type + "\"", "1", "\"2026-11-01\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(201);
    }

    @ParameterizedTest(name = "카드 -350000을 {0}로 고치면 {1}")
    @CsvSource({"-1, 200", "0, 200", "1, 400"})
    void 카드를_고칠_때_시작_잔액이_0보다_크면_400이고_바꾸지_않는다(String openingBalance, int expected)
            throws Exception {
        UUID card = fixtures.account(owner, ledgerId, "신한카드", AccountType.CARD, -350_000, OPENING).getId();

        Reply reply = put(card, body("\"신한카드\"", "\"CARD\"", openingBalance, "\"2026-11-01\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(expected);
        if (expected == 400) {
            reply.assertFieldErrors("openingBalance:OUT_OF_RANGE");
            assertThat(storedOpeningBalance(card)).isEqualTo(-350_000);
        } else {
            assertThat(storedOpeningBalance(card)).isEqualTo(Long.parseLong(openingBalance));
        }
    }

    @Test
    void 이미_저장된_양수_시작_잔액은_그대로_두면_다른_칸을_고칠_수_있다() throws Exception {
        UUID card = storedPositiveCard(5_000);

        Reply reply = put(card, body("\"새 이름 카드\"", "\"CARD\"", "5000", "\"2026-10-31\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(storedOpeningBalance(card)).as("저장된 값은 바꾸지 않는다").isEqualTo(5_000);
        assertThat(reply.json().get("name").asString()).isEqualTo("새 이름 카드");
    }

    @Test
    void 이미_저장된_양수_시작_잔액을_다른_양수로_바꾸면_400이다() throws Exception {
        UUID card = storedPositiveCard(5_000);

        put(card, body("\"신한카드\"", "\"CARD\"", "4000", "\"2026-11-01\""))
                .assertFieldErrors("openingBalance:OUT_OF_RANGE");

        assertThat(storedOpeningBalance(card)).isEqualTo(5_000);
    }

    @Test
    void 이미_저장된_양수_시작_잔액을_0_이하로_바꾸면_받는다() throws Exception {
        UUID card = storedPositiveCard(5_000);

        Reply reply = put(card, body("\"신한카드\"", "\"CARD\"", "-5000", "\"2026-11-01\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(storedOpeningBalance(card)).isEqualTo(-5_000);
    }

    @Test
    void 양수_시작_잔액인_은행을_카드로_바꾸면_400이다() throws Exception {
        UUID bank = fixtures.account(owner, ledgerId, "월급통장", AccountType.BANK, 5_000, OPENING).getId();

        put(bank, body("\"월급통장\"", "\"CARD\"", "5000", "\"2026-11-01\""))
                .assertFieldErrors("openingBalance:OUT_OF_RANGE");

        assertThat(jdbc.queryForObject("select type from account where id = ?", String.class, bank))
                .isEqualTo("BANK");
    }

    @Test
    void 양수_시작_잔액인_카드를_은행으로_바꾸면_받는다() throws Exception {
        UUID card = storedPositiveCard(5_000);

        Reply reply = put(card, body("\"신한카드\"", "\"BANK\"", "7000", "\"2026-11-01\""));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(storedOpeningBalance(card)).isEqualTo(7_000);
    }

    // ---------------------------------------------------------------- 도우미

    /** 이 검증 전에 API로 만들어진 값을 흉내 낸다. 서비스는 이제 만들지 않으므로 DB에 직접 넣는다. */
    private UUID storedPositiveCard(long openingBalance) {
        UUID card = fixtures.account(owner, ledgerId, "신한카드", AccountType.CARD, 0, OPENING).getId();
        jdbc.update("update account set opening_balance = ? where id = ?", openingBalance, card);
        return card;
    }

    private long storedOpeningBalance(UUID accountId) {
        return jdbc.queryForObject("select opening_balance from account where id = ?", Long.class, accountId);
    }

    private long count() {
        return jdbc.queryForObject("select count(*) from account where ledger_id = ?", Long.class, ledgerId);
    }

    private Reply create(String json) throws Exception {
        return client.send("POST", path(), json, "Content-Type", "application/json", "Accept", "application/json");
    }

    private Reply put(UUID accountId, String json) throws Exception {
        return client.send("PUT", path() + "/" + accountId, json, "Content-Type", "application/json",
                "Accept", "application/json");
    }

    private String path() {
        return "/api/v1/ledgers/" + ledgerId + "/accounts";
    }
}
