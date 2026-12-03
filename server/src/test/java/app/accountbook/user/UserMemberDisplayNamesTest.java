package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * 거래 응답의 사람 값에 붙이는 이름(#14). 그 장부의 지금 구성원과 지난 구성원 기록(나감·내보내짐, #696)에 있는 사람의 것을 준다.
 * 부르는 사람이 구성원인지는 지금 구성원으로만 본다.
 */
@IntegrationTest
class UserMemberDisplayNamesTest {

    @Autowired UserService userService;
    @Autowired Fixtures fixtures;

    @Test
    void 장부의_구성원_이름만_한_번에_준다() {
        User owner = fixtures.user("owner@example.com");
        User member = fixtures.user("member@example.com");
        User stranger = fixtures.user("stranger@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);

        assertThat(userService.memberDisplayNames(member.getId(), ledgerId))
                .isEqualTo(Map.of(owner.getId(), "owner", member.getId(), "member"));
        assertThatThrownBy(() -> userService.memberDisplayNames(stranger.getId(), ledgerId))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> userService.memberDisplayNames(owner.getId(), UUID.randomUUID()))
                .as("없는 장부도 같은 예외다").isInstanceOf(NotLedgerMemberException.class);
    }

    /**
     * 나간 사람(LEFT)과 내보내진 사람(REMOVED)의 이름도 준다(#696 정한 것 1). 다른 사용자의 장부에만 지난 기록이 있는 사람은
     * 나오지 않는다(사용자 둘). 다시 들어온 사람은 지금 구성원이자 지난 구성원이지만 한 번 나온다.
     */
    @Test
    void 그_장부의_지난_구성원_이름도_주고_다른_장부의_지난_구성원은_주지_않는다() {
        User owner = fixtures.user("owner@example.com");
        User leaver = fixtures.user("leaver@example.com");
        User removed = fixtures.user("removed@example.com");
        User returned = fixtures.user("returned@example.com");
        User otherOwner = fixtures.user("other@example.com");
        User othersPast = fixtures.user("otherspast@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        for (User user : List.of(leaver, removed, returned)) {
            fixtures.addMember(ledgerId, user, LedgerRole.MEMBER);
        }
        fixtures.endMembership(ledgerId, leaver, "LEFT");
        fixtures.endMembership(ledgerId, removed, "REMOVED");
        fixtures.endMembership(ledgerId, returned, "LEFT");
        fixtures.addMember(ledgerId, returned, LedgerRole.VIEWER);
        fixtures.addMember(otherLedger, othersPast, LedgerRole.MEMBER);
        fixtures.endMembership(otherLedger, othersPast, "REMOVED");

        assertThat(userService.memberDisplayNames(owner.getId(), ledgerId)).isEqualTo(Map.of(
                owner.getId(), "owner", leaver.getId(), "leaver", removed.getId(), "removed",
                returned.getId(), "returned"));
        assertThat(userService.memberDisplayNames(otherOwner.getId(), otherLedger)).isEqualTo(Map.of(
                otherOwner.getId(), "other", othersPast.getId(), "otherspast"));
    }

    /** 이름에 지난 구성원이 나와도 부르는 사람의 판정은 지금 구성원으로만 한다(#696). 나간 사람과 내보내진 사람은 거부한다. */
    @Test
    void 지난_구성원이_부르면_구성원이_아니다() {
        User owner = fixtures.user("owner@example.com");
        User leaver = fixtures.user("leaver@example.com");
        User removed = fixtures.user("removed@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, leaver, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, removed, LedgerRole.VIEWER);
        fixtures.endMembership(ledgerId, leaver, "LEFT");
        fixtures.endMembership(ledgerId, removed, "REMOVED");

        for (User past : List.of(leaver, removed)) {
            assertThatThrownBy(() -> userService.memberDisplayNames(past.getId(), ledgerId))
                    .isInstanceOf(NotLedgerMemberException.class);
        }
    }
}
