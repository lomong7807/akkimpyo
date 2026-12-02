package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.auth.SecurityAudit;
import app.accountbook.auth.SecurityAuditFlush;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 보안 감사 기록(#567): 로그인 실패, 비밀번호 재설정(요청과 저장), 탈퇴(신청과 로그인으로 한 취소)를 한 줄씩 남기고, 인증
 * 경로의 출처 거부는 1분마다 한 줄에 개수를 남긴다(#598). 행에는 이메일 원문, 비밀번호, 토큰이 없고 이메일은 맞춘 값의
 * SHA-256 16진수만 있다. 기록은 요청의 트랜잭션과 따로 커밋하고, 기록이 실패해도 응답은 그대로다.
 *
 * <p>요청마다 TEST-NET-2의 주소를 X-Forwarded-For로 보낸다. 테스트 서버에 연결하는 쪽은 루프백(믿는 앞 주소)이라 그 값이
 * 기록의 IP가 되고, 이 테스트는 그 IP로 자기 행만 고른다. 출처 거부의 1분 묶음은 서버가 매분 저장하지만 테스트 설정은 그
 * 작업을 끄고, 이 테스트가 {@link SecurityAuditFlush}로 저장시킨다. 같은 서버를 쓰는 다른 테스트가 남긴 묶음은 시작할 때
 * 먼저 저장해 비운다.
 */
@AccessTest
class SecurityAuditTest {

    private static final Instant NOW = Instant.parse("2030-01-01T00:00:00Z");
    private static final String LOGIN = "/api/v1/auth/login";
    private static final String COOKIE = "__Secure-akkimpyo_refresh";
    private static final UUID USER_ID = UUID.fromString("8091a2b3-c4d5-4e6f-9a7b-8c9d0e1f2567");
    private static final UUID OTHER_ID = UUID.fromString("91a2b3c4-d5e6-4f7a-8b8c-9d0e1f2a3567");
    private static final UUID SHARED = UUID.fromString("a2b3c4d5-e6f7-4a8b-9c9d-0e1f2a3b4567");
    private static final String EMAIL = "marker-audit@example.com";
    private static final String UNKNOWN = "marker-audit-nobody@example.com";
    private static final String PASSWORD = "password1";
    /** PASSWORD의 저장값(LoginTest와 같다). */
    private static final String STORED = "$argon2id$v=19$m=256,t=1,p=1$YWNjb3VudC1ib29rLXRzdA"
            + "$vHygWA0jNvBLxOELjrkU6R1OAPyuN/Ro9FrihcYD2KI";
    private static final String WRONG = "markerWrong123";
    private static final String NEW_PASSWORD = "markerNew123";
    /** 서비스가 만드는 토큰과 같은 43자. */
    private static final String TOKEN = "markerAuditToken_0123456789_abcdefghijklmno";
    private static final String UNKNOWN_TOKEN = "markerUnknownToken_0123456789_abcdefghijklm";
    /** 이 테스트의 요청이 보내는 클라이언트 IP(TEST-NET-2). */
    private static final String IP = "198.51.100.67";
    /** 출처 거부의 첫 IP를 가리려고 첫 요청 뒤에 보내는 다른 IP(TEST-NET-2). */
    private static final String LATER_IP = "198.51.100.68";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired SecurityAudit audit;

    private ServerClient anyone;

    @BeforeEach
    void setUp() {
        SecurityAuditFlush.all(audit);
        clock.stopAt(NOW);
        anyone = ServerClient.anonymous(port);
        jdbc.update("insert into users (id, email, password_hash, display_name, created_at) values (?, ?, ?, '감사', now())",
                USER_ID, EMAIL, STORED);
    }

    @AfterEach
    void cleanUp() {
        SecurityAuditFlush.all(audit);
        jdbc.update("delete from security_audit_event where ip in (?::inet, ?::inet)", IP, LATER_IP);
        jdbc.update("delete from password_reset_token where user_id = ?", USER_ID);
        jdbc.update("delete from refresh_token where family_id in"
                + " (select id from refresh_token_family where user_id = ?)", USER_ID);
        jdbc.update("delete from refresh_token_family where user_id = ?", USER_ID);
        jdbc.update("delete from ledger_member where ledger_id = ?", SHARED);
        jdbc.update("delete from ledger where id = ?", SHARED);
        jdbc.update("delete from users where id in (?, ?)", USER_ID, OTHER_ID);
    }

    @Test
    void 로그인_실패는_이유를_나눠_한_줄씩_남기고_성공은_남기지_않는다() throws Exception {
        login(EMAIL, WRONG).assertProblem(401, "Unauthorized", "INVALID_CREDENTIALS");
        login(UNKNOWN, PASSWORD).assertProblem(401, "Unauthorized", "INVALID_CREDENTIALS");
        // 정규화할 수 없는 비밀번호는 비교하지 않으므로 계정이 있는지도 보지 않는다.
        login(EMAIL, "\\uD800").assertProblem(401, "Unauthorized", "INVALID_CREDENTIALS");
        assertThat(login(" Marker-Audit@Example.COM", PASSWORD).status()).isEqualTo(200);

        assertThat(events()).containsExactlyInAnyOrder(
                event("LOGIN_FAILURE", "WRONG_PASSWORD", EMAIL),
                event("LOGIN_FAILURE", "NO_ACCOUNT", UNKNOWN),
                event("LOGIN_FAILURE", "PASSWORD_NOT_COMPARABLE", EMAIL));
    }

    /** 요청의 응답은 가입 여부, 1분 안의 다시 요청과 무관하게 같고(P-107) 기록에서만 나뉜다. 링크 확인(check)은 남기지 않는다. */
    @Test
    void 비밀번호_재설정은_요청과_저장의_결과를_한_줄씩_남긴다() throws Exception {
        assertThat(resetRequest(" Marker-Audit@Example.COM").status()).isEqualTo(202);
        assertThat(resetRequest(EMAIL).status()).isEqualTo(202);
        assertThat(resetRequest(UNKNOWN).status()).isEqualTo(202);
        confirm(UNKNOWN_TOKEN, NEW_PASSWORD).assertProblem(409, "Conflict", "INVALID_STATE");
        insertToken(TOKEN);
        assertThat(post("/api/v1/auth/password-reset/check", "{\"token\":\"" + TOKEN + "\"}").status()).isEqualTo(204);
        assertThat(confirm(TOKEN, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(events()).containsExactlyInAnyOrder(
                event("PASSWORD_RESET_REQUEST", "ISSUED", EMAIL),
                event("PASSWORD_RESET_REQUEST", "TOO_SOON", EMAIL),
                event("PASSWORD_RESET_REQUEST", "NO_ACCOUNT", UNKNOWN),
                event("PASSWORD_RESET_CONFIRM", "TOKEN_UNUSABLE", null),
                event("PASSWORD_RESET_CONFIRM", "SUCCEEDED", EMAIL));
    }

    /** 막는 장부는 비밀번호보다 먼저 보므로(UserService.checkWithdrawal) 틀린 비밀번호를 장부를 만들기 전에 보낸다. */
    @Test
    void 탈퇴는_신청의_결과와_로그인으로_한_취소를_한_줄씩_남긴다() throws Exception {
        Session session = session(login(EMAIL, PASSWORD));

        withdraw(session, WRONG).assertFieldErrors("password:INCORRECT");
        insertSharedLedger();
        withdraw(session, PASSWORD).assertProblem(409, "Conflict", "INVALID_STATE");
        jdbc.update("delete from ledger_member where ledger_id = ? and user_id = ?", SHARED, OTHER_ID);
        assertThat(withdraw(session, PASSWORD).status()).isEqualTo(200);
        assertThat(login(EMAIL, PASSWORD).json().get("withdrawalCancelled").asBoolean()).isTrue();

        assertThat(events()).containsExactlyInAnyOrder(
                event("WITHDRAWAL_REQUEST", "WRONG_PASSWORD", EMAIL),
                event("WITHDRAWAL_REQUEST", "REJECTED", EMAIL),
                event("WITHDRAWAL_REQUEST", "SUCCEEDED", EMAIL),
                event("WITHDRAWAL_CANCEL", "SUCCEEDED", EMAIL));
    }

    /** 출처 거부는 1분이 끝난 뒤 그 1분의 거부를 한 줄로 저장한다. 그 1분이 끝나기 전에는 저장하지 않는다. */
    @Test
    void 인증_경로의_출처_거부는_1분마다_한_줄에_개수를_남기고_다른_경로의_거절은_남기지_않는다() throws Exception {
        anyone.send("POST", LOGIN, loginBody(EMAIL, PASSWORD), "Content-Type", "application/json",
                "X-Forwarded-For", IP).assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        anyone.send("POST", "/api/v1/auth/refresh", null, "X-Akkimpyo-Client", "web", "Origin", "https://evil.example",
                "X-Forwarded-For", IP).assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        anyone.get("/api/v1/me", "X-Forwarded-For", IP).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");

        SecurityAuditFlush.endedMinutes(audit);
        assertThat(events()).as("그 1분이 끝나지 않았다").isEmpty();

        clock.stopAt(NOW.plusSeconds(60));
        SecurityAuditFlush.endedMinutes(audit);
        assertThat(events()).containsExactly(originRejected(NOW, 2));
    }

    /**
     * #598의 수용 기준. 첫 요청을 보낸 뒤 나머지 999번을 다른 IP로 8곳에서 동시에 보낸다. 서버의 요청 스레드들이 같은 1분의
     * 개수를 함께 올려도 하나도 빠지지 않고, 줄에는 첫 요청의 IP 하나만 있다.
     */
    @Test
    void 출처_거부를_1분에_1000번_동시에_보내도_그_1분에_한_줄이고_개수와_첫_IP가_있다() throws Exception {
        rejectedFrom(IP);
        ExecutorService senders = Executors.newFixedThreadPool(8);
        try {
            List<CompletableFuture<Void>> sent = IntStream.range(0, 999)
                    .mapToObj(i -> CompletableFuture.runAsync(() -> rejectedFrom(LATER_IP), senders))
                    .toList();
            CompletableFuture.allOf(sent.toArray(CompletableFuture[]::new)).get();
        } finally {
            senders.shutdownNow();
        }

        clock.stopAt(NOW.plusSeconds(60));
        SecurityAuditFlush.endedMinutes(audit);

        assertThat(events()).containsExactly(originRejected(NOW, 1000));
        assertThat(jdbc.queryForObject("select count(*) from security_audit_event where ip = ?::inet", Integer.class,
                LATER_IP)).isZero();
    }

    /**
     * 1분은 저장하는 시각(UTC)을 분에서 자른 것이고 줄의 시각은 그 1분의 시작이다. 서울은 UTC와 시만 달라 서울의 분과 같다.
     * 59.999999초의 거부와 0초의 거부는 다른 줄이다.
     */
    @Test
    void 분이_바뀌는_순간의_출처_거부는_다음_1분의_줄로_간다() throws Exception {
        clock.stopAt(NOW.plusSeconds(59).plusNanos(999_999_000));
        rejectedFrom(IP);
        clock.stopAt(NOW.plusSeconds(60));
        rejectedFrom(IP);
        rejectedFrom(IP);
        SecurityAuditFlush.endedMinutes(audit);
        assertThat(events()).as("00:01의 1분은 아직 끝나지 않았다").containsExactly(originRejected(NOW, 1));

        clock.stopAt(NOW.plusSeconds(120));
        SecurityAuditFlush.endedMinutes(audit);
        assertThat(events()).containsExactly(originRejected(NOW, 1), originRejected(NOW.plusSeconds(60), 2));
    }

    /** 서버가 내려갈 때는 끝나지 않은 1분의 거부도 저장한다. */
    @Test
    void 내려갈_때는_끝나지_않은_1분의_출처_거부도_저장한다() throws Exception {
        clock.stopAt(NOW.plusSeconds(30));
        rejectedFrom(IP);

        SecurityAuditFlush.all(audit);

        assertThat(events()).containsExactly(originRejected(NOW, 1));
    }

    /** 행 전체를 글로 바꿔 본다. 열이 늘어도 그 값까지 본다. */
    @Test
    void 기록에는_이메일_원문과_비밀번호와_토큰이_없다() throws Exception {
        List<String> secrets = new ArrayList<>(List.of(EMAIL, UNKNOWN, PASSWORD, WRONG, NEW_PASSWORD, TOKEN,
                UNKNOWN_TOKEN, sha256Hex(TOKEN), sha256Hex(UNKNOWN_TOKEN)));
        login(EMAIL, WRONG);
        login(UNKNOWN, WRONG);
        resetRequest(EMAIL);
        resetRequest(UNKNOWN);
        confirm(UNKNOWN_TOKEN, NEW_PASSWORD);
        insertToken(TOKEN);
        confirm(TOKEN, NEW_PASSWORD);
        Reply signedIn = login(EMAIL, NEW_PASSWORD);
        Session session = session(signedIn);
        secrets.addAll(List.of(session.cookie(), session.bearer().substring("Bearer ".length())));
        withdraw(session, WRONG);
        withdraw(session, NEW_PASSWORD);
        login(EMAIL, NEW_PASSWORD);
        anyone.send("POST", LOGIN, loginBody(EMAIL, NEW_PASSWORD), "Content-Type", "application/json",
                "X-Forwarded-For", IP);
        SecurityAuditFlush.all(audit);

        assertThat(jdbc.queryForList("""
                select column_name from information_schema.columns
                 where table_schema = 'public' and table_name = 'security_audit_event'
                """, String.class))
                .as("열이 늘었으면 원문이 들어가지 않는지 이 테스트로 보고 목록을 고친다")
                .containsExactlyInAnyOrder("id", "kind", "outcome", "occurred_at", "ip", "email_hash", "occurrences");
        List<String> rows = jdbc.queryForList(
                "select row_to_json(e)::text from security_audit_event e where ip = ?::inet", String.class, IP);
        assertThat(rows).hasSize(10);
        String text = String.join("\n", rows);
        assertThat(text).doesNotContainIgnoringCase("marker").doesNotContainIgnoringCase("example.com");
        assertThat(secrets).allSatisfy(secret -> assertThat(text).doesNotContainIgnoringCase(secret));
        assertThat(text).contains(sha256Hex(EMAIL), sha256Hex(UNKNOWN), IP);
    }

    /**
     * 표에 늘 거짓인 CHECK를 잠시 더해 기록을 모두 실패시킨다. 응답과 그 결과(비밀번호 저장, 탈퇴와 그 취소)는 그대로이고, 경고
     * 로그에는 종류와 결과와 예외의 종류만 있다.
     */
    @Test
    void 기록이_실패해도_응답은_그대로이고_경고에_이메일과_비밀번호와_토큰이_없다() throws Exception {
        jdbc.execute("alter table security_audit_event"
                + " add constraint ck_security_audit_event_test_failure check (false) not valid");
        try (CapturedLogs logs = CapturedLogs.start()) {
            login(EMAIL, WRONG).assertProblem(401, "Unauthorized", "INVALID_CREDENTIALS");
            assertThat(resetRequest(EMAIL).status()).isEqualTo(202);
            confirm(UNKNOWN_TOKEN, NEW_PASSWORD).assertProblem(409, "Conflict", "INVALID_STATE");
            insertToken(TOKEN);
            assertThat(confirm(TOKEN, NEW_PASSWORD).status()).isEqualTo(204);
            Session session = session(login(EMAIL, NEW_PASSWORD));
            withdraw(session, WRONG).assertFieldErrors("password:INCORRECT");
            assertThat(withdraw(session, NEW_PASSWORD).json().get("lastDay").asString()).isEqualTo("2030-01-31");
            assertThat(login(EMAIL, NEW_PASSWORD).json().get("withdrawalCancelled").asBoolean()).isTrue();
            anyone.send("POST", LOGIN, loginBody(EMAIL, NEW_PASSWORD), "Content-Type", "application/json",
                    "X-Forwarded-For", IP).assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
            SecurityAuditFlush.all(audit);

            assertThat(auditLogs(logs)).hasSize(8).allSatisfy(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.WARN);
                assertThat(event.getThrowableProxy()).as("예외 객체(문구에 값이 있을 수 있다)는 싣지 않는다").isNull();
                assertThat(event.getFormattedMessage()).startsWith("보안 감사 기록 실패: ");
            });
            assertThat(auditLogs(logs)).extracting(ILoggingEvent::getFormattedMessage)
                    .as("출처 거부는 1분 묶음을 저장할 때 실패한다")
                    .anySatisfy(message -> assertThat(message).startsWith("보안 감사 기록 실패: ORIGIN_CHECK REJECTED ("));
            assertThat(logs.text()).doesNotContainIgnoringCase("marker").doesNotContain(PASSWORD, "eyJ", IP);
        } finally {
            jdbc.execute("alter table security_audit_event drop constraint ck_security_audit_event_test_failure");
        }
        assertThat(events()).isEmpty();
        assertThat(jdbc.queryForObject("select withdrawal_requested_at is null from users where id = ?", Boolean.class,
                USER_ID)).as("로그인이 탈퇴를 취소했다").isTrue();
    }

    // ---------------------------------------------------------------- 도우미

    /** 기록 한 줄. occurrences는 그 줄이 센 수로, 출처 거부의 1분 묶음 밖에서는 1이다. */
    private record Event(String kind, String outcome, String emailHash, String ip, Instant occurredAt,
                         long occurrences) {
    }

    /** 한 번의 기록. 시각은 멈춘 시계의 지금이다. */
    private static Event event(String kind, String outcome, String email) {
        return new Event(kind, outcome, email == null ? null : sha256Hex(email), IP, NOW, 1);
    }

    /** 출처 거부의 1분 묶음. 시각은 그 1분의 시작이고 IP는 그 1분의 첫 거부의 것이다. 이메일은 보지 않는다. */
    private static Event originRejected(Instant minute, long occurrences) {
        return new Event("ORIGIN_CHECK", "REJECTED", null, IP, minute, occurrences);
    }

    private List<Event> events() {
        return jdbc.query("""
                        select kind, outcome, email_hash, host(ip) as ip, occurred_at, occurrences
                          from security_audit_event
                         where ip = ?::inet order by occurred_at, kind, outcome
                        """,
                (rs, row) -> new Event(rs.getString("kind"), rs.getString("outcome"), rs.getString("email_hash"),
                        rs.getString("ip"), rs.getTimestamp("occurred_at").toInstant(), rs.getLong("occurrences")),
                IP);
    }

    /** 우리 화면의 표시 없이 로그인을 보내 출처 검사가 거부하게 한다. */
    private void rejectedFrom(String ip) {
        try {
            anyone.send("POST", LOGIN, loginBody(EMAIL, PASSWORD), "Content-Type", "application/json",
                    "X-Forwarded-For", ip).assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static List<ILoggingEvent> auditLogs(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(SecurityAudit.class.getName()))
                .toList();
    }

    /** 한 기기의 로그인: refresh 쿠키 값과 Authorization 헤더 값. */
    private record Session(String cookie, String bearer) {
    }

    private static Session session(Reply reply) {
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        return new Session(reply.header("Set-Cookie").split(";", 2)[0].substring(COOKIE.length() + 1),
                "Bearer " + reply.json().get("accessToken").asString());
    }

    private Reply post(String path, String body, String... more) throws Exception {
        List<String> headers = new ArrayList<>(List.of("Content-Type", "application/json", "X-Akkimpyo-Client", "web",
                "X-Forwarded-For", IP));
        headers.addAll(List.of(more));
        return anyone.send("POST", path, body, headers.toArray(String[]::new));
    }

    private Reply login(String email, String password) throws Exception {
        return post(LOGIN, loginBody(email, password));
    }

    private Reply resetRequest(String email) throws Exception {
        return post("/api/v1/auth/password-reset", "{\"email\":\"" + email + "\"}");
    }

    private Reply confirm(String token, String newPassword) throws Exception {
        return post("/api/v1/auth/password-reset/confirm",
                "{\"token\":\"" + token + "\",\"newPassword\":\"" + newPassword + "\"}");
    }

    private Reply withdraw(Session session, String password) throws Exception {
        return post("/api/v1/auth/withdrawal", "{\"password\":\"" + password + "\"}",
                "Cookie", COOKIE + "=" + session.cookie(), "Authorization", session.bearer());
    }

    private static String loginBody(String email, String password) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
    }

    /** 서비스가 만든 것과 같은 모양(SHA-256만 저장)으로 넣는다. */
    private void insertToken(String token) {
        jdbc.update("""
                insert into password_reset_token (id, user_id, token_hash, created_at, expires_at)
                values (?, ?, ?, ?, ?)
                """, UUID.randomUUID(), USER_ID, sha256(token), Timestamp.from(NOW),
                Timestamp.from(NOW.plus(Duration.ofMinutes(30))));
    }

    /** 다른 구성원이 있는 장부의 소유자는 탈퇴하지 못한다(P-110). */
    private void insertSharedLedger() {
        jdbc.update("insert into users (id, email, password_hash, display_name, created_at) values (?, ?, ?, '남', now())",
                OTHER_ID, "marker-audit-other@example.com", STORED);
        jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, '같이 쓰는 장부', 'Asia/Seoul', now())",
                SHARED);
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, 'OWNER', now())",
                UUID.randomUUID(), SHARED, USER_ID);
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, 'MEMBER', now())",
                UUID.randomUUID(), SHARED, OTHER_ID);
    }

    private static String sha256Hex(String value) {
        return HexFormat.of().formatHex(sha256(value));
    }

    private static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
