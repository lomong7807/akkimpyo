package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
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
 * 결제한 사람 고르기(#618, 계약 3절 {@code TransactionRequest.paidBy}, P-313). 고를 수 있는 사람은 지금 그 장부의 구성원(보기
 * 전용 포함)이다. 다른 장부의 사용자, 지난 구성원, 없는 id는 구분되지 않는 {@code 400 paidBy NOT_ALLOWED}다. 고치기에서 저장된
 * 값과 같은 id는 고르는 것이 아니라 그대로 두는 것이라 지금 구성원이 아니어도 받는다(#696).
 */
@LedgerApiTest
class TransactionPayerTest {

    /** 서울은 2026-11-27 12:00이다. */
    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    private static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired CategoryService categoryService;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private User member;
    private User viewer;
    private UUID ledgerId;
    private UUID cash;
    private UUID bank;
    private UUID food;
    private UUID salary;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = user();
        member = user();
        viewer = user();
        ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, DAY).getId();
        bank = fixtures.account(owner, ledgerId, "은행", AccountType.BANK, 0, DAY).getId();
        food = categoryService.create(owner.getId(), ledgerId,
                new CategoryCommand("식비", CategoryKind.EXPENSE, null)).getId();
        salary = categoryService.create(owner.getId(), ledgerId,
                new CategoryCommand("월급", CategoryKind.INCOME, null)).getId();
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    /** HTTP 테스트는 롤백되지 않는다. 거래 수를 DB 전체로 세는 테스트가 있어 만든 거래를 지운다. */
    @AfterEach
    void removeTransactions() {
        jdbc.update("delete from change_log where ledger_id = ?", ledgerId);
        jdbc.update("delete from transaction where ledger_id = ?", ledgerId);
    }

    @Test
    void 지출과_수입은_고른_구성원이_결제한_사람이고_보기_전용도_고를_수_있다() throws Exception {
        UUID expenseId = UUID.randomUUID();
        UUID incomeId = UUID.randomUUID();

        Reply expense = post(client, withPaidBy(expense(expenseId, 12_000), quoted(member.getId())));
        Reply income = post(client, withPaidBy(income(incomeId), quoted(viewer.getId().toString().toUpperCase())));

        assertThat(expense.status()).as(expense.body()).isEqualTo(201);
        assertThat(income.status()).as(income.body()).isEqualTo(201);
        assertThat(expense.json().get("paidBy")).isEqualTo(person(member));
        assertThat(income.json().get("paidBy")).as("수입에서는 받은 사람").isEqualTo(person(viewer));
        assertThat(List.of(expense.json().get("createdBy"), income.json().get("createdBy")))
                .containsOnly(person(owner));
        assertThat(paidBy(expenseId)).isEqualTo(member.getId());
        assertThat(paidBy(incomeId)).isEqualTo(viewer.getId());
    }

    @Test
    void 결제한_사람이_없거나_null이면_입력한_사람이다() throws Exception {
        ServerClient asMember = ServerClient.signedIn(port, member.getId(), NOW);
        UUID omitted = UUID.randomUUID();
        UUID nulled = UUID.randomUUID();

        Reply first = post(asMember, expense(omitted, 12_000));
        Reply second = post(asMember, withPaidBy(expense(nulled, 12_000), "null"));

        for (Reply reply : List.of(first, second)) {
            assertThat(reply.status()).as(reply.body()).isEqualTo(201);
            assertThat(List.of(reply.json().get("paidBy"), reply.json().get("createdBy"))).containsOnly(person(member));
        }
        assertThat(List.of(paidBy(omitted), paidBy(nulled))).containsOnly(member.getId());
    }

    @Test
    void 이체에_결제한_사람을_주면_400_NOT_ALLOWED이고_저장하지_않는다() throws Exception {
        UUID id = UUID.randomUUID();

        post(client, withPaidBy(transfer(id), quoted(owner.getId()))).assertFieldErrors("paidBy:NOT_ALLOWED");

        assertThat(stored(id)).isZero();
        Reply nulled = post(client, withPaidBy(transfer(id), "null"));
        assertThat(nulled.status()).as(nulled.body()).isEqualTo(201);
        assertThat(nulled.json().get("paidBy").isNull()).isTrue();
        assertThat(paidBy(id)).isNull();
    }

    /** 존재 여부가 드러나지 않도록 세 경우의 답이 같다(ADR 009 결정 2와 같은 규칙). */
    @Test
    void 지금_구성원이_아니면_400_NOT_ALLOWED이고_다른_장부_사용자_지난_구성원_없는_id의_답이_같다() throws Exception {
        UUID id = UUID.randomUUID();

        List<Reply> replies = outsiders().stream()
                .map(payer -> send(client, withPaidBy(expense(id, 12_000), quoted(payer))))
                .toList();

        for (Reply reply : replies) {
            reply.assertFieldErrors("paidBy:NOT_ALLOWED");
            assertThat(withoutRequestId(reply)).isEqualTo(withoutRequestId(replies.getFirst()));
        }
        assertThat(stored(id)).isZero();
    }

    @Test
    void 고치기로_결제한_사람을_바꾸면_version이_오르고_이력에_남으며_빼면_그대로다() throws Exception {
        UUID id = UUID.randomUUID();
        assertThat(post(client, expense(id, 12_000)).status()).isEqualTo(201);

        Reply changed = put(id, withVersion(withPaidBy(expenseBody(12_000), quoted(member.getId())), 1));
        Reply kept = put(id, withVersion(expenseBody(12_000), 2));
        Reply nulled = put(id, withVersion(withPaidBy(expenseBody(13_000), "null"), 2));

        assertThat(changed.status()).as(changed.body()).isEqualTo(200);
        assertThat(changed.json().get("version").asLong()).isEqualTo(2);
        assertThat(changed.json().get("paidBy")).isEqualTo(person(member));
        assertThat(changed.json().get("updatedBy")).isEqualTo(person(owner));
        assertThat(kept.status()).as(kept.body()).isEqualTo(200);
        assertThat(kept.json().get("version").asLong()).as("바뀐 것이 없다").isEqualTo(2);
        assertThat(kept.json().get("paidBy")).isEqualTo(person(member));
        assertThat(nulled.status()).as(nulled.body()).isEqualTo(200);
        assertThat(nulled.json().get("version").asLong()).isEqualTo(3);
        assertThat(nulled.json().get("paidBy")).as("null도 저장된 값을 둔다").isEqualTo(person(member));
        Reply history = client.get(path() + "/" + id + "/history");
        assertThat(history.status()).as(history.body()).isEqualTo(200);
        assertThat(history.json().get("items").get(1).get("changes")).isEqualTo(JSON.readTree(
                "[{\"field\":\"paidBy\",\"before\":\"" + owner.getId() + "\",\"after\":\"" + member.getId() + "\"}]"));
    }

    @Test
    void 고치기에서_지금_구성원이_아닌_사람으로_바꾸면_400이고_세_경우의_답이_같으며_거래는_그대로다() throws Exception {
        UUID id = UUID.randomUUID();
        assertThat(post(client, expense(id, 12_000)).status()).isEqualTo(201);

        List<Reply> replies = outsiders().stream()
                .map(payer -> sendPut(id, withVersion(withPaidBy(expenseBody(12_000), quoted(payer)), 1)))
                .toList();

        for (Reply reply : replies) {
            reply.assertFieldErrors("paidBy:NOT_ALLOWED");
            assertThat(withoutRequestId(reply)).isEqualTo(withoutRequestId(replies.getFirst()));
        }
        assertThat(paidBy(id)).isEqualTo(owner.getId());
        assertThat(jdbc.queryForObject("select version from transaction where id = ?", Long.class, id)).isEqualTo(1);
    }

    /**
     * 저장된 결제한 사람이 나간 뒤에도 그 거래를 고칠 수 있다(F-205, #696). 화면은 paidBy를 빼거나 저장된 그 id를 그대로 보낸다.
     * 둘 다 받고(숨긴 계좌를 그대로 둔 고치기와 같다) 응답의 paidBy에는 그 사람의 이름이 있다. 다른 지난 구성원으로 바꾸는 것은
     * 고르는 것이라 지금 구성원이 아니면 거부한다(P-313).
     */
    @Test
    void 결제한_사람이_나간_거래는_저장된_id를_그대로_보내거나_빼면_200이고_다른_지난_구성원으로_바꾸면_400이다()
            throws Exception {
        User former = user();
        User otherFormer = user();
        fixtures.addMember(ledgerId, former, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, otherFormer, LedgerRole.MEMBER);
        UUID id = UUID.randomUUID();
        assertThat(post(client, withPaidBy(expense(id, 12_000), quoted(former.getId()))).status()).isEqualTo(201);
        fixtures.endMembership(ledgerId, former, "LEFT");
        fixtures.endMembership(ledgerId, otherFormer, "REMOVED");

        Reply switched = put(id, withVersion(withPaidBy(expenseBody(15_000), quoted(otherFormer.getId())), 1));
        Reply resent = put(id, withVersion(withPaidBy(expenseBody(15_000),
                quoted(former.getId().toString().toUpperCase())), 1));
        Reply omitted = put(id, withVersion(expenseBody(16_000), 2));

        switched.assertFieldErrors("paidBy:NOT_ALLOWED");
        assertThat(resent.status()).as(resent.body()).isEqualTo(200);
        assertThat(resent.json().get("version").asLong()).isEqualTo(2);
        assertThat(resent.json().get("amount").asLong()).isEqualTo(15_000);
        assertThat(resent.json().get("paidBy")).as("나간 사람의 이름").isEqualTo(person(former));
        assertThat(omitted.status()).as(omitted.body()).isEqualTo(200);
        assertThat(omitted.json().get("version").asLong()).isEqualTo(3);
        assertThat(omitted.json().get("paidBy")).isEqualTo(person(former));
        assertThat(paidBy(id)).isEqualTo(former.getId());
    }

    // ---------------------------------------------------------------- 도우미

    /** 다른 장부의 사용자, 지난 구성원, 없는 id. */
    private List<UUID> outsiders() {
        User stranger = user();
        User former = user();
        fixtures.addMember(ledgerId, former, LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, former, "REMOVED");
        return List.of(stranger.getId(), former.getId(), UUID.randomUUID());
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }

    private UUID paidBy(UUID txId) {
        return jdbc.queryForObject("select paid_by from transaction where id = ?", UUID.class, txId);
    }

    private long stored(UUID txId) {
        return jdbc.queryForObject("select count(*) from transaction where id = ?", Long.class, txId);
    }

    private Reply post(ServerClient as, String json) throws Exception {
        return as.send("POST", path(), json, "Content-Type", "application/json", "Accept", "application/json");
    }

    private Reply send(ServerClient as, String json) {
        try {
            return post(as, json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Reply put(UUID id, String json) throws Exception {
        return client.send("PUT", path() + "/" + id, json, "Content-Type", "application/json", "Accept",
                "application/json");
    }

    private Reply sendPut(UUID id, String json) {
        try {
            return put(id, json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String path() {
        return "/api/v1/ledgers/" + ledgerId + "/transactions";
    }

    private String expense(UUID id, long amount) {
        return "{\"id\":\"" + id + "\"," + expenseBody(amount).substring(1);
    }

    /** id가 없는 지출 본문. 고치기에 쓴다. */
    private String expenseBody(long amount) {
        return "{\"type\":\"EXPENSE\",\"occurredOn\":\"2026-11-18\",\"accountId\":\"" + cash + "\",\"categoryId\":\""
                + food + "\",\"amount\":" + amount + "}";
    }

    private String income(UUID id) {
        return "{\"id\":\"" + id + "\",\"type\":\"INCOME\",\"occurredOn\":\"2026-11-18\",\"accountId\":\"" + bank
                + "\",\"categoryId\":\"" + salary + "\",\"amount\":3000000}";
    }

    private String transfer(UUID id) {
        return "{\"id\":\"" + id + "\",\"type\":\"TRANSFER\",\"occurredOn\":\"2026-11-18\",\"fromAccountId\":\""
                + bank + "\",\"toAccountId\":\"" + cash + "\",\"amount\":50000}";
    }

    /** @param value JSON 글자 그대로 */
    private static String withPaidBy(String body, String value) {
        return body.substring(0, body.length() - 1) + ",\"paidBy\":" + value + "}";
    }

    private static String withVersion(String body, long version) {
        return body.substring(0, body.length() - 1) + ",\"version\":" + version + "}";
    }

    private static String quoted(Object value) {
        return "\"" + value + "\"";
    }

    private static JsonNode person(User user) {
        return JSON.readTree("{\"id\":\"" + user.getId() + "\",\"displayName\":\"" + user.getDisplayName() + "\"}");
    }

    private static String withoutRequestId(Reply reply) {
        return reply.body().replace(reply.header("X-Request-Id"), "");
    }
}
