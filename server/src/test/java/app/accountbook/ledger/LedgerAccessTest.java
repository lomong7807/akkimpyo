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
    /** 장부 경로의 인터셉터가 요청마다 부른다(#11). 구성원이 아니거나 장부가 없으면 비어 있고, 어느 쪽이든 문장 하나다. */
    @Test
    void role_readsTheRoleInOneStatement() {
        User owner = fixtures.user("owner@example.com");
        User member = fixtures.user("member@example.com");
        User viewer = fixtures.user("viewer@example.com");
        User outsider = fixtures.user("outsider@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);

        assertThat(role(owner.getId(), ledgerId)).contains(LedgerRole.OWNER);
        assertThat(role(member.getId(), ledgerId)).contains(LedgerRole.MEMBER);
        assertThat(role(viewer.getId(), ledgerId)).contains(LedgerRole.VIEWER);
        assertThat(role(outsider.getId(), ledgerId)).as("구성원이 아니다").isEmpty();
        assertThat(role(owner.getId(), UUID.randomUUID())).as("장부가 없다").isEmpty();
        // 다른 장부의 역할이 섞이지 않는다. outsider는 자기 장부의 OWNER다.
        assertThat(role(outsider.getId(), fixtures.personalLedgerId(outsider))).contains(LedgerRole.OWNER);
    }

    /** 역할을 읽고, 그 조회가 문장 하나인지 같이 본다. */
    private Optional<LedgerRole> role(UUID actorId, UUID ledgerId) {
        assertThat(statements(() -> ledgerAccess.role(actorId, ledgerId))).as("문장 수").isOne();
        return ledgerAccess.role(actorId, ledgerId);
    }

    /** 요청 하나가 DB에 보낸 문장 수. 통계는 이 동안만 켠다. */
    private long statements(Supplier<Optional<LedgerRole>> query) {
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
