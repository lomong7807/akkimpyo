package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/**
 * 초대 만들기·목록·취소(계약 3절 {@code POST /invites}, {@code GET /invites}, {@code POST /invites/{inviteId}/cancel}, #616,
 * ADR 009 결정 7). 응답의 {@code Invite}는 {@code {id, role, token, code, expiresAt, createdAt, joinedCount}}다. 만료는 만든
 * 시각 + N×24시간이고 그 시각부터 쓸 수 없다. 요청은 롤백되지 않으므로 테스트마다 새 사용자와 장부를 만든다.
 */
@LedgerApiTest
class LedgerInviteHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");
    private static final List<String> FIELDS =
            List.of("id", "role", "token", "code", "expiresAt", "createdAt", "joinedCount");
    /** 응답 객체와 요청 처리를 가장 자세히 남기는 로거. 운영 기본 수준보다 자세히 켜도 토큰과 코드가 없어야 한다. */
    private static final List<Logger> DETAILED_LOGGERS = Stream.of("org.springframework.web", "app.accountbook")
            .map(name -> (Logger) LoggerFactory.getLogger(name))
            .toList();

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
        asOwner = signedIn(owner, NOW);
    }

    @AfterEach
    void restoreLogLevels() {
        DETAILED_LOGGERS.forEach(logger -> logger.setLevel(null));
    }

    // ---------------------------------------------------------------- 만들기

    @Test
    void 소유자가_만들면_201_Invite이고_만료는_만든_시각에_N일을_더한_때다() throws Exception {
        Instant at = Instant.parse("2026-12-02T03:00:00.123456789Z");
        Instant stored = Instant.parse("2026-12-02T03:00:00.123456Z");
        clock.stopAt(at);
        Map<Integer, String> expected = Map.of(
                1, "2026-12-03T03:00:00.123Z", 7, "2026-12-09T03:00:00.123Z", 30, "2027-01-01T03:00:00.123Z");

        List<String> tokens = new ArrayList<>();
        List<String> codes = new ArrayList<>();
        for (int days : List.of(1, 7, 30)) {
            for (String role : List.of("MEMBER", "VIEWER")) {
                Reply reply = create(asOwner, role, days);

                assertThat(reply.status()).as(reply.body()).isEqualTo(201);
                assertThat(reply.header("Content-Type")).isEqualTo("application/json");
                assertThat(reply.header("Cache-Control")).contains("no-store");
                JsonNode invite = reply.json();
                assertThat(invite.propertyNames()).containsExactlyInAnyOrderElementsOf(FIELDS);
                assertThat(invite.get("role").asString()).isEqualTo(role);
                assertThat(invite.get("token").asString()).matches("[A-Za-z0-9_-]{43}");
                assertThat(invite.get("code").asString()).matches("[A-Z0-9]{8}");
                assertThat(invite.get("createdAt").asString()).isEqualTo("2026-12-02T03:00:00.123Z");
                assertThat(invite.get("expiresAt").asString()).isEqualTo(expected.get(days));
                assertThat(invite.get("joinedCount").isInt()).isTrue();
                assertThat(invite.get("joinedCount").asInt()).isZero();

                Map<String, Object> row = jdbc.queryForMap("select * from ledger_invite where id = ?",
                        UUID.fromString(invite.get("id").asString()));
                assertThat(row.get("ledger_id")).isEqualTo(ledgerId);
                assertThat(row.get("created_by")).isEqualTo(owner.getId());
                assertThat(row.get("role")).isEqualTo(role);
                assertThat(row.get("token")).isEqualTo(invite.get("token").asString());
                assertThat(row.get("code")).isEqualTo(invite.get("code").asString());
                assertThat(((Timestamp) row.get("created_at")).toInstant()).as("만든 시각은 마이크로초까지 그대로")
                        .isEqualTo(stored);
                assertThat(((Timestamp) row.get("expires_at")).toInstant())
                        .isEqualTo(stored.plus(Duration.ofHours(24L * days)));
                assertThat(row.get("ended_at")).isNull();
                assertThat(row.get("end_reason")).isNull();
                assertThat(row.get("suspended_at")).isNull();
                tokens.add(invite.get("token").asString());
                codes.add(invite.get("code").asString());
            }
        }
        assertThat(tokens).doesNotHaveDuplicates();
        assertThat(codes).doesNotHaveDuplicates();
    }

    @ParameterizedTest
    @MethodSource
    void 권한이나_만료가_정한_값이_아니면_400이고_만들지_않는다(String body, String[] expected) throws Exception {
        post(asOwner, body).assertFieldErrors(expected);

        assertThat(inviteCount(ledgerId)).isZero();
    }

    static Stream<Arguments> 권한이나_만료가_정한_값이_아니면_400이고_만들지_않는다() {
        return Stream.of(
                argumentSet("둘 다 빠짐", "{}", new String[] {"role:REQUIRED", "expiresInDays:REQUIRED"}),
                argumentSet("null", "{\"role\":null,\"expiresInDays\":null}",
                        new String[] {"role:REQUIRED", "expiresInDays:REQUIRED"}),
                argumentSet("소유자 권한", body("OWNER", "7"), new String[] {"role:NOT_ALLOWED"}),
                argumentSet("모르는 권한", body("\"ADMIN\"", "7"), new String[] {"role:INVALID_FORMAT"}),
                argumentSet("소문자 권한", body("\"member\"", "7"), new String[] {"role:INVALID_FORMAT"}),
                argumentSet("글자가 아닌 권한", "{\"role\":1,\"expiresInDays\":7}", new String[] {"role:INVALID_FORMAT"}),
                argumentSet("정하지 않은 날 수", body("MEMBER", "14"), new String[] {"expiresInDays:NOT_ALLOWED"}),
                argumentSet("0일", body("MEMBER", "0"), new String[] {"expiresInDays:NOT_ALLOWED"}),
                argumentSet("음수", body("MEMBER", "-7"), new String[] {"expiresInDays:NOT_ALLOWED"}),
                argumentSet("int 밖", body("MEMBER", "4294967303"), new String[] {"expiresInDays:NOT_ALLOWED"}),
                argumentSet("소수", body("MEMBER", "7.0"), new String[] {"expiresInDays:INVALID_FORMAT"}),
                argumentSet("글자", body("MEMBER", "\"7\""), new String[] {"expiresInDays:INVALID_FORMAT"}),
                argumentSet("둘 다 틀림", body("\"ADMIN\"", "\"7\""),
                        new String[] {"role:INVALID_FORMAT", "expiresInDays:INVALID_FORMAT"}));
    }

    @Test
    void 읽을_수_없는_본문은_400이다() throws Exception {
        post(asOwner, "{").assertProblem(400, "Bad Request", "MALFORMED_REQUEST");

        assertThat(inviteCount(ledgerId)).isZero();
    }

    @Test
    void 구성원이_20명이면_409_MEMBER_LIMIT_REACHED이고_19명이면_만든다() throws Exception {
        for (int i = 0; i < 18; i++) {
            joined(LedgerRole.VIEWER);
        }
        assertThat(memberCount()).isEqualTo(19);
        assertThat(create(asOwner, "MEMBER", 7).status()).isEqualTo(201);

        joined(LedgerRole.MEMBER);
        assertThat(memberCount()).isEqualTo(20);
        Reply full = create(asOwner, "VIEWER", 1).assertProblem(409, "Conflict", "MEMBER_LIMIT_REACHED");

        assertThat(inviteCount(ledgerId)).isEqualTo(1);
        post(asOwner, body("OWNER", "7")).assertFieldErrors("role:NOT_ALLOWED");
        assertThat(asOwner.get(invites()).json().get("items")).as("가득 차도 목록은 그대로").hasSize(1);
        assertThat(full.body()).doesNotContain(ledgerId.toString());
    }

    // ---------------------------------------------------------------- 목록

    @Test
    void 목록은_쓸_수_있는_초대만_만료가_가까운_순이고_no_store다() throws Exception {
        String thirty = id(create(asOwner, "MEMBER", 30));
        clock.stopAt(NOW.plusSeconds(60));
        String sevenLater = id(create(asOwner, "VIEWER", 7));
        clock.stopAt(NOW);
        String seven = id(create(asOwner, "MEMBER", 7));
        String one = id(create(asOwner, "VIEWER", 1));
        String canceled = id(create(asOwner, "MEMBER", 1));
        cancel(asOwner, canceled);
        String ended = id(create(asOwner, "MEMBER", 1));
        jdbc.update("update ledger_invite set ended_at = ?, end_reason = 'OWNERSHIP_TRANSFERRED' where id = ?",
                Timestamp.from(NOW), UUID.fromString(ended));
        String suspended = id(create(asOwner, "MEMBER", 1));
        jdbc.update("update ledger_invite set suspended_at = ? where id = ?", Timestamp.from(NOW),
                UUID.fromString(suspended));
        String expired = expiredInvite();

        Reply reply = asOwner.get(invites());

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        assertThat(reply.header("Cache-Control")).isEqualTo("no-store");
        assertThat(reply.json().propertyNames()).containsExactly("items");
        List<JsonNode> items = reply.json().get("items").valueStream().toList();
        assertThat(items).extracting(item -> item.get("id").asString()).containsExactly(one, seven, sevenLater, thirty);
        items.forEach(item -> assertThat(item.propertyNames()).containsExactlyInAnyOrderElementsOf(FIELDS));
        assertThat(reply.body()).doesNotContain(canceled, ended, suspended, expired);
    }

    @Test
    void 만료_시각이_되면_목록에서_빠지고_취소는_409다() throws Exception {
        clock.stopAt(NOW.minus(Duration.ofDays(1)));
        String invite = id(create(signedIn(owner, NOW.minus(Duration.ofDays(1))), "MEMBER", 1));

        clock.stopAt(NOW.minusNanos(1_000));
        ServerClient justBefore = signedIn(owner, NOW.minusNanos(1_000));
        assertThat(justBefore.get(invites()).json().get("items")).as("1µs 전에는 쓸 수 있다").hasSize(1);

        clock.stopAt(NOW);
        assertThat(asOwner.get(invites()).json().get("items")).as("만료 시각부터 쓸 수 없다").isEmpty();
        cancel(asOwner, invite).assertProblem(409, "Conflict", "INVALID_STATE");
        assertThat(endReason(invite)).isNull();
    }

    // ---------------------------------------------------------------- 취소

    @Test
    void 소유자가_취소하면_204이고_목록에서_빠지며_다시_취소하면_409다() throws Exception {
        String invite = id(create(asOwner, "MEMBER", 7));
        String other = id(create(asOwner, "VIEWER", 7));
        clock.stopAt(NOW.plusSeconds(5));

        Reply reply = cancel(asOwner, invite);

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(reply.body()).isEmpty();
        assertThat(endReason(invite)).isEqualTo("CANCELED");
        assertThat(jdbc.queryForObject("select ended_at from ledger_invite where id = ?", Timestamp.class,
                UUID.fromString(invite)).toInstant()).isEqualTo(NOW.plusSeconds(5));
        assertThat(asOwner.get(invites()).json().get("items")).extracting(item -> item.get("id").asString())
                .containsExactly(other);

        cancel(asOwner, invite).assertProblem(409, "Conflict", "INVALID_STATE");
    }

    @Test
    void 끝났거나_멈춘_초대를_취소하면_409이고_그대로다() throws Exception {
        String ended = id(create(asOwner, "MEMBER", 7));
        jdbc.update("update ledger_invite set ended_at = ?, end_reason = 'LEDGER_DELETED' where id = ?",
                Timestamp.from(NOW), UUID.fromString(ended));
        String suspended = id(create(asOwner, "MEMBER", 7));
        jdbc.update("update ledger_invite set suspended_at = ? where id = ?", Timestamp.from(NOW),
                UUID.fromString(suspended));

        cancel(asOwner, ended).assertProblem(409, "Conflict", "INVALID_STATE");
        cancel(asOwner, suspended).assertProblem(409, "Conflict", "INVALID_STATE");

        assertThat(endReason(ended)).isEqualTo("LEDGER_DELETED");
        assertThat(endReason(suspended)).isNull();
    }

    @Test
    void 없는_초대를_취소하면_404다() throws Exception {
        cancel(asOwner, UUID.randomUUID().toString()).assertProblem(404, "Not Found", "NOT_FOUND");
    }

    // ---------------------------------------------------------------- 소유권 넘기기

    /** 넘기기가 같은 트랜잭션에서 끝나지 않은 초대를 모두 끝낸다(#686, ADR 009 결정 7). 이미 취소한 초대의 이유는 그대로다. */
    @Test
    void 소유권을_넘기면_넘기기_전_초대가_모두_끝나_새_소유자의_목록이_비고_취소는_409다() throws Exception {
        String member = id(create(asOwner, "MEMBER", 30));
        String viewer = id(create(asOwner, "VIEWER", 1));
        String expired = expiredInvite();
        String canceled = id(create(asOwner, "MEMBER", 7));
        assertThat(cancel(asOwner, canceled).status()).isEqualTo(204);
        User heir = joined(LedgerRole.MEMBER);
        ServerClient asHeir = signedIn(heir, NOW);
        Instant transferredAt = NOW.plusSeconds(5);
        clock.stopAt(transferredAt);

        Reply transferred = asOwner.postJson("/api/v1/ledgers/" + ledgerId + "/transfer-ownership",
                "{\"userId\":\"" + heir.getId() + "\"}");

        assertThat(transferred.status()).as(transferred.body()).isEqualTo(204);
        Reply listed = asHeir.get(invites());
        assertThat(listed.status()).as(listed.body()).isEqualTo(200);
        assertThat(listed.json().get("items")).isEmpty();
        for (String invite : List.of(member, viewer, expired)) {
            assertThat(endReason(invite)).as(invite).isEqualTo("OWNERSHIP_TRANSFERRED");
            assertThat(jdbc.queryForObject("select ended_at from ledger_invite where id = ?", Timestamp.class,
                    UUID.fromString(invite)).toInstant()).isEqualTo(transferredAt);
            cancel(asHeir, invite).assertProblem(409, "Conflict", "INVALID_STATE");
        }
        assertThat(endReason(canceled)).isEqualTo("CANCELED");
        String fresh = id(create(asHeir, "MEMBER", 7));
        assertThat(asHeir.get(invites()).json().get("items")).extracting(item -> item.get("id").asString())
                .as("넘긴 뒤 새 소유자가 만든 초대는 쓸 수 있다").containsExactly(fresh);
    }

    // ---------------------------------------------------------------- 권한과 다른 장부

    @Test
    void 소유자가_아닌_구성원은_본문이_틀려도_셋_다_403이다() throws Exception {
        String invite = id(create(asOwner, "MEMBER", 7));
        for (LedgerRole asker : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            ServerClient client = signedIn(joined(asker), NOW);

            client.get(invites()).assertProblem(403, "Forbidden", "FORBIDDEN");
            create(client, "VIEWER", 7).assertProblem(403, "Forbidden", "FORBIDDEN");
            post(client, "{}").assertProblem(403, "Forbidden", "FORBIDDEN");
            cancel(client, invite).assertProblem(403, "Forbidden", "FORBIDDEN");
        }
        assertThat(inviteCount(ledgerId)).isEqualTo(1);
        assertThat(endReason(invite)).isNull();
    }

    @Test
    void 지난_구성원은_403_NO_LONGER_MEMBER이고_로그인하지_않으면_401이다() throws Exception {
        User removed = joined(LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, removed, "REMOVED");
        ServerClient asRemoved = signedIn(removed, NOW);

        asRemoved.get(invites()).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        create(asRemoved, "MEMBER", 7).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        ServerClient.anonymous(port).get(invites()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThat(inviteCount(ledgerId)).isZero();
    }

    @Test
    void 다른_장부의_초대는_내_장부의_경로로_취소할_수_없고_404다() throws Exception {
        User otherOwner = user();
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        ServerClient asOther = signedIn(otherOwner, NOW);
        Reply othersReply = create(asOther, otherLedger, "MEMBER", 7);
        String othersInvite = id(othersReply);
        String mine = id(create(asOwner, "VIEWER", 7));

        Reply crossed = cancel(asOwner, othersInvite).assertProblem(404, "Not Found", "NOT_FOUND");
        Reply reversed = cancel(asOther, otherLedger, mine).assertProblem(404, "Not Found", "NOT_FOUND");

        assertThat(endReason(othersInvite)).isNull();
        assertThat(endReason(mine)).isNull();
        for (Reply reply : List.of(crossed, reversed)) {
            assertThat(reply.body()).doesNotContain(othersInvite, mine, othersReply.json().get("token").asString(),
                    othersReply.json().get("code").asString(), otherLedger.toString());
        }
        asOwner.get(invites(otherLedger)).assertProblem(404, "Not Found", "NOT_FOUND");
        create(asOwner, otherLedger, "MEMBER", 7).assertProblem(404, "Not Found", "NOT_FOUND");
        cancel(asOwner, otherLedger, othersInvite).assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(inviteCount(otherLedger)).isEqualTo(1);
        assertThat(asOwner.get(invites()).json().get("items")).extracting(item -> item.get("id").asString())
                .containsExactly(mine);
        assertThat(asOther.get(invites(otherLedger)).json().get("items")).extracting(item -> item.get("id").asString())
                .containsExactly(othersInvite);
    }

    // ---------------------------------------------------------------- 토큰과 코드가 새지 않음

    @Test
    void 토큰과_코드는_로그와_오류_응답에_나오지_않는다() throws Exception {
        DETAILED_LOGGERS.forEach(logger -> logger.setLevel(Level.TRACE));
        List<String> secrets = new ArrayList<>();
        List<Reply> errors = new ArrayList<>();
        String logs;
        try (CapturedLogs captured = CapturedLogs.start()) {
            Reply created = create(asOwner, "MEMBER", 7);
            secrets.add(created.json().get("token").asString());
            secrets.add(created.json().get("code").asString());
            String invite = id(created);
            String listed = asOwner.get(invites()).body();
            assertThat(listed).contains(secrets);
            cancel(asOwner, invite);
            errors.add(cancel(asOwner, invite).assertProblem(409, "Conflict", "INVALID_STATE"));
            errors.add(cancel(signedIn(user(), NOW), invite).assertProblem(404, "Not Found", "NOT_FOUND"));
            Reply kept = create(asOwner, "VIEWER", 1);
            secrets.add(kept.json().get("token").asString());
            secrets.add(kept.json().get("code").asString());
            for (int i = 0; i < 19; i++) {
                joined(LedgerRole.VIEWER);
            }
            errors.add(create(asOwner, "MEMBER", 1).assertProblem(409, "Conflict", "MEMBER_LIMIT_REACHED"));
            errors.add(post(asOwner, body("OWNER", "7")).assertFieldErrors("role:NOT_ALLOWED"));
            logs = captured.text();
        }

        assertThat(logs).as("요청 처리 로그는 남는다").contains("초대 만듦", "초대 취소");
        assertThat(logs).doesNotContain(secrets);
        errors.forEach(reply -> assertThat(reply.body()).doesNotContain(secrets));
    }

    // ---------------------------------------------------------------- 도우미

    private String expiredInvite() throws Exception {
        Instant earlier = NOW.minus(Duration.ofDays(2));
        clock.stopAt(earlier);
        String expired = id(create(signedIn(owner, earlier), "MEMBER", 1));
        clock.stopAt(NOW);
        return expired;
    }

    private static String id(Reply created) {
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        return created.json().get("id").asString();
    }

    private Reply create(ServerClient as, String role, int days) throws Exception {
        return create(as, ledgerId, role, days);
    }

    private static Reply create(ServerClient as, UUID ledger, String role, int days) throws Exception {
        return as.postJson(invites(ledger), body(role, String.valueOf(days)));
    }

    /** 본문을 그대로 보낸다. */
    private Reply post(ServerClient as, String body) throws Exception {
        return as.postJson(invites(), body);
    }

    private Reply cancel(ServerClient as, String inviteId) throws Exception {
        return cancel(as, ledgerId, inviteId);
    }

    private static Reply cancel(ServerClient as, UUID ledger, String inviteId) throws Exception {
        return as.send("POST", invites(ledger) + "/" + inviteId + "/cancel", null);
    }

    private String invites() {
        return invites(ledgerId);
    }

    private static String invites(UUID ledgerId) {
        return "/api/v1/ledgers/" + ledgerId + "/invites";
    }

    /** @param role 따옴표 없이 쓰면 글자로 감싸고, 따옴표로 시작하면 그대로 쓴다. @param days JSON 값 그대로 */
    private static String body(String role, String days) {
        String roleJson = role.startsWith("\"") ? role : "\"" + role + "\"";
        return "{\"role\":" + roleJson + ",\"expiresInDays\":" + days + "}";
    }

    private int inviteCount(UUID ledger) {
        return jdbc.queryForObject("select count(*) from ledger_invite where ledger_id = ?", Integer.class, ledger);
    }

    private int memberCount() {
        return jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ?", Integer.class, ledgerId);
    }

    private String endReason(String inviteId) {
        return jdbc.queryForObject("select end_reason from ledger_invite where id = ?", String.class,
                UUID.fromString(inviteId));
    }

    private User joined(LedgerRole role) {
        User user = user();
        fixtures.addMember(ledgerId, user, role);
        return user;
    }

    private ServerClient signedIn(User user, Instant at) {
        return ServerClient.signedIn(port, user.getId(), at);
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
