package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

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
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/**
 * 초대 보기·참여(계약 2절 {@code POST /invites/lookup}·{@code POST /invites/accept}, #617, ADR 009 결정 7). 보기는 200
 * {@code InvitePreview}이고 상태를 본문으로 알린다. 참여는 200 {@code {ledgerId, role, alreadyMember}}이거나 409다. 찾은 초대는
 * 어떤 상태든 추측 실패로 세지 않는다. 요청은 롤백되지 않으므로 테스트마다 새 사용자와 장부를 만들고, 추측 횟수가 다른
 * 테스트와 섞이지 않게 요청마다 정한 출처 IP(X-Forwarded-For, 루프백에서 온 요청이라 믿는다)를 붙인다.
 */
@LedgerApiTest
class InviteJoinHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");
    private static final Duration MICRO = Duration.ofNanos(1_000);
    private static final List<String> PREVIEW_FIELDS =
            List.of("status", "ledgerId", "ledgerName", "inviterDisplayName", "role");
    private static final List<Logger> DETAILED_LOGGERS = Stream.of("org.springframework.web", "app.accountbook")
            .map(name -> (Logger) LoggerFactory.getLogger(name))
            .toList();
    /** 테스트마다 다른 출처 IP(198.18.0.0/15, 벤치마크용 대역). */
    private static final AtomicInteger NEXT_IP = new AtomicInteger(1);

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private String ip;
    private User owner;
    private UUID ledgerId;
    private ServerClient asOwner;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        int n = NEXT_IP.getAndIncrement();
        ip = "198.18." + (n / 250) + "." + (n % 250 + 1);
        owner = user();
        ledgerId = fixtures.personalLedgerId(owner);
        asOwner = signedIn(owner);
    }

    @AfterEach
    void restoreLogLevels() {
        DETAILED_LOGGERS.forEach(logger -> logger.setLevel(null));
    }

    // ---------------------------------------------------------------- 보기

    @Test
    void 토큰으로는_로그인_없이_보고_USABLE이면_장부_이름과_초대한_사람_표시_이름과_역할만_준다() throws Exception {
        Invite invite = invite("VIEWER", 7);

        Reply reply = lookup(anonymous(), token(invite));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Content-Type")).isEqualTo("application/json");
        assertThat(reply.header("Cache-Control")).contains("no-store");
        JsonNode preview = reply.json();
        assertThat(preview.propertyNames()).containsExactlyInAnyOrderElementsOf(PREVIEW_FIELDS);
        assertThat(preview.get("status").asString()).isEqualTo("USABLE");
        assertThat(preview.get("ledgerId").isNull()).as("들어가기 전에는 장부 id를 주지 않는다").isTrue();
        assertThat(preview.get("ledgerName").asString()).isEqualTo(ledgerName());
        assertThat(preview.get("inviterDisplayName").asString()).isEqualTo(displayName(owner));
        assertThat(preview.get("role").asString()).isEqualTo("VIEWER");
        assertThat(reply.body()).doesNotContain(owner.getId().toString(), ledgerId.toString(), invite.token(),
                invite.code(), invite.id());
        assertThat(guessRows()).as("찾은 초대는 세지 않는다").isZero();
    }

    @Test
    void 코드로_보기는_로그인해야_하고_로그인_없이는_401이며_세지_않는다() throws Exception {
        Invite invite = invite("MEMBER", 7);

        Reply anonymous = lookup(anonymous(), code(invite));
        anonymous.assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThat(anonymous.header("WWW-Authenticate")).startsWith("Bearer");
        lookup(anonymous(), "{\"code\":\"ZZZZ2222\"}").assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThat(guessRows()).isZero();

        Reply signedIn = lookup(signedIn(user()), code(invite));
        assertThat(signedIn.status()).as(signedIn.body()).isEqualTo(200);
        assertThat(signedIn.header("Cache-Control")).contains("no-store");
        assertThat(signedIn.json().get("status").asString()).isEqualTo("USABLE");
        assertThat(signedIn.json().get("role").asString()).isEqualTo("MEMBER");
    }

    @Test
    void 로그인하지_않으면_참여는_401이다() throws Exception {
        Invite invite = invite("MEMBER", 7);

        accept(anonymous(), token(invite)).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");

        assertThat(memberCount()).isEqualTo(1);
    }

    @Test
    void 본문은_토큰과_코드_가운데_하나만_글자로_받고_틀리면_400이며_세지_않는다() throws Exception {
        ServerClient user = signedIn(user());
        for (String path : List.of("lookup", "accept")) {
            send(user, path, "{}").assertFieldErrors("token:REQUIRED", "code:REQUIRED");
            send(user, path, "{\"token\":null,\"code\":null}").assertFieldErrors("token:REQUIRED", "code:REQUIRED");
            send(user, path, "{\"token\":\"a\",\"code\":\"B\"}").assertFieldErrors("code:NOT_ALLOWED");
            send(user, path, "{\"token\":1}").assertFieldErrors("token:INVALID_FORMAT");
            send(user, path, "{\"code\":\"\"}").assertFieldErrors("code:INVALID_FORMAT");
            send(user, path, "{\"token\":[\"a\"],\"code\":true}")
                    .assertFieldErrors("token:INVALID_FORMAT", "code:INVALID_FORMAT");
        }
        assertThat(guessRows()).isZero();
    }

    // ---------------------------------------------------------------- 참여

    @Test
    void 참여하면_초대의_권한으로_들어가고_참여_수가_오르며_다시_참여하면_alreadyMember다() throws Exception {
        Invite invite = invite("MEMBER", 7);
        User joiner = user();
        ServerClient asJoiner = signedIn(joiner);

        Reply joined = accept(asJoiner, code(invite));

        assertThat(joined.status()).as(joined.body()).isEqualTo(200);
        assertThat(joined.header("Content-Type")).isEqualTo("application/json");
        assertThat(joined.json().propertyNames()).containsExactlyInAnyOrder("ledgerId", "role", "alreadyMember");
        assertThat(joined.json().get("ledgerId").asString()).isEqualTo(ledgerId.toString());
        assertThat(joined.json().get("role").asString()).isEqualTo("MEMBER");
        assertThat(joined.json().get("alreadyMember").asBoolean()).isFalse();
        assertThat(role(joiner)).isEqualTo("MEMBER");
        assertThat(joinedCount(invite)).isEqualTo(1);

        Reply again = accept(asJoiner, token(invite));
        assertThat(again.status()).as(again.body()).isEqualTo(200);
        assertThat(again.json().get("alreadyMember").asBoolean()).isTrue();
        assertThat(joinedCount(invite)).as("이미 구성원이면 세지 않는다").isEqualTo(1);
        assertThat(accept(signedIn(user()), token(invite)).status()).as("같은 초대를 여러 명이 쓴다").isEqualTo(200);
        assertThat(joinedCount(invite)).isEqualTo(2);
    }

    @Test
    void 이미_구성원이면_보기는_장부_id만_주고_참여는_역할을_바꾸지_않는다() throws Exception {
        Invite invite = invite("MEMBER", 7);
        User viewer = joined(LedgerRole.VIEWER);
        ServerClient asViewer = signedIn(viewer);

        Reply preview = lookup(asViewer, token(invite));
        assertPreview(preview, "ALREADY_MEMBER");
        assertThat(preview.json().get("ledgerId").asString()).isEqualTo(ledgerId.toString());
        assertThat(lookup(anonymous(), token(invite)).json().get("status").asString())
                .as("로그인 없는 보기는 누구인지 모른다").isEqualTo("USABLE");

        Reply accepted = accept(asViewer, code(invite));
        assertThat(accepted.status()).as(accepted.body()).isEqualTo(200);
        assertThat(accepted.json().get("role").asString()).as("보기 전용이 편집 초대로 올라가지 않는다").isEqualTo("VIEWER");
        assertThat(accepted.json().get("alreadyMember").asBoolean()).isTrue();
        assertThat(role(viewer)).isEqualTo("VIEWER");

        Reply own = accept(asOwner, token(invite));
        assertThat(own.json().get("role").asString()).isEqualTo("OWNER");
        assertThat(own.json().get("alreadyMember").asBoolean()).isTrue();
        assertThat(joinedCount(invite)).isZero();
    }

    // ---------------------------------------------------------------- 쓸 수 없는 초대

    @Test
    void 취소한_초대는_CANCELED이고_참여는_409_INVITE_CANCELED다() throws Exception {
        Invite invite = invite("MEMBER", 7);
        assertThat(asOwner.send("POST", "/api/v1/ledgers/" + ledgerId + "/invites/" + invite.id() + "/cancel", null)
                .status()).isEqualTo(204);
        ServerClient joiner = signedIn(user());

        assertPreview(lookup(anonymous(), token(invite)), "CANCELED");
        assertPreview(lookup(joiner, code(invite)), "CANCELED");
        accept(joiner, token(invite)).assertProblem(409, "Conflict", "INVITE_CANCELED");

        assertThat(memberCount()).isEqualTo(1);
        assertThat(guessRows()).isZero();
    }

    @Test
    void 만료_시각에_1마이크로초_모자라면_쓰고_그_순간부터_EXPIRED이며_참여는_409_INVITE_EXPIRED다() throws Exception {
        Invite invite = invite("VIEWER", 1);
        Instant expiresAt = NOW.plus(Duration.ofDays(1));
        User joiner = user();

        clock.stopAt(expiresAt.minus(MICRO));
        assertPreview(lookup(signedIn(joiner), token(invite)), "USABLE");

        clock.stopAt(expiresAt);
        assertPreview(lookup(anonymous(), token(invite)), "EXPIRED");
        assertPreview(lookup(signedIn(joiner), code(invite)), "EXPIRED");
        accept(signedIn(joiner), code(invite)).assertProblem(409, "Conflict", "INVITE_EXPIRED");
        assertThat(memberCount()).isEqualTo(1);

        clock.stopAt(expiresAt.minus(MICRO));
        assertThat(accept(signedIn(joiner), code(invite)).status()).isEqualTo(200);
        assertThat(guessRows()).isZero();
    }

    /** 소유권을 넘기면 앞 소유자가 만든 초대는 끝난다(#615, #686). 이유는 알리지 않고 UNUSABLE이다. */
    @Test
    void 소유권을_넘기기_전에_만든_초대는_UNUSABLE이고_참여는_409_INVITE_UNUSABLE이다() throws Exception {
        Invite invite = invite("MEMBER", 30);
        User heir = joined(LedgerRole.MEMBER);
        clock.stopAt(NOW.plusSeconds(5));
        assertThat(asOwner.postJson("/api/v1/ledgers/" + ledgerId + "/transfer-ownership",
                "{\"userId\":\"" + heir.getId() + "\"}").status()).isEqualTo(204);
        ServerClient joiner = signedIn(user());

        assertPreview(lookup(anonymous(), token(invite)), "UNUSABLE");
        assertPreview(lookup(joiner, code(invite)), "UNUSABLE");
        accept(joiner, token(invite)).assertProblem(409, "Conflict", "INVITE_UNUSABLE");

        assertThat(memberCount()).isEqualTo(2);
        assertThat(guessRows()).isZero();
    }

    /** 장부 경로 밖에서 장부를 고르는 문장은 삭제된 장부를 고르지 않는다(#614). 초대가 끝나지 않았어도 쓸 수 없다. */
    @Test
    void 삭제된_장부의_초대는_UNUSABLE이고_참여는_409_INVITE_UNUSABLE이다() throws Exception {
        Invite invite = invite("MEMBER", 7);
        User member = joined(LedgerRole.MEMBER);
        jdbc.update("update ledger set deleted_at = ? where id = ?", Timestamp.from(NOW), ledgerId);
        ServerClient joiner = signedIn(user());

        assertPreview(lookup(anonymous(), token(invite)), "UNUSABLE");
        assertPreview(lookup(joiner, code(invite)), "UNUSABLE");
        assertPreview(lookup(signedIn(member), token(invite)), "UNUSABLE");
        accept(joiner, token(invite)).assertProblem(409, "Conflict", "INVITE_UNUSABLE");
        accept(signedIn(member), code(invite)).assertProblem(409, "Conflict", "INVITE_UNUSABLE");

        assertThat(memberCount()).isEqualTo(2);
        assertThat(guessRows()).isZero();
    }

    @Test
    void 구성원이_20명이면_FULL이고_참여는_409_MEMBER_LIMIT_REACHED이며_19명이면_들어간다() throws Exception {
        Invite invite = invite("VIEWER", 7);
        for (int i = 0; i < 17; i++) {
            joined(LedgerRole.VIEWER);
        }
        User nineteenth = joined(LedgerRole.VIEWER);
        assertThat(memberCount()).isEqualTo(19);
        ServerClient joiner = signedIn(user());
        assertPreview(lookup(joiner, token(invite)), "USABLE");

        assertThat(accept(joiner, token(invite)).status()).as("19명이면 들어가 20명이 된다").isEqualTo(200);
        ServerClient late = signedIn(user());
        assertPreview(lookup(late, token(invite)), "FULL");
        assertPreview(lookup(anonymous(), token(invite)), "FULL");
        accept(late, code(invite)).assertProblem(409, "Conflict", "MEMBER_LIMIT_REACHED");
        Reply member = accept(signedIn(nineteenth), code(invite));
        assertThat(member.json().get("alreadyMember").asBoolean()).as("정원보다 이미 구성원이 먼저다").isTrue();

        assertThat(memberCount()).isEqualTo(20);
        assertThat(guessRows()).isZero();
    }

    // ---------------------------------------------------------------- 내보내진 사람

    /**
     * 내보내진 사람은 내보내기 전(같은 시각 포함)에 만든 초대로 돌아오지 못한다(ADR 009 결정 7의 3번). 두 시각은 같은 서버
     * 시계에서 온다. 같은 초대를 다른 사람은 쓰고, 내보낸 뒤 만든 초대로는 돌아온다. 돌아와도 지난 구성원 기록은 남는다.
     */
    @Test
    void 내보낸_시각과_같거나_먼저_만든_초대는_내보내진_사람에게_UNUSABLE이고_뒤에_만든_초대는_쓴다() throws Exception {
        User target = joined(LedgerRole.MEMBER);
        ServerClient asTarget = signedIn(target);
        clock.stopAt(NOW.plusSeconds(10));
        Invite before = invite("MEMBER", 7);
        clock.stopAt(NOW.plusSeconds(20));
        Invite same = invite("VIEWER", 7);
        assertThat(asOwner.send("DELETE", "/api/v1/ledgers/" + ledgerId + "/members/" + target.getId(), null)
                .status()).isEqualTo(204);
        assertThat(removedAt(target)).isEqualTo(createdAt(same)).isEqualTo(NOW.plusSeconds(20));
        clock.stopAt(NOW.plusSeconds(20).plus(MICRO));
        Invite after = invite("VIEWER", 7);

        assertPreview(lookup(asTarget, token(before)), "UNUSABLE");
        assertPreview(lookup(asTarget, code(same)), "UNUSABLE");
        accept(asTarget, token(before)).assertProblem(409, "Conflict", "INVITE_UNUSABLE");
        accept(asTarget, code(same)).assertProblem(409, "Conflict", "INVITE_UNUSABLE");
        assertThat(isMember(target)).isFalse();
        assertThat(guessRows()).as("내보내진 사람의 거절은 추측 실패가 아니다").isZero();

        assertThat(accept(signedIn(user()), token(same)).status()).as("같은 초대를 다른 사람은 쓴다").isEqualTo(200);
        assertPreview(lookup(asTarget, token(after)), "USABLE");
        Reply back = accept(asTarget, token(after));
        assertThat(back.status()).as(back.body()).isEqualTo(200);
        assertThat(back.json().get("role").asString()).isEqualTo("VIEWER");
        assertThat(role(target)).isEqualTo("VIEWER");
        assertThat(jdbc.queryForObject("select reason from ledger_past_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, target.getId())).as("다시 들어와도 지난 구성원 기록은 지우지 않는다").isEqualTo("REMOVED");
    }

    /** 스스로 나간 사람(LEFT)은 막지 않는다. */
    @Test
    void 스스로_나간_사람은_나가기_전에_만든_초대로도_돌아온다() throws Exception {
        Invite invite = invite("MEMBER", 7);
        User leaver = joined(LedgerRole.VIEWER);
        ServerClient asLeaver = signedIn(leaver);
        clock.stopAt(NOW.plusSeconds(30));
        assertThat(asLeaver.send("POST", "/api/v1/ledgers/" + ledgerId + "/leave", null).status()).isEqualTo(204);

        assertPreview(lookup(asLeaver, token(invite)), "USABLE");
        Reply back = accept(asLeaver, code(invite));

        assertThat(back.status()).as(back.body()).isEqualTo(200);
        assertThat(role(leaver)).isEqualTo("MEMBER");
    }

    // ---------------------------------------------------------------- 값이 새지 않음

    @Test
    void 토큰과_코드와_입력한_값은_로그와_오류_응답과_감사_기록에_나오지_않는다() throws Exception {
        DETAILED_LOGGERS.forEach(logger -> logger.setLevel(Level.TRACE));
        Invite canceled = invite("MEMBER", 7);
        asOwner.send("POST", "/api/v1/ledgers/" + ledgerId + "/invites/" + canceled.id() + "/cancel", null);
        Invite usable = invite("VIEWER", 7);
        String wrongToken = "w" + UUID.randomUUID().toString().replace("-", "");
        String wrongCode = "QQQQ7777";
        User joiner = user();
        ServerClient asJoiner = signedIn(joiner);
        List<String> secrets = List.of(canceled.token(), canceled.code(), usable.token(), usable.code(), wrongToken,
                wrongCode);
        List<Reply> replies = new ArrayList<>();
        String logs;
        try (CapturedLogs captured = CapturedLogs.start()) {
            replies.add(lookup(anonymous(), token(usable)));
            replies.add(lookup(asJoiner, code(canceled)));
            replies.add(accept(asJoiner, token(canceled)).assertProblem(409, "Conflict", "INVITE_CANCELED"));
            replies.add(lookup(anonymous(), "{\"token\":\"" + wrongToken + "\"}")
                    .assertProblem(404, "Not Found", "NOT_FOUND"));
            replies.add(lookup(asJoiner, "{\"code\":\"" + wrongCode + "\"}").assertProblem(404, "Not Found", "NOT_FOUND"));
            replies.add(accept(asJoiner, "{\"code\":\"" + wrongCode + "\"}").assertProblem(404, "Not Found", "NOT_FOUND"));
            replies.add(lookup(anonymous(), "{\"code\":\"" + wrongCode + "\"}")
                    .assertProblem(401, "Unauthorized", "UNAUTHENTICATED"));
            replies.add(accept(asJoiner, code(usable)));
            logs = captured.text();
        }

        assertThat(logs).as("참여 로그는 남는다").contains("초대 참여");
        assertThat(logs).doesNotContain(secrets);
        replies.forEach(reply -> assertThat(reply.body()).doesNotContain(secrets));
        List<Map<String, Object>> audit = jdbc.queryForList(
                "select * from security_audit_event where ip = cast(? as inet) order by occurred_at, kind", ip);
        assertThat(audit).extracting(row -> row.get("kind") + " " + row.get("outcome") + " "
                        + (row.get("email_hash") != null))
                .as("로그인 없는 실패는 이메일 칸이 비고 로그인한 실패는 해시만 있다")
                .containsExactlyInAnyOrder("INVITE_FAILURE TOKEN_NOT_FOUND false", "INVITE_FAILURE CODE_NOT_FOUND true",
                        "INVITE_FAILURE CODE_NOT_FOUND true");
        assertThat(audit.toString()).doesNotContain(secrets).doesNotContain(joiner.getId().toString())
                .doesNotContain(joiner.getEmail());
    }

    // ---------------------------------------------------------------- 도우미

    /** 소유자가 만든 초대. */
    private record Invite(String id, String token, String code) {
    }

    private Invite invite(String role, int days) throws Exception {
        Reply created = asOwner.postJson("/api/v1/ledgers/" + ledgerId + "/invites",
                "{\"role\":\"" + role + "\",\"expiresInDays\":" + days + "}");
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        JsonNode json = created.json();
        return new Invite(json.get("id").asString(), json.get("token").asString(), json.get("code").asString());
    }

    private static String token(Invite invite) {
        return "{\"token\":\"" + invite.token() + "\"}";
    }

    private static String code(Invite invite) {
        return "{\"code\":\"" + invite.code() + "\"}";
    }

    private Reply lookup(ServerClient as, String body) throws Exception {
        return send(as, "lookup", body);
    }

    private Reply accept(ServerClient as, String body) throws Exception {
        return send(as, "accept", body);
    }

    private Reply send(ServerClient as, String path, String body) throws Exception {
        return as.send("POST", "/api/v1/invites/" + path, body, "Content-Type", "application/json",
                "X-Forwarded-For", ip);
    }

    /** 200이고 그 상태다. 상태에 딸린 칸만 있고 나머지는 null이다. */
    private static void assertPreview(Reply reply, String status) {
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.header("Cache-Control")).contains("no-store");
        JsonNode preview = reply.json();
        assertThat(preview.propertyNames()).containsExactlyInAnyOrderElementsOf(PREVIEW_FIELDS);
        assertThat(preview.get("status").asString()).isEqualTo(status);
        assertThat(preview.get("ledgerId").isNull()).isEqualTo(!status.equals("ALREADY_MEMBER"));
        for (String field : List.of("ledgerName", "inviterDisplayName", "role")) {
            assertThat(preview.get(field).isNull()).as(field).isEqualTo(!status.equals("USABLE"));
        }
    }

    /** 이 테스트의 출처 IP의 추측 실패 행 수. 이 테스트의 요청은 모두 이 IP에서 오므로 실패가 하나라도 세졌으면 1이다. */
    private int guessRows() {
        return jdbc.queryForObject("select count(*) from invite_guess_ip where ip = cast(? as cidr)", Integer.class,
                ip + "/32");
    }

    private String ledgerName() {
        return jdbc.queryForObject("select name from ledger where id = ?", String.class, ledgerId);
    }

    private String displayName(User user) {
        return jdbc.queryForObject("select display_name from users where id = ?", String.class, user.getId());
    }

    private String role(User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?", String.class,
                ledgerId, user.getId());
    }

    private boolean isMember(User user) {
        return jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ? and user_id = ?",
                Integer.class, ledgerId, user.getId()) == 1;
    }

    private int memberCount() {
        return jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ?", Integer.class, ledgerId);
    }

    private int joinedCount(Invite invite) {
        return jdbc.queryForObject("select joined_count from ledger_invite where id = ?", Integer.class,
                UUID.fromString(invite.id()));
    }

    private Instant removedAt(User user) {
        return jdbc.queryForObject("select ended_at from ledger_past_member where ledger_id = ? and user_id = ?",
                Timestamp.class, ledgerId, user.getId()).toInstant();
    }

    private Instant createdAt(Invite invite) {
        return jdbc.queryForObject("select created_at from ledger_invite where id = ?", Timestamp.class,
                UUID.fromString(invite.id())).toInstant();
    }

    private User joined(LedgerRole role) {
        User user = user();
        fixtures.addMember(ledgerId, user, role);
        return user;
    }

    private ServerClient anonymous() {
        return ServerClient.anonymous(port);
    }

    /** 서버 시계의 지금 발급한 토큰으로 부른다(토큰은 15분 간다). */
    private ServerClient signedIn(User user) {
        return ServerClient.signedIn(port, user.getId(), clock.instant());
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
