package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.auth.WithdrawalService;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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

/**
 * 나가기·내보내기·소유권 넘기기(계약 3절 {@code POST /leave}, {@code DELETE /members/{userId}},
 * {@code POST /transfer-ownership}, #615). 나가기와 내보내기는 지난 구성원 기록({@code LEFT}·{@code REMOVED})을 남기고, 내보내진
 * 사람의 마지막 장부였으면 새 개인 장부를 만든다(F-831). 요청은 롤백되지 않으므로 테스트마다 새 사용자와 장부를 만든다.
 */
@LedgerApiTest
class LedgerExitAndTransferHttpTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");
    /** {@link Fixtures#user}가 만든 사용자의 비밀번호. */
    private static final String PASSWORD = "password1";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired WithdrawalService withdrawalService;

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

    // ---------------------------------------------------------------- 나가기

    @Test
    void 편집_가능과_보기_전용은_나가면_204이고_LEFT_기록이_남으며_다음_요청부터_NO_LONGER_MEMBER다() throws Exception {
        for (LedgerRole role : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            User leaver = joined(role);
            UUID own = fixtures.personalLedgerId(leaver);
            ServerClient client = signedIn(leaver);
            Instant before = now();

            Reply reply = leave(client);

            assertThat(reply.status()).as(role + ": " + reply.body()).isEqualTo(204);
            assertThat(reply.body()).isEmpty();
            assertThat(isMember(leaver)).isFalse();
            assertPastMember(leaver, "LEFT", before, now());
            client.get(members()).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
            assertThat(ledgersOf(leaver)).as("내 다른 장부는 그대로이고 새로 만들지 않는다").containsExactly(own);
        }
        assertThat(role(owner)).isEqualTo("OWNER");
    }

    @Test
    void 소유자는_나가면_409_OWNER_MUST_TRANSFER이고_그대로다() throws Exception {
        User member = joined(LedgerRole.MEMBER);
        User other = user();
        fixtures.addMember(fixtures.personalLedgerId(other), owner, LedgerRole.MEMBER);

        leave(asOwner).assertProblem(409, "Conflict", "OWNER_MUST_TRANSFER");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(member)).isEqualTo("MEMBER");
        assertThat(pastMembers()).isEmpty();
    }

    @Test
    void 마지막_장부에서_나가면_409_LAST_LEDGER이고_그대로다() throws Exception {
        for (LedgerRole role : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            User leaver = joined(role);
            onlyIn(leaver);
            // 전에 내보내진 장부의 지난 기록은 속한 장부로 세지 않는다.
            fixtures.endMembership(fixtures.personalLedgerId(user()), leaver, "REMOVED");

            leave(signedIn(leaver)).assertProblem(409, "Conflict", "LAST_LEDGER");

            assertThat(role(leaver)).isEqualTo(role.name());
            assertThat(ledgersOf(leaver)).containsExactly(ledgerId);
        }
        assertThat(pastMembers()).isEmpty();
    }

    @Test
    void 내보내졌다가_다시_들어와_나가면_지난_기록의_사유와_시각만_바뀐다() throws Exception {
        User returner = joined(LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, returner, "REMOVED");
        jdbc.update("update ledger_past_member set ended_at = ? where ledger_id = ? and user_id = ?",
                Timestamp.from(Instant.parse("2026-11-01T00:00:00Z")), ledgerId, returner.getId());
        fixtures.addMember(ledgerId, returner, LedgerRole.VIEWER);
        Instant before = now();

        assertThat(leave(signedIn(returner)).status()).isEqualTo(204);

        assertPastMember(returner, "LEFT", before, now());
        assertThat(pastMembers()).hasSize(1);
    }

    // ---------------------------------------------------------------- 내보내기

    @Test
    void 소유자가_내보내면_204이고_내보낸_시각의_REMOVED_기록이_남으며_그_사람의_거래는_남는다() throws Exception {
        User target = joined(LedgerRole.MEMBER);
        UUID own = fixtures.personalLedgerId(target);
        UUID bank = fixtures.account(owner, ledgerId, "은행", AccountType.BANK, 0, LocalDate.of(2026, 11, 1)).getId();
        UUID food = jdbc.queryForObject("select id from category where ledger_id = ? and kind = 'EXPENSE' limit 1",
                UUID.class, ledgerId);
        UUID tx = fixtures.storedExpense(target, ledgerId, bank, food, 12_300).getId();
        ServerClient asTarget = signedIn(target);
        Instant before = now();

        Reply reply = remove(asOwner, target.getId());

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(reply.body()).isEmpty();
        Instant after = now();
        assertThat(isMember(target)).isFalse();
        assertPastMember(target, "REMOVED", before, after);
        asTarget.get(members()).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        assertThat(ledgersOf(target)).as("다른 장부가 있으면 새로 만들지 않는다").containsExactly(own);
        assertThat(jdbc.queryForMap("select created_by, paid_by from transaction where id = ?", tx))
                .as("내보내진 사람이 적은 거래와 결제한 사람 값은 남는다(P-309)")
                .isEqualTo(Map.of("created_by", target.getId(), "paid_by", target.getId()));
        assertThat(asOwner.get(members()).json().get("items").valueStream().map(item -> item.get("id").asString()))
                .containsExactly(owner.getId().toString());
    }

    @Test
    void 보기_전용도_내보낼_수_있고_다시_내보내면_없는_사용자와_같은_404다() throws Exception {
        User viewer = joined(LedgerRole.VIEWER);

        assertThat(remove(asOwner, viewer.getId()).status()).isEqualTo(204);

        Reply again = remove(asOwner, viewer.getId());
        again.assertProblem(404, "Not Found", "NOT_FOUND");
        assertThat(again.json().get("detail")).isEqualTo(remove(asOwner, UUID.randomUUID()).json().get("detail"));
        assertThat(reason(viewer)).isEqualTo("REMOVED");
    }

    /** F-831: 내보내기 때문에 속한 장부가 하나도 없게 된 사람에게 "내 가계부"를 기본 카테고리와 함께 만든다. */
    @Test
    void 내보내진_사람의_마지막_장부였으면_내_가계부를_기본_카테고리와_함께_만든다() throws Exception {
        User target = joined(LedgerRole.VIEWER);
        onlyIn(target);
        ServerClient asTarget = signedIn(target);

        assertThat(remove(asOwner, target.getId()).status()).isEqualTo(204);

        List<UUID> ledgers = ledgersOf(target);
        assertThat(ledgers).hasSize(1).doesNotContain(ledgerId);
        UUID created = ledgers.getFirst();
        assertThat(jdbc.queryForMap("select name, timezone from ledger where id = ?", created))
                .isEqualTo(Map.of("name", "내 가계부", "timezone", "Asia/Seoul"));
        assertThat(jdbc.queryForList("select user_id from ledger_member where ledger_id = ?", UUID.class, created))
                .containsExactly(target.getId());
        assertThat(role(created, target)).isEqualTo("OWNER");
        Reply fresh = signedIn(user()).postJson("/api/v1/ledgers", "{\"name\":\"견줄 장부\"}");
        assertThat(fresh.status()).as(fresh.body()).isEqualTo(201);
        assertThat(categories(created)).as("장부 만들기(가입과 같다)의 기본 카테고리와 미분류")
                .hasSizeGreaterThan(2).isEqualTo(categories(UUID.fromString(fresh.json().get("id").asString())));
        assertPastMember(target, "REMOVED", NOW.minus(1, ChronoUnit.DAYS), now());

        Reply list = asTarget.get("/api/v1/ledgers");
        assertThat(list.status()).as(list.body()).isEqualTo(200);
        assertThat(list.json().get("items").valueStream().map(item -> item.get("id").asString()))
                .containsExactly(created.toString());
        asTarget.get(members()).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
    }

    @Test
    void 대상이_자신이면_409_INVALID_STATE이고_그대로다() throws Exception {
        joined(LedgerRole.MEMBER);

        remove(asOwner, owner.getId()).assertProblem(409, "Conflict", "INVALID_STATE");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(pastMembers()).isEmpty();
    }

    /**
     * 사용자 둘(서로 다른 장부의 구성원): 다른 장부에만 있는 사용자의 id는 경로의 장부 안에서 찾지 못해 없는 사용자와 같은
     * 404다(계약 3절, ADR 009 결정 2). 지난 구성원도 지금 구성원이 아니라 404다. 남의 장부 경로는 구성원이 아니라 404다.
     */
    @Test
    void 다른_장부의_사용자나_지난_구성원을_내보내려_하면_없는_사용자와_같은_404이고_그대로다() throws Exception {
        User otherOwner = user();
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        User otherMember = user();
        fixtures.addMember(otherLedger, otherMember, LedgerRole.MEMBER);
        User left = joined(LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, left, "LEFT");
        Reply missing = remove(asOwner, UUID.randomUUID());
        missing.assertProblem(404, "Not Found", "NOT_FOUND");

        for (User user : List.of(otherMember, otherOwner, left)) {
            Reply reply = remove(asOwner, user.getId());
            reply.assertProblem(404, "Not Found", "NOT_FOUND");
            assertThat(reply.json().get("detail")).isEqualTo(missing.json().get("detail"));
        }
        asOwner.send("DELETE", members() + "/not-a-uuid", null).assertProblem(404, "Not Found", "NOT_FOUND");
        asOwner.send("DELETE", members(otherLedger) + "/" + otherMember.getId(), null)
                .assertProblem(404, "Not Found", "NOT_FOUND");

        assertThat(role(otherLedger, otherMember)).isEqualTo("MEMBER");
        assertThat(role(otherLedger, otherOwner)).isEqualTo("OWNER");
        assertThat(jdbc.queryForList("select reason from ledger_past_member where user_id in (?, ?)", String.class,
                otherMember.getId(), otherOwner.getId())).isEmpty();
        assertThat(reason(left)).isEqualTo("LEFT");
    }

    // ---------------------------------------------------------------- 소유권 넘기기

    @Test
    void 편집_가능에게_넘기면_204이고_나는_편집_가능이_되며_새_소유자만_소유자_경로를_쓴다() throws Exception {
        User heir = joined(LedgerRole.MEMBER);
        ServerClient asHeir = signedIn(heir);

        Reply reply = transfer(asOwner, heir.getId());

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(reply.body()).isEmpty();
        assertThat(role(heir)).isEqualTo("OWNER");
        assertThat(role(owner)).isEqualTo("MEMBER");
        assertThat(jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ? and role = 'OWNER'",
                Long.class, ledgerId)).isEqualTo(1);
        transfer(asOwner, heir.getId()).assertProblem(403, "Forbidden", "FORBIDDEN");
        remove(asOwner, heir.getId()).assertProblem(403, "Forbidden", "FORBIDDEN");
        assertThat(asHeir.send("PUT", "/api/v1/ledgers/" + ledgerId, "{\"name\":\"넘겨받은장부\"}",
                "Content-Type", "application/json").status()).isEqualTo(200);
        // 앞 소유자는 이제 나갈 수 있지만 이 장부가 마지막 장부다.
        leave(asOwner).assertProblem(409, "Conflict", "LAST_LEDGER");
        assertThat(pastMembers()).isEmpty();
    }

    @Test
    void 받는_사람이_편집_가능이_아니면_409_INVALID_STATE이고_그대로다() throws Exception {
        User viewer = joined(LedgerRole.VIEWER);

        transfer(asOwner, viewer.getId()).assertProblem(409, "Conflict", "INVALID_STATE");
        transfer(asOwner, owner.getId()).assertProblem(409, "Conflict", "INVALID_STATE");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(viewer)).isEqualTo("VIEWER");
    }

    /**
     * 탈퇴 유예 중인 사람이 소유자가 되면 영구 삭제가 그 계정을 건너뛰어 삭제 기한을 넘긴다(#685). 그래서 넘기기를 409로 거절한다.
     * 유예는 날짜가 아니라 남아 있는 탈퇴 상태로 보므로, 마지막 취소 가능일이 지났어도 영구 삭제 전이면 거절한다. 로그인으로
     * 탈퇴를 취소한 뒤에는 넘길 수 있다.
     */
    @Test
    void 받는_사람이_탈퇴_유예_중이면_409_INVALID_STATE이고_그대로이며_탈퇴를_취소하면_넘길_수_있다() throws Exception {
        User heir = joined(LedgerRole.MEMBER);
        withdrawalService.withdraw(heir.getId(), PASSWORD);

        transfer(asOwner, heir.getId()).assertProblem(409, "Conflict", "INVALID_STATE");
        // 서울 2026-12-02 12:00. 마지막 취소 가능일(2026-12-01)이 어제다.
        jdbc.update("update users set withdrawal_last_day = ? where id = ?", LocalDate.of(2026, 12, 1), heir.getId());
        transfer(asOwner, heir.getId()).assertProblem(409, "Conflict", "INVALID_STATE");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(heir)).isEqualTo("MEMBER");

        Reply login = ServerClient.anonymous(port).send("POST", "/api/v1/auth/login",
                "{\"email\":\"" + heir.getEmail() + "\",\"password\":\"" + PASSWORD + "\"}",
                "Content-Type", "application/json", "X-Akkimpyo-Client", "web");
        assertThat(login.status()).as(login.body()).isEqualTo(200);
        assertThat(login.json().get("withdrawalCancelled").asBoolean()).isTrue();

        Reply reply = transfer(asOwner, heir.getId());

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(role(heir)).isEqualTo("OWNER");
        assertThat(role(owner)).isEqualTo("MEMBER");
    }

    /**
     * 받는 사람이 소유한 장부가 20개면 넘겨받을 수 없다(#753). 세는 것은 장부 만들기(#664)와 같다: 받는 사람이 소유자인 장부이고,
     * 구성원으로 들어간 장부(이 장부)는 세지 않는다. 넘기는 사람의 수는 보지 않는다(넘기면 줄어든다). 거절되면 역할도 초대도 그대로다.
     */
    @Test
    void 받는_사람이_소유한_장부가_20개면_409_LEDGER_LIMIT_REACHED이고_그대로이며_19개면_넘겨받는다() throws Exception {
        User heir = joined(LedgerRole.MEMBER);
        List<UUID> heirLedgers = ownLedgers(heir, 19);
        ownLedgers(owner, 19);
        assertThat(owned(heir)).as("가입의 장부를 더해").isEqualTo(20);
        assertThat(owned(owner)).isEqualTo(20);
        Reply invite = asOwner.postJson(ledger() + "/invites", "{\"role\":\"MEMBER\",\"expiresInDays\":7}");
        assertThat(invite.status()).as(invite.body()).isEqualTo(201);
        UUID inviteId = UUID.fromString(invite.json().get("id").asString());

        Reply full = transfer(asOwner, heir.getId()).assertProblem(409, "Conflict", "LEDGER_LIMIT_REACHED");

        assertThat(full.body()).doesNotContain(heir.getId().toString());
        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(heir)).isEqualTo("MEMBER");
        assertThat(endReason(inviteId)).as("초대가 끝나지 않는다").isNull();
        assertThat(owned(heir)).isEqualTo(20);

        disown(heir, heirLedgers.getFirst());
        Reply reply = transfer(asOwner, heir.getId());

        assertThat(reply.status()).as(reply.body()).isEqualTo(204);
        assertThat(role(heir)).isEqualTo("OWNER");
        assertThat(role(owner)).isEqualTo("MEMBER");
        assertThat(owned(heir)).isEqualTo(20);
        assertThat(owned(owner)).isEqualTo(19);
        assertThat(endReason(inviteId)).isEqualTo("OWNERSHIP_TRANSFERRED");
    }

    /** 받는 사람이 삭제했지만 영구 삭제 전인 장부도 센다(#753, #664 결정, #614). 살아 있는 장부는 19개여도 넘겨받을 수 없다. */
    @Test
    void 받는_사람의_살아_있는_장부_19개와_삭제된_1개면_409_LEDGER_LIMIT_REACHED이고_그대로다() throws Exception {
        User heir = joined(LedgerRole.MEMBER);
        UUID deleted = ownLedgers(heir, 19).getFirst();
        Reply delete = signedIn(heir).send("DELETE", "/api/v1/ledgers/" + deleted, null);
        assertThat(delete.status()).as(delete.body()).isEqualTo(204);
        assertThat(owned(heir)).as("가입의 장부와 삭제된 장부를 더해").isEqualTo(20);
        assertThat(jdbc.queryForObject("""
                select count(*) from ledger_member m join ledger l on l.id = m.ledger_id
                 where m.user_id = ? and m.role = 'OWNER' and l.deleted_at is null
                """, Long.class, heir.getId())).as("살아 있는 장부").isEqualTo(19);
        Reply invite = asOwner.postJson(ledger() + "/invites", "{\"role\":\"MEMBER\",\"expiresInDays\":7}");
        assertThat(invite.status()).as(invite.body()).isEqualTo(201);
        UUID inviteId = UUID.fromString(invite.json().get("id").asString());

        transfer(asOwner, heir.getId()).assertProblem(409, "Conflict", "LEDGER_LIMIT_REACHED");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(heir)).isEqualTo("MEMBER");
        assertThat(endReason(inviteId)).as("초대가 끝나지 않는다").isNull();
        assertThat(owned(heir)).isEqualTo(20);
    }

    /**
     * 장부 수는 다른 거절 사유를 모두 본 뒤에 본다(#753). 그래서 구성원이 아닌 사람의 장부 수는 응답에 드러나지 않고, 보기
     * 전용·탈퇴 유예인 사람도 장부 수와 무관하게 {@code INVALID_STATE}다.
     */
    @Test
    void 받는_사람의_장부가_20개여도_다른_거절_사유가_먼저다() throws Exception {
        User stranger = user();
        User removed = joined(LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, removed, "REMOVED");
        User viewer = joined(LedgerRole.VIEWER);
        User withdrawing = joined(LedgerRole.MEMBER);
        withdrawalService.withdraw(withdrawing.getId(), PASSWORD);
        User member = joined(LedgerRole.MEMBER);
        for (User full : List.of(stranger, removed, viewer, withdrawing, member)) {
            ownLedgers(full, 19);
            assertThat(owned(full)).isEqualTo(20);
        }

        transfer(asOwner, stranger.getId()).assertFieldErrors("userId:NOT_FOUND");
        transfer(asOwner, removed.getId()).assertFieldErrors("userId:NOT_FOUND");
        transfer(asOwner, viewer.getId()).assertProblem(409, "Conflict", "INVALID_STATE");
        transfer(asOwner, withdrawing.getId()).assertProblem(409, "Conflict", "INVALID_STATE");
        postTransfer(signedIn(member), "{\"userId\":\"" + viewer.getId() + "\"}")
                .assertProblem(403, "Forbidden", "FORBIDDEN");

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(viewer)).isEqualTo("VIEWER");
        assertThat(role(withdrawing)).isEqualTo("MEMBER");
        assertThat(role(member)).isEqualTo("MEMBER");
    }

    /**
     * 받는 사람은 본문의 값이라 이 장부의 구성원에서 찾지 못하면 404가 아니라 {@code userId}의 {@code NOT_FOUND}다(계약 3절).
     * 사용자 둘(서로 다른 장부의 구성원)과 지난 구성원으로 본다.
     */
    @Test
    void 받는_사람이_다른_장부의_사용자나_지난_구성원이면_400_NOT_FOUND이고_그대로다() throws Exception {
        User otherOwner = user();
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        User otherMember = user();
        fixtures.addMember(otherLedger, otherMember, LedgerRole.MEMBER);
        User removed = joined(LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, removed, "REMOVED");

        for (UUID userId : List.of(otherMember.getId(), otherOwner.getId(), removed.getId(), UUID.randomUUID())) {
            transfer(asOwner, userId).assertFieldErrors("userId:NOT_FOUND");
        }

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(otherLedger, otherMember)).isEqualTo("MEMBER");
        assertThat(role(otherLedger, otherOwner)).isEqualTo("OWNER");
    }

    @ParameterizedTest
    @MethodSource
    void 받는_사람의_값이_틀리면_400이고_그대로다(String body, String expected) throws Exception {
        User member = joined(LedgerRole.MEMBER);

        postTransfer(asOwner, body).assertFieldErrors(expected);

        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(member)).isEqualTo("MEMBER");
    }

    static Stream<Arguments> 받는_사람의_값이_틀리면_400이고_그대로다() {
        return Stream.of(
                argumentSet("빠짐", "{}", "userId:REQUIRED"),
                argumentSet("null", "{\"userId\":null}", "userId:REQUIRED"),
                argumentSet("uuid가 아닌 글자", "{\"userId\":\"x\"}", "userId:INVALID_FORMAT"),
                argumentSet("빈 글자", "{\"userId\":\"\"}", "userId:INVALID_FORMAT"),
                argumentSet("글자가 아닌 값", "{\"userId\":1}", "userId:INVALID_FORMAT"));
    }

    @Test
    void 읽을_수_없는_본문은_400이다() throws Exception {
        joined(LedgerRole.MEMBER);

        postTransfer(asOwner, "{").assertProblem(400, "Bad Request", "MALFORMED_REQUEST");

        assertThat(role(owner)).isEqualTo("OWNER");
    }

    // ---------------------------------------------------------------- 권한

    @Test
    void 소유자가_아닌_구성원은_내보내기와_넘기기가_본문이_맞든_틀리든_403이고_그대로다() throws Exception {
        User target = joined(LedgerRole.MEMBER);
        for (LedgerRole asker : List.of(LedgerRole.MEMBER, LedgerRole.VIEWER)) {
            ServerClient client = signedIn(joined(asker));
            remove(client, target.getId()).assertProblem(403, "Forbidden", "FORBIDDEN");
            remove(client, owner.getId()).assertProblem(403, "Forbidden", "FORBIDDEN");
            for (String body : List.of("{\"userId\":\"" + target.getId() + "\"}", "{", "{}")) {
                postTransfer(client, body).assertProblem(403, "Forbidden", "FORBIDDEN");
            }
        }
        assertThat(role(owner)).isEqualTo("OWNER");
        assertThat(role(target)).isEqualTo("MEMBER");
        assertThat(pastMembers()).isEmpty();
    }

    @Test
    void 구성원이_아니거나_없는_장부면_404이고_로그인하지_않으면_401이다() throws Exception {
        User member = joined(LedgerRole.MEMBER);
        ServerClient outsider = signedIn(user());
        String missingLedger = "/api/v1/ledgers/" + UUID.randomUUID();

        leave(outsider).assertProblem(404, "Not Found", "NOT_FOUND");
        remove(outsider, member.getId()).assertProblem(404, "Not Found", "NOT_FOUND");
        postTransfer(outsider, "{").assertProblem(404, "Not Found", "NOT_FOUND");
        asOwner.send("POST", missingLedger + "/leave", null).assertProblem(404, "Not Found", "NOT_FOUND");
        ServerClient.anonymous(port).send("POST", ledger() + "/leave", null)
                .assertProblem(401, "Unauthorized", "UNAUTHENTICATED");
        assertThat(role(member)).isEqualTo("MEMBER");
    }

    // ---------------------------------------------------------------- 도우미

    private void assertPastMember(User user, String reason, Instant from, Instant to) {
        Map<String, Object> row = jdbc.queryForMap(
                "select reason, ended_at from ledger_past_member where ledger_id = ? and user_id = ?",
                ledgerId, user.getId());
        assertThat(row.get("reason")).isEqualTo(reason);
        assertThat(((Timestamp) row.get("ended_at")).toInstant()).as("끝난 시각은 요청을 처리한 때다").isBetween(from, to);
    }

    private Reply leave(ServerClient as) throws Exception {
        return as.send("POST", ledger() + "/leave", null);
    }

    private Reply remove(ServerClient as, UUID userId) throws Exception {
        return as.send("DELETE", members() + "/" + userId, null);
    }

    private Reply transfer(ServerClient as, UUID userId) throws Exception {
        return postTransfer(as, "{\"userId\":\"" + userId + "\"}");
    }

    private Reply postTransfer(ServerClient as, String body) throws Exception {
        return as.postJson(ledger() + "/transfer-ownership", body);
    }

    private String ledger() {
        return "/api/v1/ledgers/" + ledgerId;
    }

    private String members() {
        return members(ledgerId);
    }

    private static String members(UUID ledgerId) {
        return "/api/v1/ledgers/" + ledgerId + "/members";
    }

    /** 이 장부 말고 속한 장부(가입 때 만든 개인 장부)에서 뺀다. 그 장부는 구성원 없이 남는다. */
    private void onlyIn(User user) {
        jdbc.update("delete from ledger_member where user_id = ? and ledger_id <> ?", user.getId(), ledgerId);
    }

    private List<UUID> ledgersOf(User user) {
        return jdbc.queryForList("select ledger_id from ledger_member where user_id = ?", UUID.class, user.getId());
    }

    private boolean isMember(User user) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "select exists (select 1 from ledger_member where ledger_id = ? and user_id = ?)", Boolean.class,
                ledgerId, user.getId()));
    }

    private List<Map<String, Object>> pastMembers() {
        return jdbc.queryForList("select user_id, reason from ledger_past_member where ledger_id = ?", ledgerId);
    }

    private String reason(User user) {
        return jdbc.queryForObject("select reason from ledger_past_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, user.getId());
    }

    private List<Map<String, Object>> categories(UUID ledger) {
        return jdbc.queryForList("""
                select c.kind, c.name, p.name as parent_name, c.system
                  from category c left join category p on p.id = c.parent_id
                 where c.ledger_id = ?
                 order by c.kind, c.name, p.name nulls first
                """, ledger);
    }

    private String role(User user) {
        return role(ledgerId, user);
    }

    /** 그 사용자가 소유자인 장부를 카테고리 없이 {@code count}개 더 넣는다. */
    private List<UUID> ownLedgers(User user, int count) {
        List<UUID> ledgers = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            UUID ledger = UUID.randomUUID();
            jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, ?, 'Asia/Seoul', now())",
                    ledger, "소유" + i);
            jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) "
                    + "values (?, ?, ?, 'OWNER', now())", UUID.randomUUID(), ledger, user.getId());
            ledgers.add(ledger);
        }
        return ledgers;
    }

    /** {@link #ownLedgers}로 넣은 장부 하나를 지운다. */
    private void disown(User user, UUID ledger) {
        jdbc.update("delete from ledger_member where ledger_id = ? and user_id = ?", ledger, user.getId());
        jdbc.update("delete from ledger where id = ?", ledger);
    }

    /** 그 사용자가 소유자인 장부 수. */
    private long owned(User user) {
        return jdbc.queryForObject("select count(*) from ledger_member where user_id = ? and role = 'OWNER'",
                Long.class, user.getId());
    }

    /** 끝나지 않은 초대면 null이다. */
    private String endReason(UUID inviteId) {
        return jdbc.queryForObject("select end_reason from ledger_invite where id = ?", String.class, inviteId);
    }

    private String role(UUID ledger, User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?", String.class,
                ledger, user.getId());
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

    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
