package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.transaction.TransactionCommand;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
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
 * 나갔거나 내보내진 사람의 이름(#696, P-309, F-205, 계약 3절 거래 응답의 사람 값). 거래 응답의 사람 값(createdBy, paidBy,
 * updatedBy)과 변경 이력의 actor는 그 장부의 지난 구성원 기록에 있는 사람에게도 지금 구성원과 같은 {@code {id, displayName}}을
 * 준다. 다른 장부의 지난 구성원은 이름이 없어 {@code null}이다. 나간 사람은 {@code GET /members}에 없고 이메일은 어디에도 없다.
 */
@LedgerApiTest
class TransactionPastMemberNameTest {

    /** 서울은 2026-11-27 12:00이다. */
    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    private static final String DEVICE = "test-device";
    private static final JsonMapper JSON = new JsonMapper();

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired TransactionService transactionService;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private User leaver;
    private User removed;
    private UUID ledgerId;
    private UUID cash;
    private ServerClient client;
    /** HTTP 테스트는 롤백되지 않는다. 거래를 만든 장부를 적어 두고 끝나면 지운다. */
    private final List<UUID> ledgers = new ArrayList<>();

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = user();
        leaver = user();
        removed = user();
        ledgerId = fixtures.personalLedgerId(owner);
        ledgers.add(ledgerId);
        fixtures.addMember(ledgerId, leaver, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, removed, LedgerRole.MEMBER);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, DAY).getId();
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    @AfterEach
    void removeTransactions() {
        ledgers.forEach(ledger -> {
            jdbc.update("delete from change_log where ledger_id = ?", ledger);
            jdbc.update("delete from transaction where ledger_id = ?", ledger);
        });
    }

    /**
     * 나간 사람(LEFT)이 적고 내보내진 사람(REMOVED)이 결제한 거래, 내보내진 사람이 고친 거래, 휴지통의 거래. 목록, 상세, 검색,
     * 휴지통, 변경 이력의 사람 값이 모두 그 사람의 id와 지금 표시 이름이다.
     */
    @Test
    void 나간_사람과_내보내진_사람의_이름이_목록_상세_검색_휴지통_이력에_나온다() throws Exception {
        UUID written = create(leaver, "같이 산 장", 12_000, removed.getId()).id();
        TransactionView paid = create(owner, "주유", 50_000, leaver.getId());
        UUID changed = fixtures.cancel(removed, paid).id();
        TransactionView toTrash = create(leaver, "버린 것", 3_000, removed.getId());
        UUID trashed = fixtures.delete(removed, toTrash).id();
        fixtures.endMembership(ledgerId, leaver, "LEFT");
        fixtures.endMembership(ledgerId, removed, "REMOVED");

        JsonNode list = ok(client.get(path() + "?month=2026-11"));
        JsonNode detail = ok(client.get(path() + "/" + written));
        JsonNode search = ok(client.get(path() + "/search?q=" + encoded("같이 산 장")));
        JsonNode trash = ok(client.get(path() + "/trash"));
        JsonNode history = ok(client.get(path() + "/" + trashed + "/history"));

        JsonNode listed = item(list, written);
        assertThat(listed.get("createdBy")).isEqualTo(person(leaver));
        assertThat(listed.get("paidBy")).isEqualTo(person(removed));
        assertThat(detail).isEqualTo(listed);
        assertThat(item(search, written)).isEqualTo(listed);
        JsonNode changedItem = item(list, changed);
        assertThat(changedItem.get("paidBy")).isEqualTo(person(leaver));
        assertThat(changedItem.get("updatedBy")).isEqualTo(person(removed));
        JsonNode trashedItem = item(trash, trashed);
        assertThat(List.of(trashedItem.get("createdBy"), trashedItem.get("paidBy"), trashedItem.get("updatedBy")))
                .containsExactly(person(leaver), person(removed), person(removed));
        assertThat(history.get("items").valueStream().map(it -> it.get("actor")).toList())
                .as("만든 사람은 나간 사람, 지운 사람은 내보내진 사람").containsExactly(person(leaver), person(removed));
        for (JsonNode body : List.of(list, detail, search, trash, history)) {
            assertThat(body.toString()).as("나간 사람의 이메일은 주지 않는다")
                    .doesNotContain(leaver.getEmail(), removed.getEmail());
        }
        assertThat(ok(client.get("/api/v1/ledgers/" + ledgerId + "/members")).get("items").valueStream()
                .map(member -> member.get("id").asString()).toList())
                .as("화면은 구성원 목록에 없는 id를 나간 구성원으로 본다")
                .containsExactly(owner.getId().toString());
    }

    /**
     * 이름은 그 장부의 지난 구성원 기록에서만 읽는다(ADR 009 결정 2, 사용자 둘). 다른 사람의 장부 B에서 나간 사람의 id가 A의 거래에
     * 들어 있어도 A에서는 {@code null}이고, B에서는 이름이 나온다.
     */
    @Test
    void 다른_장부의_지난_구성원_이름은_나오지_않는다() throws Exception {
        User otherOwner = user();
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        ledgers.add(otherLedger);
        UUID otherCash = fixtures.account(otherOwner, otherLedger, "현금", AccountType.CASH, 0, DAY).getId();
        User outsider = user();
        fixtures.addMember(otherLedger, outsider, LedgerRole.MEMBER);
        UUID inOther = transactionService.create(otherOwner.getId(), otherLedger, entry(otherCash, "B의 지출",
                outsider.getId()), DEVICE).id();
        fixtures.endMembership(otherLedger, outsider, "LEFT");
        UUID inMine = create(owner, "A의 지출", 8_000, null).id();
        // A의 구성원이었던 적이 없는 사람의 id는 앱으로 넣을 수 없어 DB에 바로 넣는다.
        jdbc.update("update transaction set paid_by = ? where id = ?", outsider.getId(), inMine);

        JsonNode mine = ok(client.get(path() + "/" + inMine));
        JsonNode mineListed = item(ok(client.get(path() + "?month=2026-11")), inMine);
        JsonNode theirs = ok(ServerClient.signedIn(port, otherOwner.getId(), NOW)
                .get("/api/v1/ledgers/" + otherLedger + "/transactions/" + inOther));

        assertThat(mine.get("paidBy").isNull()).as(mine.toString()).isTrue();
        assertThat(mineListed.get("paidBy").isNull()).isTrue();
        assertThat(theirs.get("paidBy")).isEqualTo(person(outsider));
        assertThat(mine.toString()).doesNotContain(outsider.getDisplayName());
    }

    // ---------------------------------------------------------------- 도우미

    private TransactionView create(User actor, String payee, long amount, UUID paidBy) {
        return transactionService.create(actor.getId(), ledgerId, entry(cash, payee, amount, paidBy), DEVICE);
    }

    private static TransactionCommand.Entry entry(UUID accountId, String payee, UUID paidBy) {
        return entry(accountId, payee, 10_000, paidBy);
    }

    private static TransactionCommand.Entry entry(UUID accountId, String payee, long amount, UUID paidBy) {
        return new TransactionCommand.Entry(UUID.randomUUID(), TransactionType.EXPENSE, DAY, null, accountId, null,
                amount, null, payee, null, paidBy);
    }

    private static JsonNode ok(Reply reply) {
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        return reply.json();
    }

    private static JsonNode item(JsonNode page, UUID id) {
        return page.get("items").valueStream()
                .filter(item -> item.get("id").asString().equals(id.toString()))
                .findFirst().orElseThrow(() -> new AssertionError(id + " 없음: " + page));
    }

    private static String encoded(String text) {
        return URLEncoder.encode(text, StandardCharsets.UTF_8);
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }

    private String path() {
        return "/api/v1/ledgers/" + ledgerId + "/transactions";
    }

    private static JsonNode person(User user) {
        return JSON.readTree("{\"id\":\"" + user.getId() + "\",\"displayName\":\"" + user.getDisplayName() + "\"}");
    }
}
