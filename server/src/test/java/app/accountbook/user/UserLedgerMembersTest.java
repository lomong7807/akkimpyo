package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import jakarta.persistence.EntityManager;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 장부 구성원 목록(#613, 계약 3절 {@code GET /members}, F-809). 소유자가 맨 위, 나머지는 들어온 순서다. 이메일은 묻는 사람이
 * 소유자일 때만 준다.
 */
@IntegrationTest
class UserLedgerMembersTest {

    static final Instant OWNER_JOINED = Instant.parse("2026-11-20T00:00:00Z");
    static final Instant EARLY = Instant.parse("2026-11-01T00:00:00Z");
    static final Instant LATE = Instant.parse("2026-11-25T00:00:00Z");

    @Autowired UserService userService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;

    @Test
    void 소유자가_맨_위이고_나머지는_들어온_순서다_같은_시각이면_사용자_id_순이다() {
        User owner = fixtures.user("list-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User late = fixtures.user("list-late@example.com");
        User early = fixtures.user("list-early@example.com");
        User tieA = fixtures.user("list-tie-a@example.com");
        User tieB = fixtures.user("list-tie-b@example.com");
        fixtures.addMember(ledgerId, late, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, early, LedgerRole.VIEWER);
        fixtures.addMember(ledgerId, tieA, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, tieB, LedgerRole.MEMBER);
        joined(ledgerId, owner, OWNER_JOINED);
        joined(ledgerId, late, LATE);
        joined(ledgerId, early, EARLY);
        joined(ledgerId, tieA, OWNER_JOINED);
        joined(ledgerId, tieB, OWNER_JOINED);
        // PostgreSQL은 uuid를 부호 없는 바이트로 비교한다. UUID.compareTo는 부호 있는 long 비교라 다를 수 있어 글자로 정렬한다.
        List<UUID> ties = Stream.of(tieA.getId(), tieB.getId()).sorted(Comparator.comparing(UUID::toString)).toList();

        List<LedgerMemberProfile> members = userService.members(owner.getId(), ledgerId);

        assertThat(members).extracting(LedgerMemberProfile::id).containsExactly(owner.getId(), early.getId(),
                ties.get(0), ties.get(1), late.getId());
        assertThat(members.getFirst()).isEqualTo(new LedgerMemberProfile(owner.getId(), "list-owner",
                LedgerRole.OWNER, "list-owner@example.com", OWNER_JOINED));
        assertThat(members.get(1)).isEqualTo(new LedgerMemberProfile(early.getId(), "list-early",
                LedgerRole.VIEWER, "list-early@example.com", EARLY));
    }

    @Test
    void 소유자가_아니면_같은_목록에_이메일만_비어_있다() {
        User owner = fixtures.user("mask-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User member = fixtures.user("mask-member@example.com");
        User viewer = fixtures.user("mask-viewer@example.com");
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);

        List<LedgerMemberProfile> asOwner = userService.members(owner.getId(), ledgerId);
        for (User requester : List.of(member, viewer)) {
            List<LedgerMemberProfile> list = userService.members(requester.getId(), ledgerId);
            assertThat(list).as("이메일 말고는 소유자가 보는 것과 같다").extracting(
                            LedgerMemberProfile::id, LedgerMemberProfile::displayName, LedgerMemberProfile::role,
                            LedgerMemberProfile::joinedAt)
                    .containsExactlyElementsOf(asOwner.stream()
                            .map(m -> tuple(m.id(), m.displayName(), m.role(), m.joinedAt())).toList());
            assertThat(list).extracting(LedgerMemberProfile::email).containsOnlyNulls();
        }
        assertThat(asOwner).extracting(LedgerMemberProfile::email).containsExactly(
                "mask-owner@example.com", "mask-member@example.com", "mask-viewer@example.com");
    }

    @Test
    void 구성원이_아니거나_없는_장부면_구성원이_아니라고_거부한다() {
        User owner = fixtures.user("deny-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User outsider = fixtures.user("deny-outsider@example.com");

        assertThatThrownBy(() -> userService.members(outsider.getId(), ledgerId))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> userService.members(owner.getId(), UUID.randomUUID()))
                .isInstanceOf(NotLedgerMemberException.class);
    }

    @Test
    void 탈퇴_유예_중인_구성원도_다른_구성원과_같이_나온다() {
        User owner = fixtures.user("grace-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User leaving = fixtures.user("grace-leaving@example.com");
        fixtures.addMember(ledgerId, leaving, LedgerRole.MEMBER);
        jdbc.update("update users set withdrawal_requested_at = ?, withdrawal_last_day = ? where id = ?",
                Timestamp.from(LATE), LocalDate.of(2026, 12, 25), leaving.getId());

        assertThat(userService.members(owner.getId(), ledgerId)).extracting(LedgerMemberProfile::id,
                LedgerMemberProfile::role).containsExactly(tuple(owner.getId(), LedgerRole.OWNER),
                tuple(leaving.getId(), LedgerRole.MEMBER));
    }

    @Test
    void 구성원_수와_무관하게_조회_한_번이다() {
        User owner = fixtures.user("count-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        for (int i = 0; i < 4; i++) {
            fixtures.addMember(ledgerId, fixtures.user("count-" + i + "@example.com"), LedgerRole.MEMBER);
        }
        entityManager.flush();
        entityManager.clear();
        Statistics statistics = entityManager.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        statistics.setStatisticsEnabled(true);
        try {
            assertThat(userService.members(owner.getId(), ledgerId)).hasSize(5);
            assertThat(statistics.getPrepareStatementCount()).isEqualTo(1);
        } finally {
            statistics.setStatisticsEnabled(false);
            statistics.clear();
        }
    }

    private void joined(UUID ledgerId, User user, Instant at) {
        entityManager.flush();
        jdbc.update("update ledger_member set created_at = ? where ledger_id = ? and user_id = ?",
                Timestamp.from(at), ledgerId, user.getId());
        entityManager.clear();
    }
}
