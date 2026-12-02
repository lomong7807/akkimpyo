package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import jakarta.persistence.EntityManager;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@IntegrationTest
class LedgerAccessTest {

    @Autowired LedgerAccess ledgerAccess;
    @Autowired Fixtures fixtures;
    @Autowired EntityManager entityManager;

    @Test
    void requireMember_rejectsOutsider() {
        User owner = fixtures.user("owner@example.com");
        User outsider = fixtures.user("outsider@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);

        assertThatCode(() -> ledgerAccess.requireMember(owner.getId(), ledgerId)).doesNotThrowAnyException();
        assertThatThrownBy(() -> ledgerAccess.requireMember(outsider.getId(), ledgerId))
                .isInstanceOf(NotLedgerMemberException.class);
        // 존재하지 않는 장부도 같은 예외다. 장부가 있는지 드러내지 않는다.
        assertThatThrownBy(() -> ledgerAccess.requireMember(owner.getId(), UUID.randomUUID()))
                .isInstanceOf(NotLedgerMemberException.class);
    }

    @Test
    void requireMemberZone_givesZoneOnlyToMembers() {
        User owner = fixtures.user("owner@example.com");
        User member = fixtures.user("member@example.com");
        User outsider = fixtures.user("outsider@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);

        assertThat(ledgerAccess.requireMemberZone(owner.getId(), ledgerId)).isEqualTo(ZoneId.of("Asia/Seoul"));
        assertThat(ledgerAccess.requireMemberZone(member.getId(), ledgerId)).isEqualTo(ZoneId.of("Asia/Seoul"));
        assertThatThrownBy(() -> ledgerAccess.requireMemberZone(outsider.getId(), ledgerId))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerAccess.requireMemberZone(owner.getId(), UUID.randomUUID()))
                .isInstanceOf(NotLedgerMemberException.class);
    }

    @Test
    void requireOwner_rejectsMember() {
        User owner = fixtures.user("owner@example.com");
        User member = fixtures.user("member@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);

        assertThatCode(() -> ledgerAccess.requireOwner(owner.getId(), ledgerId)).doesNotThrowAnyException();
        assertThatCode(() -> ledgerAccess.requireMember(member.getId(), ledgerId)).doesNotThrowAnyException();
        assertThatThrownBy(() -> ledgerAccess.requireOwner(member.getId(), ledgerId))
                .isInstanceOf(NotLedgerOwnerException.class);
    }
    /**
     * 장부 경로의 인터셉터가 요청마다 부른다(#11, #612). 지금 구성원이면 역할이고, 아니면 그 장부의 지난 구성원 기록이 있는지다.
     * 장부가 없으면 둘 다 없다. 어느 쪽이든 문장 하나다(dba 결정, ADR 009 결정 2).
     */
    @Test
    void standing_readsRoleOrPastMemberInOneStatement() {
        User owner = fixtures.user("owner@example.com");
        User member = fixtures.user("member@example.com");
        User viewer = fixtures.user("viewer@example.com");
        User outsider = fixtures.user("outsider@example.com");
        User former = fixtures.user("former@example.com");
        User rejoined = fixtures.user("rejoined@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);
        fixtures.addMember(ledgerId, former, LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, former, "LEFT");
        fixtures.addMember(ledgerId, rejoined, LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, rejoined, "REMOVED");
        fixtures.addMember(ledgerId, rejoined, LedgerRole.VIEWER);

        assertThat(standing(owner.getId(), ledgerId)).isEqualTo(member(LedgerRole.OWNER));
        assertThat(standing(member.getId(), ledgerId)).isEqualTo(member(LedgerRole.MEMBER));
        assertThat(standing(viewer.getId(), ledgerId)).isEqualTo(member(LedgerRole.VIEWER));
        assertThat(standing(outsider.getId(), ledgerId)).as("구성원이 아니다").isEqualTo(LedgerStanding.NONE);
        assertThat(standing(former.getId(), ledgerId)).as("지난 구성원")
                .isEqualTo(new LedgerStanding(Optional.empty(), true, false));
        assertThat(standing(rejoined.getId(), ledgerId)).as("다시 참여했으면 지금 역할이 먼저다")
                .isEqualTo(member(LedgerRole.VIEWER));
        assertThat(standing(owner.getId(), UUID.randomUUID())).as("장부가 없다").isEqualTo(LedgerStanding.NONE);
        // 다른 장부의 역할과 지난 기록이 섞이지 않는다(사용자 둘, 서로 다른 장부). outsider는 자기 장부의 OWNER이고,
        // former는 outsider의 장부와 무관하다.
        UUID outsiderLedger = fixtures.personalLedgerId(outsider);
        assertThat(standing(outsider.getId(), outsiderLedger)).isEqualTo(member(LedgerRole.OWNER));
        assertThat(standing(former.getId(), outsiderLedger)).isEqualTo(LedgerStanding.NONE);
    }

    private static LedgerStanding member(LedgerRole role) {
        return new LedgerStanding(Optional.of(role), false, false);
    }

    /** 처지를 읽고, 그 조회가 문장 하나인지 같이 본다. */
    private LedgerStanding standing(UUID actorId, UUID ledgerId) {
        assertThat(statements(() -> ledgerAccess.standing(actorId, ledgerId))).as("문장 수").isOne();
        return ledgerAccess.standing(actorId, ledgerId);
    }

    /** 요청 하나가 DB에 보낸 문장 수. 통계는 이 동안만 켠다. */
    private long statements(Supplier<LedgerStanding> query) {
        entityManager.flush();
        entityManager.clear();
        Statistics statistics = entityManager.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        statistics.setStatisticsEnabled(true);
        try {
            query.get();
            return statistics.getPrepareStatementCount();
        } finally {
            statistics.setStatisticsEnabled(false);
            statistics.clear();
        }
    }
}
