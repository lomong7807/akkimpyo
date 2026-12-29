package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.Ledger;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/**
 * 장부 만들기·목록·이름 바꾸기(계약 2절, 3절, #610). 응답의 {@code Ledger}는 {@code {id, name, role, memberCount, deletedAt,
 * purgeAt}}이다. 요청은 롤백되지 않으므로 테스트마다 새 사용자를 만든다.
 */
@LedgerApiTest
class LedgerHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-01T15:30:00Z");
    private static final String LEDGERS = "/api/v1/ledgers";
    private static final List<String> FIELDS = List.of("id", "name", "role", "memberCount", "deletedAt", "purgeAt");
    private static final String THIRTY = "가".repeat(30);

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private User me;
    private UUID personal;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        me = user();
        personal = fixtures.personalLedgerId(me);
        client = ServerClient.signedIn(port, me.getId(), NOW);
    }

    // ---------------------------------------------------------------- 목록

    @Test
    void 목록은_내가_구성원인_장부와_내_역할과_구성원_수다() throws Exception {
        User owner = user();
        UUID shared = fixtures.personalLedgerId(owner);
        fixtures.addMember(shared, me, LedgerRole.VIEWER);
        fixtures.addMember(shared, user(), LedgerRole.MEMBER);
        UUID elsewhere = fixtures.personalLedgerId(user());

        Reply reply = client.get(LEDGERS);

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        assertThat(reply.json().propertyNames()).containsExactly("items");
        List<JsonNode> items = reply.json().get("items").valueStream().toList();
        assertThat(items).hasSize(2);
        assertLedger(items.get(0), personal, Ledger.PERSONAL_LEDGER_NAME, "OWNER", 1);
        assertLedger(items.get(1), shared, Ledger.PERSONAL_LEDGER_NAME, "VIEWER", 3);
        assertThat(reply.body()).doesNotContain(elsewhere.toString());
        assertThat(client.get(LEDGERS + "?deleted=false").json()).as("deleted 기본은 false").isEqualTo(reply.json());
    }

    @Test
    void 삭제된_장부_목록은_장부_삭제_전에는_비어_있다() throws Exception {
        Reply reply = client.get(LEDGERS + "?deleted=true");

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.json().get("items").isEmpty()).isTrue();
    }

    @ParameterizedTest
    @MethodSource
    void deleted는_true나_false만_받는다(String value) throws Exception {
        client.get(LEDGERS + "?deleted=" + value).assertFieldErrors("deleted:INVALID_FORMAT");
    }

    static Stream<String> deleted는_true나_false만_받는다() {
        return Stream.of("yes", "1", "TRUE", "");
    }

    @Test
    void 로그인하지_않으면_401이다() throws Exception {
        ServerClient anonymous = ServerClient.anonymous(port);

        anonymous.get(LEDGERS).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        anonymous.postJson(LEDGERS, body("새 장부")).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThat(ownedLedgers()).hasSize(1);
    }

    // ---------------------------------------------------------------- 만들기

    @Test
    void 만들면_201이고_나는_소유자이며_기본_카테고리와_미분류가_들어_있다() throws Exception {
        Reply reply = client.postJson(LEDGERS, body("\\u3000여행 장부 "));

        assertThat(reply.status()).as(reply.body()).isEqualTo(201);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        UUID created = UUID.fromString(reply.json().get("id").asString());
        assertLedger(reply.json(), created, "여행 장부", "OWNER", 1);
        assertThat(client.get(LEDGERS).json().get("items").valueStream().map(item -> item.get("id").asString()))
                .containsExactly(personal.toString(), created.toString());
        assertThat(client.get("/api/v1/me").json().get("ledgers").valueStream()
                .map(ledger -> ledger.get("name").asString() + " " + ledger.get("role").asString()))
                .containsExactly(Ledger.PERSONAL_LEDGER_NAME + " OWNER", "여행 장부 OWNER");

        Reply categories = client.get(LEDGERS + "/" + created + "/categories");
        assertThat(categories.status()).as("새 장부의 장부 경로가 열린다: " + categories.body()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select count(*) from category where ledger_id = ?", Integer.class, created))
                .as("지출 11, 수입 4, 미분류 2(P-223)").isEqualTo(17);
        assertThat(jdbc.queryForList("select kind from category where ledger_id = ? and system order by kind",
                String.class, created)).containsExactly("EXPENSE", "INCOME");
    }

    @Test
    void 이름이_겹쳐도_되고_같은_요청을_두_번_보내면_장부가_둘_생긴다() throws Exception {
        Reply first = client.postJson(LEDGERS, body(Ledger.PERSONAL_LEDGER_NAME));
        Reply second = client.postJson(LEDGERS, body(Ledger.PERSONAL_LEDGER_NAME));

        assertThat(first.status()).as(first.body()).isEqualTo(201);
        assertThat(second.status()).as(second.body()).isEqualTo(201);
        assertThat(first.json().get("id")).isNotEqualTo(second.json().get("id"));
        assertThat(ownedLedgers()).hasSize(3);
    }

    @Test
    void 소유한_장부가_20개면_409_LEDGER_LIMIT_REACHED이고_아무_행도_생기지_않는다() throws Exception {
        for (int i = 0; i < 18; i++) {
            ownLedger();
        }
        // 다른 사람의 장부에 구성원으로 들어간 것은 세지 않는다.
        fixtures.addMember(fixtures.personalLedgerId(user()), me, LedgerRole.MEMBER);
        assertThat(ownedLedgers()).as("가입의 장부를 더해").hasSize(19);
        Reply twentieth = client.postJson(LEDGERS, body("스무째"));
        assertThat(twentieth.status()).as(twentieth.body()).isEqualTo(201);
        assertThat(ownedLedgers()).hasSize(20);
        long rows = rows();

        Reply full = client.postJson(LEDGERS, body("스물한째")).assertProblem(409, "Conflict", "LEDGER_LIMIT_REACHED");

        assertThat(ownedLedgers()).hasSize(20);
        assertThat(rows()).as("장부·구성원·카테고리 행이 늘지 않는다").isEqualTo(rows);
        assertThat(jdbc.queryForObject("select count(*) from ledger where name = ?", Long.class, "스물한째")).isZero();
        assertThat(full.body()).doesNotContain("스물한째");
        client.postJson(LEDGERS, body("")).assertFieldErrors("name:REQUIRED");
    }

    /** 삭제했지만 영구 삭제 전인 장부도 소유한 장부로 센다(#664 결정, #614). 그래서 복구는 상한을 따로 보지 않는다. */
    @Test
    void 삭제된_장부도_세어_살아_있는_19개와_삭제된_1개면_409_LEDGER_LIMIT_REACHED다() throws Exception {
        for (int i = 0; i < 18; i++) {
            ownLedger();
        }
        UUID deleted = UUID.fromString(client.postJson(LEDGERS, body("휴지통")).json().get("id").asString());
        Reply delete = client.send("DELETE", LEDGERS + "/" + deleted, null);
        assertThat(delete.status()).as(delete.body()).isEqualTo(204);
        assertThat(ownedLedgers()).as("가입의 장부와 삭제된 장부를 더해").hasSize(20);
        assertThat(jdbc.queryForObject("""
                select count(*) from ledger_member m join ledger l on l.id = m.ledger_id
                 where m.user_id = ? and m.role = 'OWNER' and l.deleted_at is null
                """, Long.class, me.getId())).as("살아 있는 장부").isEqualTo(19);
        long rows = rows();

        client.postJson(LEDGERS, body("스무째")).assertProblem(409, "Conflict", "LEDGER_LIMIT_REACHED");

        assertThat(ownedLedgers()).hasSize(20);
        assertThat(rows()).as("장부·구성원·카테고리 행이 늘지 않는다").isEqualTo(rows);
        assertThat(jdbc.queryForObject("select count(*) from ledger where name = ?", Long.class, "스무째")).isZero();
        Reply restored = client.send("POST", LEDGERS + "/" + deleted + "/restore", null);
        assertThat(restored.status()).as(restored.body()).isEqualTo(200);
        client.postJson(LEDGERS, body("스무째")).assertProblem(409, "Conflict", "LEDGER_LIMIT_REACHED");
    }

    @Test
    void 이름은_30자까지다() throws Exception {
        Reply reply = client.postJson(LEDGERS, body(THIRTY));

        assertThat(reply.status()).as(reply.body()).isEqualTo(201);
        assertThat(reply.json().get("name").asString()).isEqualTo(THIRTY);
    }

    @ParameterizedTest
    @MethodSource("wrongNames")
    void 이름이_틀리면_400이고_만들지_않는다(String body, String expected) throws Exception {
        client.postJson(LEDGERS, body).assertFieldErrors(expected);

        assertThat(ownedLedgers()).containsExactly(personal);
    }

    static Stream<Arguments> wrongNames() {
        return Stream.of(
                argumentSet("빠짐", "{}", "name:REQUIRED"),
                argumentSet("null", "{\"name\":null}", "name:REQUIRED"),
                argumentSet("빈 글자", body(""), "name:REQUIRED"),
                argumentSet("공백류뿐", body(" \\u3000 "), "name:REQUIRED"),
                argumentSet("31자", body(THIRTY + "가"), "name:TOO_LONG"),
                argumentSet("제어 문자", body("여행\\t장부"), "name:INVALID_FORMAT"),
                argumentSet("글자가 아닌 값", "{\"name\":5}", "name:INVALID_FORMAT"));
    }

    // ---------------------------------------------------------------- 이름 바꾸기

    @Test
    void 소유자가_이름을_바꾸면_200이고_목록과_내_정보에_보인다() throws Exception {
        fixtures.addMember(personal, user(), LedgerRole.MEMBER);

        Reply reply = rename(client, personal, body(" 우리집 "));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        assertLedger(reply.json(), personal, "우리집", "OWNER", 2);
        assertThat(client.get(LEDGERS).json().get("items").get(0)).isEqualTo(reply.json());
        assertThat(client.get("/api/v1/me").json().get("ledgers").get(0).get("name").asString()).isEqualTo("우리집");
        assertThat(rename(client, personal, body("우리집")).json()).as("같은 이름도 200").isEqualTo(reply.json());
    }

    @Test
    void 소유자가_아닌_구성원은_본문이_맞든_틀리든_403이고_이름이_그대로다() throws Exception {
        UUID shared = fixtures.personalLedgerId(user());
        for (LedgerRole role : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            User joined = user();
            fixtures.addMember(shared, joined, role);
            ServerClient other = ServerClient.signedIn(port, joined.getId(), NOW);

            rename(other, shared, body("바꾼 이름")).assertProblem(403, "Forbidden", "FORBIDDEN");
            rename(other, shared, "{").assertProblem(403, "Forbidden", "FORBIDDEN");
            rename(other, shared, "{}").assertProblem(403, "Forbidden", "FORBIDDEN");
        }
        assertThat(name(shared)).isEqualTo(Ledger.PERSONAL_LEDGER_NAME);
    }

    @Test
    void 구성원이_아니거나_없는_장부면_본문이_틀려도_404다() throws Exception {
        UUID elsewhere = fixtures.personalLedgerId(user());

        for (String body : List.of(body("바꾼 이름"), "{")) {
            rename(client, elsewhere, body).assertProblem(404, "Not Found", "NOT_FOUND");
            rename(client, UUID.randomUUID(), body).assertProblem(404, "Not Found", "NOT_FOUND");
        }
        client.send("PUT", LEDGERS + "/not-a-uuid", body("바꾼 이름"), "Content-Type", "application/json")
                .assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(name(elsewhere)).isEqualTo(Ledger.PERSONAL_LEDGER_NAME);
    }

    @Test
    void 소유자도_틀린_이름은_400이고_이름이_그대로다() throws Exception {
        rename(client, personal, body(" ")).assertFieldErrors("name:REQUIRED");
        rename(client, personal, body(THIRTY + "가")).assertFieldErrors("name:TOO_LONG");

        assertThat(name(personal)).isEqualTo(Ledger.PERSONAL_LEDGER_NAME);
    }

    // ---------------------------------------------------------------- 도우미

    private static void assertLedger(JsonNode ledger, UUID id, String name, String role, int memberCount) {
        assertThat(ledger.propertyNames()).containsExactlyInAnyOrderElementsOf(FIELDS);
        assertThat(ledger.get("id").asString()).isEqualTo(id.toString());
        assertThat(ledger.get("name").asString()).isEqualTo(name);
        assertThat(ledger.get("role").asString()).isEqualTo(role);
        assertThat(ledger.get("memberCount").isIntegralNumber()).isTrue();
        assertThat(ledger.get("memberCount").asInt()).isEqualTo(memberCount);
        assertThat(ledger.get("deletedAt").isNull()).as("살아 있는 장부").isTrue();
        assertThat(ledger.get("purgeAt").isNull()).as("살아 있는 장부").isTrue();
    }

    private Reply rename(ServerClient as, UUID ledgerId, String body) throws Exception {
        return as.send("PUT", LEDGERS + "/" + ledgerId, body, "Content-Type", "application/json");
    }

    private List<UUID> ownedLedgers() {
        return jdbc.queryForList("select ledger_id from ledger_member where user_id = ? and role = 'OWNER'",
                UUID.class, me.getId());
    }

    /** 내가 소유자인 장부를 카테고리 없이 하나 더 넣는다. */
    private void ownLedger() {
        UUID ledgerId = UUID.randomUUID();
        jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, ?, 'Asia/Seoul', now())",
                ledgerId, "소유");
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, 'OWNER', now())",
                UUID.randomUUID(), ledgerId, me.getId());
    }

    /** 내가 구성원인 장부의 장부·구성원·카테고리 행 수. 다른 테스트가 동시에 넣는 행은 세지 않는다. */
    private long rows() {
        return jdbc.queryForObject("""
                select (select count(*) from ledger_member where user_id = ?)
                     + (select count(*) from ledger_member o where o.ledger_id in
                            (select ledger_id from ledger_member where user_id = ?))
                     + (select count(*) from category where ledger_id in
                            (select ledger_id from ledger_member where user_id = ?))
                """, Long.class, me.getId(), me.getId(), me.getId());
    }

    private String name(UUID ledgerId) {
        return jdbc.queryForObject("select name from ledger where id = ?", String.class, ledgerId);
    }

    /** 글자는 JSON 안에 그대로 넣는다. {@code \\u3000} 같은 이스케이프를 쓸 수 있다. */
    private static String body(String name) {
        return "{\"name\":\"" + name + "\"}";
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
