package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 초대 추측 방어(P-304, F-820, ADR 009 결정 7, #617). 찾지 못한 보기·참여를 계정별 1시간 10회, IP별 1시간 30회(IPv6는 /64) 세고
 * 한도에 닿으면 그때부터 1시간 429다. 보기와 참여가 같은 횟수를 센다. 요청은 롤백되지 않으므로 테스트마다 새 사용자와 자기만의
 * 출처 대역(IPv4 198.19.n.0/24, IPv6 2001:db8:n::/48, 문서·벤치마크용)을 쓰고 끝나면 그 대역의 행을 지운다.
 */
@LedgerApiTest
class InviteGuessHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T04:00:00Z");
    private static final Duration HOUR = Duration.ofHours(1);
    private static final Duration MICRO = Duration.ofNanos(1_000);
    private static final String WRONG_TOKEN = "{\"token\":\"" + "x".repeat(43) + "\"}";
    private static final String WRONG_CODE = "{\"code\":\"ZZZZ2222\"}";
    private static final AtomicInteger NEXT_NET = new AtomicInteger(1);

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private int net;
    private final List<UUID> users = new ArrayList<>();
    private String validToken;

    @BeforeEach
    void setUp() throws Exception {
        clock.stopAt(NOW);
        net = NEXT_NET.getAndIncrement();
        User owner = user();
        UUID ledgerId = fixtures.personalLedgerId(owner);
        Reply created = signedIn(owner).postJson("/api/v1/ledgers/" + ledgerId + "/invites",
                "{\"role\":\"VIEWER\",\"expiresInDays\":30}");
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        validToken = "{\"token\":\"" + created.json().get("token").asString() + "\"}";
    }

    @AfterEach
    void deleteRows() {
        jdbc.update("delete from invite_guess_ip where ip <<= cast(? as cidr) or ip <<= cast(? as cidr)", v4Net(),
                v6Net());
        jdbc.update("delete from security_audit_event where ip <<= cast(? as inet) or ip <<= cast(? as inet)", v4Net(),
                v6Net());
        users.forEach(user -> jdbc.update("delete from invite_guess_account where user_id = ?", user));
    }

    // ---------------------------------------------------------------- 계정

    /**
     * 한 계정이 서로 다른 IP에서 보기와 참여로 10번 틀리면 열 번째는 404이고 그때부터 1시간 그 계정은 맞는 토큰도 429다. 막힌 동안의
     * 요청은 세거나 기록하지 않는다. 막힘이 끝나는 순간부터 다시 받고, 그때의 실패는 새 창의 첫 번째다.
     */
    @Test
    void 계정이_한_시간에_10번_틀리면_막고_막힘이_끝나는_순간부터_다시_받는다() throws Exception {
        User guesser = user();
        for (int i = 1; i <= 10; i++) {
            String path = i % 2 == 0 ? "accept" : "lookup";
            send(signedIn(guesser), path, i % 3 == 0 ? WRONG_TOKEN : WRONG_CODE, v4(i))
                    .assertProblem(404, "Not Found", "NOT_FOUND");
        }

        Reply blocked = send(signedIn(guesser), "lookup", validToken, v4(11));
        blocked.assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(blocked.header("Retry-After")).isEqualTo("3600");
        send(signedIn(guesser), "accept", validToken, v4(12)).assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(send(anonymous(), "lookup", validToken, v4(11)).status()).as("계정 막힘은 그 계정만이다").isEqualTo(200);
        assertThat(send(signedIn(user()), "lookup", validToken, v4(1)).status()).as("IP는 한 번만 틀렸다").isEqualTo(200);
        assertThat(account(guesser)).isEqualTo(Map.of("failures", 10, "window_started_at", ts(NOW),
                "blocked_until", ts(NOW.plus(HOUR))));
        assertThat(audit(v4Net())).as("막힌 동안의 요청은 남기지 않는다. 이메일은 해시만 있다")
                .containsExactlyInAnyOrder(
                        "INVITE_FAILURE CODE_NOT_FOUND hash", "INVITE_FAILURE CODE_NOT_FOUND hash",
                        "INVITE_FAILURE TOKEN_NOT_FOUND hash", "INVITE_FAILURE CODE_NOT_FOUND hash",
                        "INVITE_FAILURE CODE_NOT_FOUND hash", "INVITE_FAILURE TOKEN_NOT_FOUND hash",
                        "INVITE_FAILURE CODE_NOT_FOUND hash", "INVITE_FAILURE CODE_NOT_FOUND hash",
                        "INVITE_FAILURE TOKEN_NOT_FOUND hash", "INVITE_FAILURE CODE_NOT_FOUND hash",
                        "INVITE_BLOCK ACCOUNT_LIMIT hash");

        clock.stopAt(NOW.plus(HOUR).minus(MICRO));
        Reply last = send(signedIn(guesser), "lookup", validToken, v4(13));
        last.assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(last.header("Retry-After")).as("올림이고 적어도 1초").isEqualTo("1");

        clock.stopAt(NOW.plus(HOUR));
        assertThat(send(signedIn(guesser), "lookup", validToken, v4(13)).status()).isEqualTo(200);
        send(signedIn(guesser), "accept", WRONG_CODE, v4(14)).assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(account(guesser)).as("막힘이 끝난 뒤의 실패는 새 창을 연다")
                .isEqualTo(Map.of("failures", 1, "window_started_at", ts(NOW.plus(HOUR)),
                        "blocked_until", ts(NOW.plus(HOUR))));
        assertThat(audit(v4Net())).filteredOn(line -> line.startsWith("INVITE_BLOCK")).hasSize(1);
    }

    /** 창은 첫 실패부터 1시간이다. 1마이크로초 모자라면 같은 창이고, 1시간이 되는 순간의 실패는 새 창을 연다. */
    @Test
    void 한_시간_창은_첫_실패부터이고_한_시간이_되는_순간부터_새_창이다() throws Exception {
        User inWindow = user();
        User nextWindow = user();
        for (int i = 1; i <= 9; i++) {
            send(signedIn(inWindow), "lookup", WRONG_CODE, v4(i)).assertProblem(404, "Not Found", "NOT_FOUND");
            send(signedIn(nextWindow), "accept", WRONG_CODE, v4(100 + i)).assertProblem(404, "Not Found", "NOT_FOUND");
        }

        clock.stopAt(NOW.plus(HOUR).minus(MICRO));
        send(signedIn(inWindow), "lookup", WRONG_TOKEN, v4(10)).assertProblem(404, "Not Found", "NOT_FOUND");
        send(signedIn(inWindow), "lookup", validToken, v4(11)).assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(account(inWindow).get("blocked_until")).isEqualTo(ts(NOW.plus(HOUR).minus(MICRO).plus(HOUR)));

        clock.stopAt(NOW.plus(HOUR));
        send(signedIn(nextWindow), "accept", WRONG_TOKEN, v4(110)).assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(send(signedIn(nextWindow), "lookup", validToken, v4(111)).status()).isEqualTo(200);
        assertThat(account(nextWindow)).isEqualTo(Map.of("failures", 1, "window_started_at", ts(NOW.plus(HOUR))));
    }

    // ---------------------------------------------------------------- IP

    /**
     * 한 IP에서 로그인 없는 보기와 여러 계정의 참여로 30번 틀리면 서른 번째는 404이고 그때부터 1시간 그 IP는 누구든 429다. 다른 IP는
     * 그대로다. 로그인 없는 실패의 감사 기록은 이메일 칸이 비어 있다.
     */
    @Test
    void IP가_한_시간에_30번_틀리면_그_IP를_막고_다른_IP는_받는다() throws Exception {
        String ip = v4(200);
        List<User> guessers = List.of(user(), user());
        for (int i = 0; i < 30; i++) {
            Reply reply = i % 2 == 0
                    ? send(anonymous(), "lookup", WRONG_TOKEN, ip)
                    : send(signedIn(guessers.get(i / 2 % 2)), "accept", WRONG_CODE, ip);
            reply.assertProblem(404, "Not Found", "NOT_FOUND");
        }

        Reply blocked = send(anonymous(), "lookup", validToken, ip);
        blocked.assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(blocked.header("Retry-After")).isEqualTo("3600");
        User stranger = user();
        send(signedIn(stranger), "accept", validToken, ip).assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(send(anonymous(), "lookup", validToken, v4(201)).status()).isEqualTo(200);
        assertThat(send(signedIn(guessers.getFirst()), "accept", validToken, v4(202)).status())
                .as("계정은 8번만 틀렸다").isEqualTo(200);
        assertThat(ipRow(ip + "/32")).isEqualTo(Map.of("failures", 30, "window_started_at", ts(NOW),
                "blocked_until", ts(NOW.plus(HOUR))));
        assertThat(account(stranger)).as("막힌 요청은 세지 않는다").isEmpty();
        List<String> audit = audit(ip + "/32");
        assertThat(audit).filteredOn(line -> line.equals("INVITE_FAILURE TOKEN_NOT_FOUND none")).hasSize(15);
        assertThat(audit).filteredOn(line -> line.equals("INVITE_FAILURE CODE_NOT_FOUND hash")).hasSize(15);
        assertThat(audit).filteredOn(line -> line.startsWith("INVITE_BLOCK")).containsExactly("INVITE_BLOCK IP_LIMIT hash");
        assertThat(audit).hasSize(31);
    }

    /** IPv6는 앞 64비트가 같으면 한 IP로 센다. 다른 /64는 따로다. */
    @Test
    void IPv6는_64비트_대역으로_센다() throws Exception {
        String hex = Integer.toHexString(net);
        for (int i = 0; i < 30; i++) {
            String ip = "2001:db8:" + hex + ":1:" + Integer.toHexString(i * 2053) + "::" + Integer.toHexString(i + 1);
            send(anonymous(), "lookup", WRONG_TOKEN, ip).assertProblem(404, "Not Found", "NOT_FOUND");
        }

        send(anonymous(), "lookup", validToken, "2001:db8:" + hex + ":1:ffff:ffff:ffff:ffff")
                .assertProblem(429, "Too Many Requests", "TOO_MANY_REQUESTS");
        assertThat(send(anonymous(), "lookup", validToken, "2001:db8:" + hex + ":2::1").status()).isEqualTo(200);
        assertThat(ipRow("2001:db8:" + hex + ":1::/64")).containsEntry("failures", 30);
        assertThat(jdbc.queryForObject("select count(*) from invite_guess_ip where ip <<= cast(? as cidr)",
                Integer.class, v6Net())).as("/64마다 한 행").isEqualTo(1);
        assertThat(audit(v6Net())).filteredOn(line -> line.startsWith("INVITE_BLOCK"))
                .containsExactly("INVITE_BLOCK IP_LIMIT none");
    }

    /** 같은 IP의 실패가 동시에 와도 행을 잠그고 더하므로 빠지지 않는다. */
    @Test
    void 동시에_틀려도_횟수가_빠지지_않는다() throws Exception {
        String ip = v4(250);
        List<Callable<Integer>> guesses = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            guesses.add(() -> send(anonymous(), "lookup", WRONG_TOKEN, ip).status());
        }
        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            for (Future<Integer> status : pool.invokeAll(guesses)) {
                assertThat(status.get()).isEqualTo(404);
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(ipRow(ip + "/32")).containsEntry("failures", 12);
    }

    // ---------------------------------------------------------------- 도우미

    private Reply send(ServerClient as, String path, String body, String ip) throws Exception {
        return as.send("POST", "/api/v1/invites/" + path, body, "Content-Type", "application/json",
                "X-Forwarded-For", ip);
    }

    private String v4(int host) {
        return "198.19." + net + "." + host;
    }

    private String v4Net() {
        return "198.19." + net + ".0/24";
    }

    private String v6Net() {
        return "2001:db8:" + Integer.toHexString(net) + "::/48";
    }

    /** 감사 기록 한 줄을 "kind outcome hash|none"으로. 이 테스트의 대역에서 온 것만이다. */
    private List<String> audit(String range) {
        return jdbc.queryForList("""
                select kind || ' ' || outcome || ' ' || case when email_hash is null then 'none' else 'hash' end
                  from security_audit_event where kind like 'INVITE_%' and ip <<= cast(? as inet)
                """, String.class, range);
    }

    /** 계정의 실패 행. 막힌 적이 없으면 blocked_until을 빼고, 행이 없으면 비어 있다. */
    private Map<String, Object> account(User user) {
        return row("select window_started_at, failures, blocked_until from invite_guess_account where user_id = ?",
                user.getId());
    }

    private Map<String, Object> ipRow(String cidr) {
        return row("select window_started_at, failures, blocked_until from invite_guess_ip where ip = cast(? as cidr)",
                cidr);
    }

    private Map<String, Object> row(String sql, Object key) {
        List<Map<String, Object>> rows = jdbc.queryForList(sql, key);
        if (rows.isEmpty()) {
            return Map.of();
        }
        Map<String, Object> row = new HashMap<>(rows.getFirst());
        row.values().removeIf(Objects::isNull);
        return Map.copyOf(row);
    }

    private static Timestamp ts(Instant instant) {
        return Timestamp.from(instant);
    }

    private ServerClient anonymous() {
        return ServerClient.anonymous(port);
    }

    /** 서버 시계의 지금 발급한 토큰으로 부른다(토큰은 15분 간다). */
    private ServerClient signedIn(User user) {
        return ServerClient.signedIn(port, user.getId(), clock.instant());
    }

    private User user() {
        User user = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
        users.add(user.getId());
        return user;
    }
}
