package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 회원 탈퇴의 사전 검사(#502, F-018, P-110, M-05). 공유 장부는 2단계 전이라 ledger_member 행을 직접 넣는다.
 */
@AccessTest
class WithdrawalTest {

    /** 서울 2026-12-02 00:00. 마지막 취소 가능일은 2027-01-01이다. */
    private static final Instant NOW = Instant.parse("2026-12-01T15:00:00Z");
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
        Reply reply = anyone.send("POST", "/api/v1/auth/login", "{\"email\":\"" + EMAIL + "\",\"password\":\"" + password
                + "\"}", "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        return new Session(reply.header("Set-Cookie").split(";", 2)[0].substring(COOKIE.length() + 1),
                "Bearer " + reply.json().get("accessToken").asString());
    }
}
