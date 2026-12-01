package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import java.time.Instant;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 비밀번호 재설정 요청 API(#503, F-012, A-05). 로그인 없이 부르고, 잘 만든 이메일이면 가입 여부, 1분 안의 다시 요청과 무관하게
 * 상태·본문·헤더가 같은 202다(가입 여부를 숨긴다). 토큰과 메일의 규칙은 auth의 PasswordResetServiceTest가 본다. 여기서는
 * 가입된 이메일에만 토큰 행이 생기는지로 서버가 실제로 갈랐는지 본다.
 */
@AccessTest
class PasswordResetTest {

    private static final Instant NOW = Instant.parse("2030-01-01T00:00:00Z");
    private static final String PATH = "/api/v1/auth/password-reset";
    private static final UUID USER_ID = UUID.fromString("6e7f8091-a2b3-4c4d-9e5f-6a7b8c9d0e1f");
    private static final String EMAIL = "marker-reset@example.com";
    private static final String NO_STORE = "no-cache, no-store, max-age=0, must-revalidate";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;

    private ServerClient anyone;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        anyone = ServerClient.anonymous(port);
        jdbc.update("insert into users (id, email, password_hash, display_name, created_at) values (?, ?, 'h', 'r', now())",
                USER_ID, EMAIL);
    }

    @AfterEach
    void deleteUser() {
        jdbc.update("delete from password_reset_token where user_id = ?", USER_ID);
        jdbc.update("delete from users where id = ?", USER_ID);
    }

    @Test
    void 가입된_이메일_가입되지_않은_이메일_1분_안의_다시_요청은_상태와_본문과_헤더가_같은_202다() throws Exception {
        Reply registered = request(EMAIL);
        Reply unregistered = request("marker-nobody@example.com");
        Reply repeated = request(EMAIL);
        Reply repeatedNormalized = request(" \\tMARKER-RESET@Example.COM\\r\\n"); // JSON의 \t, \r, \n
        clock.stopAt(NOW.plusSeconds(59));
        Reply repeatedAt59s = request(EMAIL);

        for (Reply reply : List.of(registered, unregistered, repeated, repeatedNormalized, repeatedAt59s)) {
            assertThat(reply.status()).isEqualTo(202);
            assertThat(reply.body()).isEmpty();
            assertThat(comparableHeaders(reply)).isEqualTo(comparableHeaders(registered));
        }
        assertThat(registered.headers().get("Cache-Control")).containsExactly(NO_STORE);
        assertThat(registered.headers()).doesNotContainKeys("Content-Type", "Set-Cookie", "Retry-After", "Location");
        assertThat(tokenCount(USER_ID)).as("가입된 이메일에만, 1분 안에는 한 번만 만든다").isOne();
        assertThat(jdbc.queryForObject("select count(*) from password_reset_token where created_at = ?", Integer.class,
                java.sql.Timestamp.from(NOW))).as("가입되지 않은 이메일은 만들지 않는다").isOne();
    }

    @Test
    void 다시_요청은_1분이_지나면_다시_만들고_응답은_같다() throws Exception {
        Reply first = request(EMAIL);
        clock.stopAt(NOW.plusSeconds(60));

        Reply again = request(EMAIL);

        assertThat(again.status()).isEqualTo(202);
        assertThat(comparableHeaders(again)).isEqualTo(comparableHeaders(first));
        assertThat(jdbc.queryForObject("select created_at from password_reset_token where user_id = ?",
                java.sql.Timestamp.class, USER_ID).toInstant()).isEqualTo(NOW.plusSeconds(60));
    }

    static Stream<Arguments> invalidEmails() {
        return Stream.of(
                argumentSet("이메일이 없다", "{}", "email:REQUIRED"),
                argumentSet("null", "{\"email\":null}", "email:REQUIRED"),
                argumentSet("빈 글자", "{\"email\":\"\"}", "email:REQUIRED"),
                argumentSet("맞추면 빈 글자(P-101의 다섯 글자)", "{\"email\":\" \\t\\n\\f\\r\"}", "email:REQUIRED"),
                argumentSet("@가 없다", "{\"email\":\"marker-reset\"}", "email:INVALID_FORMAT"),
                argumentSet("@가 둘", "{\"email\":\"marker@reset@example.com\"}", "email:INVALID_FORMAT"),
                argumentSet("@ 뒤가 비었다", "{\"email\":\"marker-reset@\"}", "email:INVALID_FORMAT"),
                argumentSet("P-101이 지우지 않는 공백", "{\"email\":\"\\u00a0" + EMAIL + "\"}", "email:INVALID_FORMAT"),
                argumentSet("ASCII가 아닌 글자", "{\"email\":\"marker-사용자@example.com\"}", "email:INVALID_FORMAT"),
                argumentSet("참거짓으로 온 이메일", "{\"email\":true}", "email:INVALID_FORMAT"),
                argumentSet("목록으로 온 이메일", "{\"email\":[\"" + EMAIL + "\"]}", "email:INVALID_FORMAT"),
                argumentSet("255자", "{\"email\":\"marker-" + "a".repeat(236) + "@example.com\"}", "email:TOO_LONG"),
                argumentSet("본문이 배열", "[]", ":INVALID_FORMAT"));
    }

    @ParameterizedTest
    @MethodSource("invalidEmails")
    void 비었거나_형식이_틀린_이메일은_400이고_토큰을_만들지_않는다(String json, String expected) throws Exception {
        post(json).assertFieldErrors(expected);

        assertThat(tokenCount(USER_ID)).isZero();
    }

    @Test
    void JSON_하나로_읽을_수_없는_본문은_MALFORMED_REQUEST다() throws Exception {
        for (String body : new String[] {"", "null", "{", "not json", body(EMAIL) + "{}"}) {
            post(body).assertProblem(400, "Bad Request", "MALFORMED_REQUEST");
        }
        assertThat(tokenCount(USER_ID)).isZero();
    }

    @Test
    void 전용_헤더가_없거나_출처가_다르면_403이고_토큰을_만들지_않는다() throws Exception {
        String body = body(EMAIL);
        anyone.send("POST", PATH, body, "Content-Type", "application/json")
                .assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        anyone.send("POST", PATH, body, "Content-Type", "application/json", "X-Akkimpyo-Client", "web",
                "Origin", "https://evil.example").assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");

        assertThat(tokenCount(USER_ID)).isZero();
    }

    @Test
    void JSON이_아닌_본문은_415이고_토큰을_만들지_않는다() throws Exception {
        anyone.send("POST", PATH, body(EMAIL), "Content-Type", "text/plain", "X-Akkimpyo-Client", "web")
                .assertProblem(415, "Unsupported Media Type", "UNSUPPORTED_MEDIA_TYPE");

        assertThat(tokenCount(USER_ID)).isZero();
    }

    @Test
    void 요청_로그와_요청_객체의_문자열에는_이메일이_없다() throws Exception {
        try (CapturedLogs logs = CapturedLogs.start()) {
            request(EMAIL);
            request("marker-nobody@example.com");
            post("{\"email\":\"marker-invalid\"}");

            assertThat(logs.text()).doesNotContainIgnoringCase("marker");
        }
        assertThat(new PasswordResetRequest(EMAIL)).hasToString("PasswordResetRequest[]");
    }

    // ---------------------------------------------------------------- 도우미

    private Reply request(String email) throws Exception {
        return post(body(email));
    }

    private Reply post(String body) throws Exception {
        return anyone.send("POST", PATH, body, "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
    }

    /** 값을 그대로 끼워 넣는다. JSON의 이스케이프는 부르는 쪽이 적는다. */
    private static String body(String email) {
        return "{\"email\":\"" + email + "\"}";
    }

    private int tokenCount(UUID userId) {
        return jdbc.queryForObject("select count(*) from password_reset_token where user_id = ?", Integer.class, userId);
    }

    /** 요청마다 다른 것을 뺀 헤더. */
    private static Map<String, List<String>> comparableHeaders(Reply reply) {
        Map<String, List<String>> headers = new TreeMap<>(reply.headers());
        headers.remove("date");
        headers.remove("x-request-id");
        return headers;
    }
}
