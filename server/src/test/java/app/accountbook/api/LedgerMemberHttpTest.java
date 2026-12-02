package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.sql.Timestamp;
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
 * 구성원 목록과 권한 바꾸기(계약 3절 {@code GET /members}, {@code PUT /members/{userId}/role}, #613). 응답의
 * {@code Member}는 {@code {id, displayName, role, email, joinedAt}}이고 {@code email}은 요청한 사람이 소유자일 때만 있다.
 * 요청은 롤백되지 않으므로 테스트마다 새 사용자와 장부를 만든다.
 */
@LedgerApiTest
class LedgerMemberHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");
    private static final List<String> FIELDS = List.of("id", "displayName", "role", "email", "joinedAt");

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private User owner;
    private UUID ledgerId;
    private ServerClient asOwner;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        owner = user();
        ledgerId = fixtures.personalLedgerId(owner);
        asOwner = signedIn(owner);
    }

    // ---------------------------------------------------------------- 목록

    @Test
    void 소유자는_구성원_전체를_이메일과_함께_받고_소유자가_맨_앞이며_나머지는_들어온_순이다() throws Exception {
        User later = joined(LedgerRole.VIEWER);
        User earlier = joined(LedgerRole.MEMBER);
        joinedAt(owner, "2026-11-20T00:00:00Z");
        joinedAt(earlier, "2026-11-03T01:02:03.456789Z");
        joinedAt(later, "2026-11-05T00:00:00Z");

        Reply reply = asOwner.get(members());

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        assertThat(reply.json().propertyNames()).containsExactly("items");
        List<JsonNode> items = reply.json().get("items").valueStream().toList();
        assertThat(items).hasSize(3);
        assertMember(items.get(0), owner, "OWNER", owner.getEmail(), "2026-11-20T00:00:00.000Z");
        assertMember(items.get(1), earlier, "MEMBER", earlier.getEmail(), "2026-11-03T01:02:03.456Z");
        assertMember(items.get(2), later, "VIEWER", later.getEmail(), "2026-11-05T00:00:00.000Z");
    }

    @Test
    void 소유자가_아닌_구성원은_같은_목록을_이메일_없이_받는다() throws Exception {
        User member = joined(LedgerRole.MEMBER);
        User viewer = joined(LedgerRole.VIEWER);
        JsonNode full = asOwner.get(members()).json();

        for (User asker : List.of(member, viewer)) {
            Reply reply = signedIn(asker).get(members());

            assertThat(reply.status()).as(reply.body()).isEqualTo(200);
            List<JsonNode> items = reply.json().get("items").valueStream().toList();
            assertThat(items).hasSize(3);
            for (int i = 0; i < items.size(); i++) {
                assertThat(items.get(i).propertyNames()).containsExactlyInAnyOrderElementsOf(FIELDS);
                assertThat(items.get(i).get("email").isNull()).as("이메일은 소유자에게만").isTrue();
                for (String field : List.of("id", "displayName", "role", "joinedAt")) {
                    assertThat(items.get(i).get(field)).isEqualTo(full.get("items").get(i).get(field));
                }
            }
            assertThat(reply.body()).doesNotContain(owner.getEmail(), member.getEmail(), viewer.getEmail());
        }
    }

    @Test
    void 구성원이_아니거나_없는_장부면_404이고_로그인하지_않으면_401이다() throws Exception {
        ServerClient outsider = signedIn(user());

        outsider.get(members()).assertProblem(404, "Not Found", "NOT_FOUND");
        asOwner.get(members(UUID.randomUUID())).assertProblem(404, "Not Found", "NOT_FOUND");
        ServerClient.anonymous(port).get(members()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
    }

    // ---------------------------------------------------------------- 권한 바꾸기

    @Test
    void 소유자가_편집_가능과_보기_전용_사이로_바꾸면_200_Member이고_다음_요청부터_적용된다() throws Exception {
        User member = joined(LedgerRole.MEMBER);
        joinedAt(member, "2026-11-10T09:00:00Z");
        ServerClient asMember = signedIn(member);

        Reply toViewer = changeRole(asOwner, member.getId(), "VIEWER");

        assertThat(toViewer.status()).as(toViewer.body()).isEqualTo(200);
        assertThat(toViewer.header("Content-Type")).isEqualTo("application/json");
        assertMember(toViewer.json(), member, "VIEWER", member.getEmail(), "2026-11-10T09:00:00.000Z");
        assertThat(role(member)).isEqualTo("VIEWER");
        asMember.postJson(accounts(), account()).assertProblem(403, "Forbidden", "FORBIDDEN");
        assertThat(asOwner.get(members()).json().get("items").get(1)).isEqualTo(toViewer.json());

        Reply again = changeRole(asOwner, member.getId(), "VIEWER");
        assertThat(again.status()).as("같은 권한이어도 200").isEqualTo(200);
        assertThat(again.json()).isEqualTo(toViewer.json());

        Reply toMember = changeRole(asOwner, member.getId(), "MEMBER");
        assertThat(toMember.status()).as(toMember.body()).isEqualTo(200);
        assertMember(toMember.json(), member, "MEMBER", member.getEmail(), "2026-11-10T09:00:00.000Z");
        assertThat(asMember.postJson(accounts(), account()).status()).as("편집 가능이 되어 쓸 수 있다").isEqualTo(201);
    }

    @Test
    void 대상이_소유자_자신이면_409_INVALID_STATE이고_그대로다() throws Exception {
        for (String role : List.of("MEMBER", "VIEWER")) {
            changeRole(asOwner, owner.getId(), role).assertProblem(409, "Conflict", "INVALID_STATE");
        }
        assertThat(role(owner)).isEqualTo("OWNER");
    }

    @Test
    void 소유자가_아닌_구성원은_본문이_맞든_틀리든_403이고_그대로다() throws Exception {
        User target = joined(LedgerRole.MEMBER);
        for (LedgerRole asker : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            ServerClient client = signedIn(joined(asker));
            for (String body : List.of(body("VIEWER"), "{", "{}")) {
                put(client, target.getId(), body).assertProblem(403, "Forbidden", "FORBIDDEN");
            }
            changeRole(client, owner.getId(), "MEMBER").assertProblem(403, "Forbidden", "FORBIDDEN");
        }
        assertThat(role(target)).isEqualTo("MEMBER");
        assertThat(role(owner)).isEqualTo("OWNER");
    }

    /**
     * 사용자 둘(서로 다른 장부의 구성원): 다른 장부에만 있는 사용자의 id는 경로의 장부 안에서 찾지 못해 없는 사용자와 같은
     * 404다(계약 3절, ADR 009 결정 2). 남의 장부 경로는 구성원이 아니라 404다.
     */
    @Test
    void 다른_장부의_사용자는_없는_사용자와_같은_404이고_그_장부의_권한은_그대로다() throws Exception {
        User otherOwner = user();
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        User otherMember = user();
        fixtures.addMember(otherLedger, otherMember, LedgerRole.MEMBER);

        Reply foreign = changeRole(asOwner, otherMember.getId(), "VIEWER");
        Reply missing = changeRole(asOwner, UUID.randomUUID(), "VIEWER");

        foreign.assertProblem(404, "Not Found", "NOT_FOUND");
        missing.assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(foreign.json().get("detail")).isEqualTo(missing.json().get("detail"));
        changeRole(asOwner, otherOwner.getId(), "VIEWER").assertProblem(404, "Not Found", "NOT_FOUND");
        // 읽을 수 없는 값도 대상을 찾은 뒤에 본다(계좌 숨기기와 같다).
        put(asOwner, otherMember.getId(), "{\"role\":1}").assertProblem(404, "Not Found", "NOT_FOUND");
        put(asOwner, otherMember.getId(), "{}").assertProblem(404, "Not Found", "NOT_FOUND");
        asOwner.send("PUT", members() + "/not-a-uuid/role", body("VIEWER"), "Content-Type", "application/json")
                .assertProblem(404, "Not Found", "NOT_FOUND");
        // 남의 장부 경로로 그 장부의 구성원을 바꾸려 해도 구성원이 아니어서 404다.
        asOwner.send("PUT", members(otherLedger) + "/" + otherMember.getId() + "/role", body("VIEWER"),
                "Content-Type", "application/json").assertProblem(404, "Not Found", "NOT_FOUND");

        assertThat(role(otherLedger, otherMember)).isEqualTo("MEMBER");
        assertThat(role(otherLedger, otherOwner)).isEqualTo("OWNER");
        assertThat(signedIn(otherOwner).get(members(otherLedger)).body()).doesNotContain(owner.getId().toString());
    }

    /**
     * 지난 구성원(#612, ADR 009 결정 3)은 지금 구성원이 아니라 목록에 없고, 권한 바꾸기의 대상으로는 없는 사용자와 같은 404다.
     * 지난 기록은 그대로다. 지난 구성원이 이 경로를 부르면 403 {@code NO_LONGER_MEMBER}인 것은 LedgerPastMemberTest가 모든
     * 장부 경로로 본다.
     */
    @Test
    void 지난_구성원은_목록에_없고_권한을_바꾸려_하면_없는_사용자와_같은_404다() throws Exception {
        User left = joined(LedgerRole.MEMBER);
        User removed = joined(LedgerRole.VIEWER);
        fixtures.endMembership(ledgerId, left, "LEFT");
        fixtures.endMembership(ledgerId, removed, "REMOVED");

        Reply list = asOwner.get(members());
        assertThat(list.status()).as(list.body()).isEqualTo(200);
        assertThat(list.json().get("items").valueStream().map(item -> item.get("id").asString()))
                .containsExactly(owner.getId().toString());
        Reply missing = changeRole(asOwner, UUID.randomUUID(), "MEMBER");
        for (User past : List.of(left, removed)) {
            Reply reply = changeRole(asOwner, past.getId(), "MEMBER");
            reply.assertProblem(404, "Not Found", "NOT_FOUND");
            assertThat(reply.json().get("detail")).isEqualTo(missing.json().get("detail"));
        }
        assertThat(jdbc.queryForList("select user_id from ledger_member where ledger_id = ?", UUID.class, ledgerId))
                .containsExactly(owner.getId());
        assertThat(jdbc.queryForList("select user_id from ledger_past_member where ledger_id = ?", UUID.class,
                ledgerId)).containsExactlyInAnyOrder(left.getId(), removed.getId());
    }

    @ParameterizedTest
    @MethodSource
    void 권한이_MEMBER나_VIEWER가_아니면_400이고_그대로다(String body, String expected) throws Exception {
        User member = joined(LedgerRole.MEMBER);

        put(asOwner, member.getId(), body).assertFieldErrors(expected);

        assertThat(role(member)).isEqualTo("MEMBER");
    }

    static Stream<Arguments> 권한이_MEMBER나_VIEWER가_아니면_400이고_그대로다() {
        return Stream.of(
                argumentSet("빠짐", "{}", "role:REQUIRED"),
                argumentSet("null", "{\"role\":null}", "role:REQUIRED"),
                argumentSet("소유자", body("OWNER"), "role:NOT_ALLOWED"),
                argumentSet("모르는 값", body("ADMIN"), "role:INVALID_FORMAT"),
                argumentSet("소문자", body("viewer"), "role:INVALID_FORMAT"),
                argumentSet("빈 글자", body(""), "role:INVALID_FORMAT"),
                argumentSet("글자가 아닌 값", "{\"role\":1}", "role:INVALID_FORMAT"));
    }

    @Test
    void 읽을_수_없는_본문은_400이다() throws Exception {
        User member = joined(LedgerRole.MEMBER);

        put(asOwner, member.getId(), "{").assertProblem(400, "Bad Request", "MALFORMED_REQUEST");

        assertThat(role(member)).isEqualTo("MEMBER");
    }

    // ---------------------------------------------------------------- 도우미

    private static void assertMember(JsonNode member, User user, String role, String email, String joinedAt) {
        assertThat(member.propertyNames()).containsExactlyInAnyOrderElementsOf(FIELDS);
        assertThat(member.get("id").asString()).isEqualTo(user.getId().toString());
        assertThat(member.get("displayName").asString()).isEqualTo(user.getDisplayName());
        assertThat(member.get("role").asString()).isEqualTo(role);
        assertThat(member.get("email").asString()).isEqualTo(email);
        assertThat(member.get("joinedAt").asString()).isEqualTo(joinedAt);
    }

    private Reply changeRole(ServerClient as, UUID userId, String role) throws Exception {
        return put(as, userId, body(role));
    }

    /** 본문을 그대로 보낸다. */
    private Reply put(ServerClient as, UUID userId, String body) throws Exception {
        return as.send("PUT", members() + "/" + userId + "/role", body, "Content-Type", "application/json");
    }

    private String members() {
        return members(ledgerId);
    }

    private static String members(UUID ledgerId) {
        return "/api/v1/ledgers/" + ledgerId + "/members";
    }

    private String accounts() {
        return "/api/v1/ledgers/" + ledgerId + "/accounts";
    }

    private static String account() {
        return "{\"name\":\"현금" + UUID.randomUUID().toString().substring(0, 4)
                + "\",\"type\":\"CASH\",\"openingBalance\":0,\"openingDate\":\"2026-11-01\"}";
    }

    private static String body(String role) {
        return "{\"role\":\"" + role + "\"}";
    }

    private String role(User user) {
        return role(ledgerId, user);
    }

    private String role(UUID ledger, User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?", String.class,
                ledger, user.getId());
    }

    private void joinedAt(User user, String at) {
        jdbc.update("update ledger_member set created_at = ? where ledger_id = ? and user_id = ?",
                Timestamp.from(Instant.parse(at)), ledgerId, user.getId());
    }

    private User joined(LedgerRole role) {
        User user = user();
        fixtures.addMember(ledgerId, user, role);
        return user;
    }

    private ServerClient signedIn(User user) {
        return ServerClient.signedIn(port, user.getId(), NOW);
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
