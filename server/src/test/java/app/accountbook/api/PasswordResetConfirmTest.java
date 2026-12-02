package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.PasswordHashBusyException;
import app.accountbook.user.UserService;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 비밀번호 재설정 링크의 확인과 새 비밀번호 저장(#507, F-013, A-06)의 HTTP 계약. 둘 다 로그인 전에 부르는 공개 주소이고 출처를
 * 검사한다. 쓸 수 없는 링크는 이유와 무관하게 같은 409다. 토큰은 서비스가 만든 것과 같은 모양(SHA-256만 저장)으로 표에 직접
 * 넣는다.
 */
@AccessTest
class PasswordResetConfirmTest {

    private static final Instant NOW = Instant.parse("2030-01-01T00:00:00Z");
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private static final String CHECK = "/api/v1/auth/password-reset/check";
    private static final String CONFIRM = "/api/v1/auth/password-reset/confirm";
    private static final String COOKIE = "__Secure-akkimpyo_refresh";
    private static final UUID USER_ID = UUID.fromString("8091a2b3-c4d5-4e6f-9a7b-8c9d0e1f2031");
    private static final String EMAIL = "marker-reset-confirm@example.com";
    /** 서비스가 만드는 토큰과 같은 43자. 로그에서 찾으려고 표시를 넣는다. */
    private static final String TOKEN = "markerResetToken_0123456789_abcdefghijklmno";
    private static final String PASSWORD = "password1";
    private static final String NEW_PASSWORD = "password2";
    /** PASSWORD의 저장값(LoginTest와 같다). */
    private static final String STORED = "$argon2id$v=19$m=256,t=1,p=1$YWNjb3VudC1ib29rLXRzdA"
            + "$vHygWA0jNvBLxOELjrkU6R1OAPyuN/Ro9FrihcYD2KI";
    private static final String NO_STORE = "no-cache, no-store, max-age=0, must-revalidate";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserService userService;

    private ServerClient anyone;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        anyone = ServerClient.anonymous(port);
        jdbc.update("insert into users (id, email, password_hash, display_name, created_at) values (?, ?, ?, 'r', now())",
                USER_ID, EMAIL, STORED);
        insertToken(TOKEN, NOW);
    }

    @AfterEach
    void deleteUser() {
        jdbc.update("delete from password_reset_token where user_id = ?", USER_ID);
        jdbc.update("delete from refresh_token where family_id in (select id from refresh_token_family where user_id = ?)",
                USER_ID);
        jdbc.update("delete from refresh_token_family where user_id = ?", USER_ID);
        jdbc.update("delete from users where id = ?", USER_ID);
    }

    @Test
    void 확인은_쓸_수_있으면_204이고_토큰을_쓰지_않는다() throws Exception {
        Reply first = check(TOKEN);
        Reply second = check(TOKEN);

        for (Reply reply : List.of(first, second)) {
            assertThat(reply.status()).as(reply.body()).isEqualTo(204);
            assertThat(reply.body()).isEmpty();
            assertThat(reply.headers().get("Cache-Control")).containsExactly(NO_STORE);
            assertThat(reply.headers()).doesNotContainKeys("Content-Type", "Set-Cookie", "Retry-After");
        }
        assertThat(usedAt(TOKEN)).isNull();
        assertThat(passwordHash()).isEqualTo(STORED);
    }

    /** 해시는 트랜잭션 밖에서 한다(createUser와 같다). 이미 나간 access token은 만료까지 둔다(ADR 001). */
    @Test
    void 저장하면_204이고_모든_기기가_로그아웃되며_새_비밀번호로만_로그인된다() throws Exception {
        List<Boolean> inTransaction = new ArrayList<>();
        doAnswer(invocation -> {
            inTransaction.add(TransactionSynchronizationManager.isActualTransactionActive());
            return invocation.callRealMethod();
        }).when(userService).hashNewPassword(any());
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        Reply reply = confirm(body(TOKEN, NEW_PASSWORD));

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(reply.body()).isEmpty();
        assertThat(reply.headers().get("Cache-Control")).containsExactly(NO_STORE);
        assertThat(reply.headers()).doesNotContainKeys("Content-Type", "Set-Cookie", "Retry-After");
        assertThat(inTransaction).containsExactly(false);
        for (Session session : List.of(here, there)) {
            refresh(session.cookie()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        }
        assertThat(anyone.get("/api/v1/me", "Authorization", there.bearer()).status())
                .as("이미 나간 access token은 만료까지 둔다(ADR 001)").isEqualTo(200);
        loginReply(PASSWORD).assertProblem(401, "Unauthorized", "INVALID_CREDENTIALS");
        login(NEW_PASSWORD);
        assertThat(usedAt(TOKEN)).isEqualTo(NOW);
        check(TOKEN).assertProblem(409, "Conflict", "INVALID_STATE");
    }

    /** 분해형이나 전각으로 넣어도 가입·로그인과 같이 NFKC로 맞춘다(ADR 001). */
    @Test
    void 새_비밀번호는_NFKC로_맞춰_저장한다() throws Exception {
        assertThat(confirm(body(TOKEN, "ｐａｓｓｗｏｒｄ２")).status()).isEqualTo(204);

        login(NEW_PASSWORD);
    }

    /** 모르는, 만료된, 쓴, 새 요청 때문에 무효가 된 토큰을 응답으로 구별할 수 없다(A-06의 문구 하나, 모호한 곳 13). */
    @Test
    void 쓸_수_없는_링크는_이유와_무관하게_확인과_저장_모두_같은_409다() throws Exception {
        String used = "markerUsedToken_0123456789_abcdefghijklmnop";
        insertToken(used, NOW.minusSeconds(600));
        jdbc.update("update password_reset_token set used_at = ? where token_hash = ?",
                Timestamp.from(NOW.minusSeconds(540)), sha256(used));
        String expired = "markerExpiredToken_0123456789_abcdefghijklm";
        insertToken(expired, NOW.minus(LIFETIME));
        List<Reply> replies = new ArrayList<>();
        for (String token : List.of("markerUnknownToken_0123456789_abcdefghijklm", used, expired)) {
            replies.add(check(token));
            replies.add(confirm(body(token, NEW_PASSWORD)));
        }
        clock.stopAt(NOW.plusSeconds(60));
        assertThat(anyone.send("POST", "/api/v1/auth/password-reset", "{\"email\":\"" + EMAIL + "\"}",
                "Content-Type", "application/json", "X-Akkimpyo-Client", "web").status()).isEqualTo(202);
        replies.add(check(TOKEN));
        replies.add(confirm(body(TOKEN, NEW_PASSWORD)));

        for (Reply reply : replies) {
            reply.assertProblem(409, "Conflict", "INVALID_STATE");
            assertThat(comparableBody(reply)).isEqualTo(comparableBody(replies.getFirst()));
            assertThat(comparableHeaders(reply)).isEqualTo(comparableHeaders(replies.getFirst()));
        }
        assertThat(passwordHash()).isEqualTo(STORED);
    }

    static Stream<Arguments> invalidConfirms() {
        return Stream.of(
                argumentSet("둘 다 없다", "{}", List.of("token:REQUIRED", "newPassword:REQUIRED")),
                argumentSet("둘 다 null", "{\"token\":null,\"newPassword\":null}",
                        List.of("token:REQUIRED", "newPassword:REQUIRED")),
                argumentSet("토큰이 빈 글자", body("", NEW_PASSWORD), List.of("token:REQUIRED")),
                argumentSet("새 비밀번호가 없다", "{\"token\":\"" + TOKEN + "\"}", List.of("newPassword:REQUIRED")),
                argumentSet("8자보다 짧다", body(TOKEN, "pass123"), List.of("newPassword:INVALID_FORMAT")),
                argumentSet("숫자가 없다", body(TOKEN, "password"), List.of("newPassword:INVALID_FORMAT")),
                argumentSet("정규화한 뒤 72자를 넘는다", body(TOKEN, "a1".repeat(37)), List.of("newPassword:TOO_LONG")),
                argumentSet("정규화 전에 512자를 넘는다", body(TOKEN, "a1".repeat(257)), List.of("newPassword:TOO_LONG")),
                // 상태 오류는 입력 검증을 지난 요청에만 나간다(ADR 002 5절).
                argumentSet("모르는 토큰이고 짧다", body("markerUnknownToken_0123456789_abcdefghijklm", "pass123"),
                        List.of("newPassword:INVALID_FORMAT")),
                argumentSet("토큰이 빈 글자이고 짧다", body("", "pass123"),
                        List.of("token:REQUIRED", "newPassword:INVALID_FORMAT")),
                argumentSet("참거짓으로 온 토큰", "{\"token\":true,\"newPassword\":\"" + NEW_PASSWORD + "\"}",
                        List.of("token:INVALID_FORMAT")),
                argumentSet("본문이 배열", "[]", List.of(":INVALID_FORMAT")));
    }

    @ParameterizedTest
    @MethodSource("invalidConfirms")
    void 저장_입력이_틀리면_400이고_토큰을_쓰지_않는다(String body, List<String> errors) throws Exception {
        confirm(body).assertFieldErrors(errors.toArray(String[]::new));

        assertThat(usedAt(TOKEN)).isNull();
        assertThat(passwordHash()).isEqualTo(STORED);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"token\":null}", "{\"token\":\"\"}"})
    void 확인_토큰이_없으면_400이다(String body) throws Exception {
        anyone.send("POST", CHECK, body, "Content-Type", "application/json", "X-Akkimpyo-Client", "web")
                .assertFieldErrors("token:REQUIRED");
    }

    @Test
    void 해시_자리가_없으면_429이고_토큰을_쓰지_않는다() throws Exception {
        doThrow(BeanUtils.instantiateClass(PasswordHashBusyException.class)).when(userService).hashNewPassword(any());

        Reply reply = confirm(body(TOKEN, NEW_PASSWORD)).assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");

        assertThat(reply.header("Retry-After")).isEqualTo("1");
        assertThat(usedAt(TOKEN)).isNull();
        assertThat(passwordHash()).isEqualTo(STORED);
    }

    @ParameterizedTest
    @ValueSource(strings = {CHECK, CONFIRM})
    void 전용_헤더가_없거나_출처가_다르면_403이고_JSON이_아니면_415다(String path) throws Exception {
        String body = body(TOKEN, NEW_PASSWORD);
        anyone.send("POST", path, body, "Content-Type", "application/json")
                .assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        anyone.send("POST", path, body, "Content-Type", "application/json", "X-Akkimpyo-Client", "web",
                "Origin", "https://evil.example").assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        anyone.send("POST", path, body, "Content-Type", "text/plain", "X-Akkimpyo-Client", "web")
                .assertProblem(415, "Unsupported Media Type", "UNSUPPORTED_MEDIA_TYPE");

        assertThat(usedAt(TOKEN)).isNull();
        assertThat(passwordHash()).isEqualTo(STORED);
    }

    @Test
    void 요청_로그와_요청_객체의_문자열에는_토큰과_비밀번호가_없다() throws Exception {
        try (CapturedLogs logs = CapturedLogs.start()) {
            check(TOKEN);
            confirm(body(TOKEN, "pass123"));
            confirm(body(TOKEN, NEW_PASSWORD));
            check(TOKEN);
            confirm(body(TOKEN, NEW_PASSWORD));

            assertThat(logs.text()).doesNotContain(TOKEN, "pass123", NEW_PASSWORD).doesNotContainIgnoringCase("marker");
        }
        assertThat(new PasswordResetCheckRequest(TOKEN)).hasToString("PasswordResetCheckRequest[]");
        assertThat(new PasswordResetConfirmRequest(TOKEN, NEW_PASSWORD)).hasToString("PasswordResetConfirmRequest[]");
    }

    // ---------------------------------------------------------------- 도우미

    /** 한 기기의 로그인: refresh 쿠키 값과 Authorization 헤더 값. */
    private record Session(String cookie, String bearer) {
    }

    private Session login(String password) throws Exception {
        Reply reply = loginReply(password);
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        String cookie = reply.header("Set-Cookie").split(";", 2)[0].substring(COOKIE.length() + 1);
        return new Session(cookie, "Bearer " + reply.json().get("accessToken").asString());
    }

    private Reply loginReply(String password) throws Exception {
        return anyone.send("POST", "/api/v1/auth/login", "{\"email\":\"" + EMAIL + "\",\"password\":\"" + password + "\"}",
                "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
    }

    private Reply refresh(String cookie) throws Exception {
        return anyone.send("POST", "/api/v1/auth/refresh", null, "X-Akkimpyo-Client", "web", "Cookie", COOKIE + "=" + cookie);
    }

    private Reply check(String token) throws Exception {
        return anyone.send("POST", CHECK, "{\"token\":\"" + token + "\"}",
                "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
    }

    private Reply confirm(String body) throws Exception {
        return anyone.send("POST", CONFIRM, body, "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
    }

    /** 값을 그대로 끼워 넣는다. JSON의 이스케이프는 부르는 쪽이 적는다. */
    private static String body(String token, String newPassword) {
        return "{\"token\":\"" + token + "\",\"newPassword\":\"" + newPassword + "\"}";
    }

    private void insertToken(String token, Instant createdAt) {
        jdbc.update("""
                insert into password_reset_token (id, user_id, token_hash, created_at, expires_at)
                values (?, ?, ?, ?, ?)
                """, UUID.randomUUID(), USER_ID, sha256(token), Timestamp.from(createdAt),
                Timestamp.from(createdAt.plus(LIFETIME)));
    }

    private Instant usedAt(String token) {
        Timestamp usedAt = jdbc.queryForObject("select used_at from password_reset_token where token_hash = ?",
                Timestamp.class, sha256(token));
        return usedAt == null ? null : usedAt.toInstant();
    }

    private String passwordHash() {
        return jdbc.queryForObject("select password_hash from users where id = ?", String.class, USER_ID);
    }

    private static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 요청마다 다른 요청 id를 뺀 본문. */
    private static Map<String, Object> comparableBody(Reply reply) {
        Map<String, Object> body = new TreeMap<>();
        reply.json().propertyNames().forEach(name -> body.put(name, reply.json().get(name).toString()));
        body.remove("requestId");
        return body;
    }

    /** 요청마다 다른 것을 뺀 헤더. */
    private static Map<String, List<String>> comparableHeaders(Reply reply) {
        Map<String, List<String>> headers = new TreeMap<>(reply.headers());
        headers.remove("date");
        headers.remove("x-request-id");
        return headers;
    }
}
