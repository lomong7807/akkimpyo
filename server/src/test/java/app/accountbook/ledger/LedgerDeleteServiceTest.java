package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import app.accountbook.common.InvalidStateException;
import app.accountbook.common.LastLedgerException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 장부 삭제와 복구(#614, ADR 009 결정 4, 계약 3절). 삭제는 삭제 시각만 쓰고 구성원 행은 남긴다. 살아 있는 마지막 장부는
 * 삭제할 수 없고(P-307), 다른 살아 있는 장부가 없는 구성원에게는 {@code 내 가계부}가 생기며(F-831), 열린 초대는 끝난다(#686).
 * 나가기·내보내기도 삭제된 장부를 남은 장부로 세지 않는다.
 */
@IntegrationTest
class LedgerDeleteServiceTest {

    @Autowired LedgerService ledgerService;
    @Autowired LedgerInviteService inviteService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    User owner;
    User member;
    UUID personal;
    UUID memberPersonal;
    UUID trip;

    @BeforeEach
    void setUp() {
        owner = fixtures.user("owner@example.com");
        member = fixtures.user("member@example.com");
        personal = fixtures.personalLedgerId(owner);
        memberPersonal = fixtures.personalLedgerId(member);
        trip = ledgerService.create(owner.getId(), "여행").id();
        fixtures.addMember(trip, member, LedgerRole.MEMBER);
    }

    @Test
    void 삭제하면_구성원은_남고_살아_있는_목록에서_빠지며_삭제_목록은_소유자에게만_보인다() {
        ledgerService.delete(owner.getId(), trip);

        assertThat(jdbc.queryForObject("select deleted_at is not null from ledger where id = ?", Boolean.class, trip))
                .isTrue();
        assertThat(jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ?", Long.class, trip))
                .as("구성원 행은 남는다").isEqualTo(2);
        assertThat(ledgerService.list(owner.getId(), false)).extracting(LedgerSummary::id).containsExactly(personal);
        assertThat(ledgerService.list(owner.getId(), true)).singleElement().satisfies(deleted -> {
            assertThat(deleted.id()).isEqualTo(trip);
            assertThat(deleted.role()).isEqualTo(LedgerRole.OWNER);
            assertThat(deleted.memberCount()).isEqualTo(2);
            assertThat(deleted.deletedAt()).isNotNull();
        });
        assertThat(ledgerService.list(member.getId(), true)).as("소유하지 않은 삭제된 장부는 보이지 않는다").isEmpty();
        assertThat(ledgerService.list(member.getId(), false)).extracting(LedgerSummary::id)
                .containsExactly(memberPersonal);
        assertThat(ledgerService.memberships(member.getId())).extracting(LedgerMembership::ledgerId)
                .as("/me의 ledgers").containsExactly(memberPersonal);
        assertThatThrownBy(() -> ledgerService.delete(owner.getId(), trip)).as("이미 삭제됨")
                .isInstanceOf(InvalidStateException.class);
    }

    @Test
    void 살아_있는_마지막_장부는_삭제할_수_없고_삭제된_장부는_남은_장부로_세지_않는다() {
        User solo = fixtures.user("solo@example.com");
        assertThatThrownBy(() -> ledgerService.delete(solo.getId(), fixtures.personalLedgerId(solo)))
                .isInstanceOf(LastLedgerException.class);

        ledgerService.delete(owner.getId(), trip);

        assertThatThrownBy(() -> ledgerService.delete(owner.getId(), personal))
                .as("남은 것은 삭제된 장부뿐").isInstanceOf(LastLedgerException.class);
        assertThat(ledgerService.list(owner.getId(), false)).extracting(LedgerSummary::id).containsExactly(personal);
    }

    @Test
    void 다른_살아_있는_장부가_없는_구성원에게는_같은_트랜잭션에서_내_가계부가_생긴다() {
        User viewer = fixtures.user("viewer@example.com");
        fixtures.addMember(trip, viewer, LedgerRole.VIEWER);
        ledgerService.delete(member.getId(), memberPersonal);

        ledgerService.delete(owner.getId(), trip);

        assertThat(ledgerService.list(member.getId(), false))
                .extracting(LedgerSummary::name, LedgerSummary::role, LedgerSummary::memberCount)
                .as("F-831").containsExactly(tuple(Ledger.PERSONAL_LEDGER_NAME, LedgerRole.OWNER, 1L));
        assertThat(ledgerService.list(viewer.getId(), false)).extracting(LedgerSummary::id)
                .as("자기 장부가 남은 사람은 그대로").containsExactly(fixtures.personalLedgerId(viewer));
        assertThat(ledgerService.list(owner.getId(), false)).extracting(LedgerSummary::id).containsExactly(personal);
    }

    @Test
    void 삭제하면_열린_초대가_끝나고_복구해도_끝난_채다() {
        UUID invite = inviteService.create(owner.getId(), trip, LedgerRole.MEMBER, 7).getId();

        ledgerService.delete(owner.getId(), trip);

        assertThat(jdbc.queryForMap("select ended_at is not null as ended, end_reason from ledger_invite where id = ?",
                invite)).isEqualTo(Map.of("ended", true, "end_reason", "LEDGER_DELETED"));
        ledgerService.restore(owner.getId(), trip);
        assertThatThrownBy(() -> inviteService.cancel(owner.getId(), trip, invite))
                .as("끝난 초대는 취소할 수 없다(409)").isInstanceOf(InvalidStateException.class);
        assertThat(inviteService.list(owner.getId(), trip)).as("복구해도 초대는 되살아나지 않는다")
                .extracting(LedgerInvite::getId).doesNotContain(invite);
        assertThat(jdbc.queryForObject("select end_reason from ledger_invite where id = ?", String.class, invite))
                .isEqualTo("LEDGER_DELETED");
    }

    @Test
    void 복구는_소유자만이고_삭제되지_않은_장부는_INVALID_STATE이며_구성원이_그대로_돌아온다() {
        assertThatThrownBy(() -> ledgerService.restore(owner.getId(), trip)).isInstanceOf(InvalidStateException.class);
        ledgerService.delete(owner.getId(), trip);
        User stranger = fixtures.user("stranger@example.com");

        assertThatThrownBy(() -> ledgerService.restore(member.getId(), trip))
                .isInstanceOf(NotLedgerOwnerException.class);
        assertThatThrownBy(() -> ledgerService.restore(stranger.getId(), trip))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerService.delete(stranger.getId(), trip))
                .isInstanceOf(NotLedgerMemberException.class);

        LedgerSummary restored = ledgerService.restore(owner.getId(), trip);

        assertThat(restored).isEqualTo(new LedgerSummary(trip, "여행", LedgerRole.OWNER, 2, null));
        assertThat(ledgerService.list(member.getId(), false)).extracting(LedgerSummary::id)
                .containsExactlyInAnyOrder(memberPersonal, trip);
        assertThat(ledgerService.list(owner.getId(), true)).isEmpty();
    }

    @Test
    void 나가기와_내보내기는_삭제된_장부를_남은_장부로_세지_않는다() {
        ledgerService.delete(member.getId(), memberPersonal);

        assertThatThrownBy(() -> ledgerService.leave(member.getId(), trip))
                .as("남은 것은 삭제된 장부뿐").isInstanceOf(LastLedgerException.class);

        ledgerService.remove(owner.getId(), trip, member.getId());

        assertThat(ledgerService.list(member.getId(), false))
                .extracting(LedgerSummary::name, LedgerSummary::role)
                .as("F-831").containsExactly(tuple(Ledger.PERSONAL_LEDGER_NAME, LedgerRole.OWNER));
        assertThat(ledgerService.list(member.getId(), true)).extracting(LedgerSummary::id)
                .as("내가 소유한 삭제된 장부는 남는다").containsExactly(memberPersonal);
    }
}
