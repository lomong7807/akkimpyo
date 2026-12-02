package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.auth.WithdrawalService;
import app.accountbook.common.InvalidStateException;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.UserService;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import java.sql.Timestamp;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 회원 탈퇴의 사전 검사와 신청(#502, F-018, P-110, ADR 001 결정 1·3·7). 계열의 폐기는 그 쿠키로 갱신해 401인지로,
 * 유예 중 토큰은 내 정보 조회가 401인지로 본다. 공유 장부는 2단계 전이라 ledger_member 행을 직접 넣는다.
 */
@AccessTest
class WithdrawalTest {

    /** 서울 2026-12-02 00:00. 마지막 취소 가능일은 2027-01-01이다. */
    private static final Instant NOW = Instant.parse("2026-12-01T15:00:00Z");
    private static final String PATH = "/api/v1/auth/withdrawal";
    private static final String PREVIEW = "/api/v1/me/withdrawal";
    private static final String COOKIE = "__Secure-akkimpyo_refresh";
    private static final UUID USER_ID = UUID.fromString("8091a2b3-c4d5-4e6f-9a7b-8c9d0e1f2a3b");
    private static final String EMAIL = "marker-withdrawal@example.com";
    private static final String NAME = "탈퇴표식";
    private static final UUID OTHER_ID = UUID.fromString("91a2b3c4-d5e6-4f7a-8b8c-9d0e1f2a3b4c");
    private static final UUID SOLO = UUID.fromString("a2b3c4d5-e6f7-4a8b-9c9d-0e1f2a3b4c5d");
    private static final UUID MINE_SHARED = UUID.fromString("b3c4d5e6-f7a8-4b9c-8d0e-1f2a3b4c5d6e");
    private static final UUID THEIRS = UUID.fromString("c4d5e6f7-a8b9-4cad-9e1f-2a3b4c5d6e7f");
    private static final String PASSWORD = "password1";
    /** PASSWORD의 저장값(LoginTest와 같다). */
    private static final String STORED = "$argon2id$v=19$m=256,t=1,p=1$YWNjb3VudC1ib29rLXRzdA"
            + "$vHygWA0jNvBLxOELjrkU6R1OAPyuN/Ro9FrihcYD2KI";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserService userService;
    @Autowired WithdrawalService withdrawalService;

    private ServerClient anyone;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        anyone = ServerClient.anonymous(port);
        for (UUID id : List.of(USER_ID, OTHER_ID)) {
            jdbc.update("insert into users (id, email, password_hash, display_name, created_at) values (?, ?, ?, ?, now())",
                    id, id.equals(USER_ID) ? EMAIL : "marker-withdrawal-other@example.com", STORED, NAME);
        }
        ledger(SOLO, "혼자 쓰는 장부", "2026-11-01T00:00:00Z", Map.of(USER_ID, "OWNER"));
        ledger(THEIRS, "남의 장부", "2026-11-02T00:00:00Z", Map.of(OTHER_ID, "OWNER", USER_ID, "MEMBER"));
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("delete from refresh_token where family_id in"
                + " (select id from refresh_token_family where user_id in (?, ?))", USER_ID, OTHER_ID);
        jdbc.update("delete from refresh_token_family where user_id in (?, ?)", USER_ID, OTHER_ID);
        jdbc.update("delete from ledger_member where ledger_id in (?, ?, ?)", SOLO, MINE_SHARED, THEIRS);
        jdbc.update("delete from ledger where id in (?, ?, ?)", SOLO, MINE_SHARED, THEIRS);
        jdbc.update("delete from users where id in (?, ?)", USER_ID, OTHER_ID);
    }

    /** 마지막 취소 가능일은 지금의 서울 날짜 + 30일이다. 서울 자정이 경계다. */
    @Test
    void 사전_검사는_막는_장부와_함께_지워질_장부와_마지막_취소_가능일을_준다() throws Exception {
        ledger(MINE_SHARED, "같이 쓰는 장부", "2026-11-03T00:00:00Z", Map.of(USER_ID, "OWNER", OTHER_ID, "MEMBER"));
        clock.stopAt(NOW.minusSeconds(1));
        Session here = login(PASSWORD);

        Reply before = anyone.get(PREVIEW, "Authorization", here.bearer());
        clock.stopAt(NOW);
        Reply after = anyone.get(PREVIEW, "Authorization", here.bearer());

        assertThat(before.status()).as(before.body()).isEqualTo(200);
        assertThat(before.json().toString()).isEqualTo("{\"blockingLedgers\":[{\"id\":\"" + MINE_SHARED
                + "\",\"name\":\"같이 쓰는 장부\",\"memberCount\":2}],\"soloLedgers\":[{\"id\":\"" + SOLO
                + "\",\"name\":\"혼자 쓰는 장부\",\"memberCount\":1}],\"lastDay\":\"2026-12-31\"}");
        assertThat(after.json().get("lastDay").asString()).isEqualTo("2027-01-01");
        anyone.get(PREVIEW).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
    }

    /** 비밀번호는 트랜잭션 밖에서 확인한다(ADR 001 결정 7). 유예 중에도 공유 장부의 구성원 자격은 그대로다(P-110). */
    @Test
    void 신청하면_마지막_취소_가능일을_주고_쿠키를_지우고_모든_기기가_바로_로그아웃된다() throws Exception {
        List<Boolean> inTransaction = new ArrayList<>();
        doAnswer(invocation -> {
            inTransaction.add(TransactionSynchronizationManager.isActualTransactionActive());
            return invocation.callRealMethod();
        }).when(userService).checkWithdrawal(any(), any());
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        Reply reply = withdraw(here, body(PASSWORD));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        assertThat(reply.json().toString()).isEqualTo("{\"lastDay\":\"2027-01-01\"}");
        assertThat(inTransaction).containsExactly(false);
        assertThat(reply.headers().get("Set-Cookie")).hasSize(1);
        List<String> attributes = List.of(reply.header("Set-Cookie").split("; "));
        assertThat(attributes.getFirst()).isEqualTo(COOKIE + "=");
        assertThat(attributes).contains("Path=/api/v1/auth", "Max-Age=0", "Secure", "HttpOnly", "SameSite=Strict");
        assertThat(jdbc.queryForMap("select withdrawal_requested_at, withdrawal_last_day from users where id = ?", USER_ID))
                .containsEntry("withdrawal_requested_at", Timestamp.from(NOW))
                .containsEntry("withdrawal_last_day", java.sql.Date.valueOf(LocalDate.of(2027, 1, 1)));
        clock.stopAt(NOW.plusSeconds(14 * 60)); // access token의 남은 시간 안
        for (Session session : List.of(here, there)) {
            anyone.get("/api/v1/me", "Authorization", session.bearer()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
            anyone.get(PREVIEW, "Authorization", session.bearer()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
            refresh(session.cookie()).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        }
        assertThat(jdbc.queryForObject("select count(*) from ledger_member where user_id = ?", Long.class, USER_ID))
                .isEqualTo(2);
    }

    /** 가입과 로그인과 같은 정규화(NFKC)로 비교한다(ADR 001 결정 7). */
    @Test
    void 전각으로_넣은_비밀번호도_맞는다() throws Exception {
        Session here = login(PASSWORD);

        Reply reply = withdraw(here, body("ｐａｓｓｗｏｒｄ１"));

        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
    }

    /** 401이 아니다. 화면이 access token 만료로 보고 갱신하거나 로그아웃하지 않게 한다. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            {}                          | password:REQUIRED
            {"password":""}             | password:REQUIRED
            {"password":"password2"}    | password:INCORRECT
            {"password":"\\uD800"}      | password:INCORRECT
            """)
    void 비밀번호가_없거나_틀리면_400이고_아무것도_바꾸지_않는다(String body, String error) throws Exception {
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        withdraw(here, body).assertFieldErrors(error);

        assertUnchanged(here, there);
    }

    @Test
    void 정규화_전에_512자를_넘는_비밀번호는_비교하지_않고_INCORRECT다() throws Exception {
        Session here = login(PASSWORD);

        withdraw(here, body(PASSWORD.repeat(57))).assertFieldErrors("password:INCORRECT");
    }

    /** 사전 검사를 본 뒤에 다른 구성원이 들어와도 신청하는 트랜잭션에서 다시 보고 막는다. 화면은 사전 검사를 다시 부른다. */
    @ParameterizedTest
    @ValueSource(strings = {"before", "between check and record"})
    void 다른_구성원이_있는_장부의_소유자면_409이고_아무것도_바꾸지_않는다(String when) throws Exception {
        ledger(MINE_SHARED, "같이 쓰는 장부", "2026-11-03T00:00:00Z", Map.of(USER_ID, "OWNER"));
        Runnable join = () -> member(MINE_SHARED, OTHER_ID, "MEMBER", "2026-11-04T00:00:00Z");
        if (when.equals("before")) {
            join.run();
        } else {
            doAnswer(invocation -> {
                Object check = invocation.callRealMethod();
                join.run();
                return check;
            }).when(userService).checkWithdrawal(any(), any());
        }
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        withdraw(here, body(PASSWORD)).assertProblem(409, "Conflict", "INVALID_STATE");

        assertUnchanged(here, there);
    }

    /** 토큰 거절 때문에 HTTP로는 401이 먼저 난다. 서비스는 이미 유예 중이면 접수 시각을 바꾸지 않고 거절한다. */
    @Test
    void 이미_유예_중이면_거절하고_접수_시각을_바꾸지_않는다() throws Exception {
        Session here = login(PASSWORD);
        Instant earlier = NOW.minusSeconds(86_400);
        jdbc.update("update users set withdrawal_requested_at = ?, withdrawal_last_day = ? where id = ?",
                Timestamp.from(earlier), LocalDate.of(2026, 12, 31), USER_ID);

        withdraw(here, body(PASSWORD)).assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThatThrownBy(() -> withdrawalService.withdraw(USER_ID, PASSWORD)).isInstanceOf(InvalidStateException.class);

        assertThat(jdbc.queryForObject("select withdrawal_requested_at from users where id = ?", Timestamp.class, USER_ID))
                .isEqualTo(Timestamp.from(earlier));
        assertThat(refresh(here.cookie()).status()).as("서비스가 거절하면 계열도 그대로다").isEqualTo(200);
    }

    /** 유예 중에 맞는 비밀번호로 로그인하면 탈퇴가 취소된다(F-019, #505). 신청 때 폐기한 계열은 되살리지 않는다. */
    @Test
    void 신청한_뒤_로그인하면_탈퇴가_취소되고_다시_신청할_수_있다() throws Exception {
        Session withdrawn = login(PASSWORD);
        assertThat(withdraw(withdrawn, body(PASSWORD)).status()).isEqualTo(200);

        Reply cancelled = signIn(PASSWORD);

        assertThat(cancelled.json().get("withdrawalCancelled").asBoolean()).isTrue();
        Session here = session(cancelled);
        assertUnchanged(here, login(PASSWORD));
        assertThat(refresh(withdrawn.cookie()).status()).isEqualTo(401);
        Reply again = withdraw(here, body(PASSWORD));
        assertThat(again.status()).as(again.body()).isEqualTo(200);
        assertThat(again.json().get("lastDay").asString()).isEqualTo("2027-01-01");
    }

    /** 탈퇴 상태 기록과 계열 폐기는 auth가 연 트랜잭션 하나다(ADR 004). */
    @Test
    void 기록한_뒤에_실패하면_아무것도_바뀌지_않는다() throws Exception {
        doAnswer(invocation -> {
            invocation.callRealMethod();
            throw new IllegalStateException("기록 뒤 실패");
        }).when(userService).recordWithdrawal(any());
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        withdraw(here, body(PASSWORD)).assertProblem(500, "Internal Server Error", "INTERNAL_ERROR");

        assertUnchanged(here, there);
    }

    /** access token이 없거나 틀리면 401, 전용 헤더가 없거나 다른 출처면 403이다(ADR 001 결정 5). */
    @ParameterizedTest
    @ValueSource(strings = {"no token", "bad token", "no client header", "other origin"})
    void 거부된_요청은_아무것도_바꾸지_않는다(String rejected) throws Exception {
        Session here = login(PASSWORD);
        Session there = login(PASSWORD);

        Reply reply = switch (rejected) {
            case "no token" -> withdraw(new Session(here.cookie(), ""), body(PASSWORD));
            case "bad token" -> withdraw(new Session(here.cookie(), "Bearer x"), body(PASSWORD));
            case "no client header" -> anyone.send("POST", PATH, body(PASSWORD), "Content-Type", "application/json",
                    "Authorization", here.bearer());
            default -> withdraw(here, body(PASSWORD), "Origin", "https://other.example.com");
        };

        if (rejected.endsWith("token")) {
            reply.assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        } else {
            reply.assertProblem(403, "Forbidden", "ORIGIN_NOT_ALLOWED");
        }
        assertUnchanged(here, there);
    }

    /** 표식은 전각이라 NFKC로 맞추면 반각이 된다. 입력한 값과 맞춘 값, 이메일과 표시 이름이 로그와 응답에 없어야 한다. */
    @Test
    void 비밀번호와_이메일과_표시_이름은_로그와_응답에_없다() throws Exception {
        String wrong = "ｗｒｏｎｇｍａｒｋ１";
        Logger ours = (Logger) LoggerFactory.getLogger("app.accountbook");
        ours.setLevel(Level.TRACE);
        List<String> replies = new ArrayList<>();
        try (CapturedLogs logs = CapturedLogs.start()) {
            Session here = login(PASSWORD);
            replies.add(withdraw(here, body(wrong)).assertFieldErrors("password:INCORRECT").body());
            Reply withdrawn = withdraw(here, body(PASSWORD));
            assertThat(withdrawn.status()).isEqualTo(200);
            replies.add(withdrawn.body());

            String[] secrets = {wrong, Normalizer.normalize(wrong, Normalizer.Form.NFKC), PASSWORD, EMAIL, NAME};
            assertThat(logs.text()).doesNotContain(secrets);
            assertThat(String.join("\n", replies)).doesNotContain(secrets);
        } finally {
            ours.setLevel(null);
        }
    }

    /** 다른 기기의 계열과 지금 기기의 access token이 그대로 쓰이고 탈퇴 상태가 없다. */
    private void assertUnchanged(Session here, Session there) throws Exception {
        assertThat(jdbc.queryForObject("select withdrawal_last_day is null and withdrawal_requested_at is null"
                + " from users where id = ?", Boolean.class, USER_ID)).isTrue();
        assertThat(anyone.get("/api/v1/me", "Authorization", here.bearer()).status()).isEqualTo(200);
        assertThat(refresh(there.cookie()).status()).isEqualTo(200);
    }

    private void ledger(UUID id, String name, String createdAt, Map<UUID, String> members) {
        jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, ?, 'Asia/Seoul', ?)",
                id, name, Timestamp.from(Instant.parse(createdAt)));
        members.forEach((userId, role) -> member(id, userId, role, createdAt));
    }

    private void member(UUID ledgerId, UUID userId, String role, String createdAt) {
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, ?, ?)",
                UUID.randomUUID(), ledgerId, userId, role, Timestamp.from(Instant.parse(createdAt)));
    }

    /** 한 기기의 로그인: refresh 쿠키 값과 Authorization 헤더 값. */
    private record Session(String cookie, String bearer) {
    }

    private Session login(String password) throws Exception {
        return session(signIn(password));
    }

    private Reply signIn(String password) throws Exception {
        Reply reply = anyone.send("POST", "/api/v1/auth/login", "{\"email\":\"" + EMAIL + "\",\"password\":\"" + password
                + "\"}", "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        return reply;
    }

    private static Session session(Reply reply) {
        return new Session(reply.header("Set-Cookie").split(";", 2)[0].substring(COOKIE.length() + 1),
                "Bearer " + reply.json().get("accessToken").asString());
    }

    private Reply refresh(String cookie) throws Exception {
        return anyone.send("POST", "/api/v1/auth/refresh", null, "X-Akkimpyo-Client", "web", "Cookie", COOKIE + "=" + cookie);
    }

    private Reply withdraw(Session session, String body, String... more) throws Exception {
        List<String> headers = new ArrayList<>(List.of("Content-Type", "application/json", "X-Akkimpyo-Client", "web",
                "Cookie", COOKIE + "=" + session.cookie()));
        headers.addAll(session.bearer().isEmpty() ? List.of() : List.of("Authorization", session.bearer()));
        headers.addAll(List.of(more));
        return anyone.send("POST", PATH, body, headers.toArray(String[]::new));
    }

    private static String body(String password) {
        return "{\"password\":\"" + password + "\"}";
    }
}
