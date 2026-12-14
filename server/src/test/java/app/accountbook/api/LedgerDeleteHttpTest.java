package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * 장부 삭제와 복구(계약 3절 {@code DELETE} 장부 자신, {@code POST /restore}, #614, ADR 009 결정 3·4). 삭제된 장부의 지금
 * 구성원은 복구 말고 모든 장부 경로에서 403 {@code NO_LONGER_MEMBER}이고, 구성원이 아닌 사람은 삭제된 장부여도 404다. 복구는
 * 삭제된 장부에서도 통과하지만 소유자만이다. 요청은 롤백되지 않으므로 테스트마다 새 사용자와 장부를 만든다.
 */
@LedgerApiTest
class LedgerDeleteHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");
    private static final String SERVER_TIME = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;

    private User owner;
    private User member;
    private User stranger;
    private UUID personal;
    private UUID trip;
    private ServerClient asOwner;
    private ServerClient asMember;
    private ServerClient asStranger;

    @BeforeEach
    void setUp() throws Exception {
        clock.stopAt(NOW);
        owner = user();
        member = user();
        stranger = user();
        personal = fixtures.personalLedgerId(owner);
        asOwner = signedIn(owner);
        asMember = signedIn(member);
        asStranger = signedIn(stranger);
        Reply created = asOwner.postJson("/api/v1/ledgers", "{\"name\":\"여행\"}");
        assertThat(created.status()).as(created.body()).isEqualTo(201);
        trip = UUID.fromString(created.json().get("id").asString());
        fixtures.addMember(trip, member, LedgerRole.MEMBER);
    }

    @Test
    void 삭제하면_204이고_구성원은_복구_말고_NO_LONGER_MEMBER_구성원이_아니면_404다() throws Exception {
        Reply deleted = asOwner.send("DELETE", ledger(trip), null);

        assertThat(deleted.status()).as(deleted.body()).isEqualTo(204);
        assertThat(deleted.body()).isEmpty();
        for (ServerClient client : new ServerClient[] {asOwner, asMember}) {
            client.get(ledger(trip) + "/members").assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
            client.get(ledger(trip) + "/accounts").assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
            client.send("POST", ledger(trip) + "/leave", null).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        }
        asOwner.send("PUT", ledger(trip), "{\"name\":\"x\"}", "Content-Type", "application/json")
                .assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        asOwner.send("DELETE", ledger(trip), null).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        // 복구는 삭제된 장부에서도 통과하지만 소유자만이다.
        asMember.send("POST", ledger(trip) + "/restore", null).assertProblem(403, "Forbidden", "FORBIDDEN");

        // 구성원이 아닌 사람에게는 삭제된 장부도 없는 장부와 같다.
        asStranger.get(ledger(trip) + "/members").assertProblem(404, "Not Found", "NOT_FOUND");
        asStranger.send("POST", ledger(trip) + "/restore", null).assertProblem(404, "Not Found", "NOT_FOUND");
        asStranger.send("DELETE", ledger(trip), null).assertProblem(404, "Not Found", "NOT_FOUND");
    }

    @Test
    void 삭제된_장부는_목록과_me에서_빠지고_deleted_true는_소유자에게만_삭제_시각과_영구_삭제_시각을_준다() throws Exception {
        assertThat(asOwner.send("DELETE", ledger(trip), null).status()).isEqualTo(204);

        assertThat(ids(asOwner.get("/api/v1/ledgers"))).containsExactly(personal.toString());
        assertThat(asMember.get("/api/v1/ledgers").body()).doesNotContain(trip.toString());
        assertThat(asMember.get("/api/v1/me").body()).as("/me의 ledgers").doesNotContain(trip.toString());
        assertThat(asOwner.get("/api/v1/me").body()).doesNotContain(trip.toString());
        assertThat(ids(asMember.get("/api/v1/ledgers?deleted=true"))).as("소유하지 않은 삭제된 장부").isEmpty();

        Reply deleted = asOwner.get("/api/v1/ledgers?deleted=true");
        assertThat(deleted.status()).isEqualTo(200);
        assertThat(deleted.json().get("items").valueStream().toList()).singleElement().satisfies(item -> {
            assertThat(item.get("id").asString()).isEqualTo(trip.toString());
            assertThat(item.get("name").asString()).isEqualTo("여행");
            assertThat(item.get("role").asString()).isEqualTo("OWNER");
            assertThat(item.get("memberCount").asLong()).isEqualTo(2);
            String deletedAt = item.get("deletedAt").asString();
            String purgeAt = item.get("purgeAt").asString();
            assertThat(deletedAt).matches(SERVER_TIME);
            assertThat(purgeAt).matches(SERVER_TIME);
            assertThat(Duration.between(Instant.parse(deletedAt), Instant.parse(purgeAt))).isEqualTo(Duration.ofDays(30));
        });
    }

    @Test
    void 소유자가_복구하면_200이고_구성원이_그대로_돌아오며_삭제되지_않은_장부는_409_INVALID_STATE다() throws Exception {
        asOwner.send("POST", ledger(trip) + "/restore", null).assertProblem(409, "Conflict", "INVALID_STATE");
        assertThat(asOwner.send("DELETE", ledger(trip), null).status()).isEqualTo(204);

        Reply restored = asOwner.send("POST", ledger(trip) + "/restore", null);

        assertThat(restored.status()).as(restored.body()).isEqualTo(200);
        assertThat(restored.json().get("id").asString()).isEqualTo(trip.toString());
        assertThat(restored.json().get("role").asString()).isEqualTo("OWNER");
        assertThat(restored.json().get("memberCount").asLong()).isEqualTo(2);
        assertThat(restored.json().get("deletedAt").isNull()).isTrue();
        assertThat(restored.json().get("purgeAt").isNull()).isTrue();
        assertThat(asMember.get(ledger(trip) + "/members").status()).isEqualTo(200);
        assertThat(ids(asMember.get("/api/v1/ledgers"))).contains(trip.toString());
        assertThat(ids(asOwner.get("/api/v1/ledgers?deleted=true"))).isEmpty();
    }

    @Test
    void 살아_있는_마지막_장부를_삭제하면_409_LAST_LEDGER이고_그대로다() throws Exception {
        assertThat(asOwner.send("DELETE", ledger(trip), null).status()).isEqualTo(204);

        asOwner.send("DELETE", ledger(personal), null).assertProblem(409, "Conflict", "LAST_LEDGER");

        assertThat(ids(asOwner.get("/api/v1/ledgers"))).containsExactly(personal.toString());
    }

    /** #686: 삭제는 같은 잠금 안에서 열린 초대를 끝낸다. 복구해도 끝난 초대는 그대로라 취소는 409다. */
    @Test
    void 삭제하면_열린_초대가_끝나고_복구한_뒤_그_초대를_취소하면_409_INVALID_STATE다() throws Exception {
        Reply invite = asOwner.postJson(ledger(trip) + "/invites", "{\"role\":\"MEMBER\",\"expiresInDays\":7}");
        assertThat(invite.status()).as(invite.body()).isEqualTo(201);
        String cancel = ledger(trip) + "/invites/" + invite.json().get("id").asString() + "/cancel";

        assertThat(asOwner.send("DELETE", ledger(trip), null).status()).isEqualTo(204);
        asOwner.send("POST", cancel, null).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        assertThat(asOwner.send("POST", ledger(trip) + "/restore", null).status()).isEqualTo(200);

        asOwner.send("POST", cancel, null).assertProblem(409, "Conflict", "INVALID_STATE");
        assertThat(ids(asOwner.get(ledger(trip) + "/invites"))).as("복구해도 되살아나지 않는다").isEmpty();
    }

    private static String ledger(UUID ledgerId) {
        return "/api/v1/ledgers/" + ledgerId;
    }

    private static List<String> ids(Reply reply) {
        assertThat(reply.status()).as(reply.body()).isEqualTo(200);
        return reply.json().get("items").valueStream().map(item -> item.get("id").asString()).toList();
    }

    private ServerClient signedIn(User user) {
        return ServerClient.signedIn(port, user.getId(), NOW);
    }

    private User user() {
        return fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
    }
}
