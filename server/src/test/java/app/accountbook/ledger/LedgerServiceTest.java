package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.LedgerLimitReachedException;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
import jakarta.persistence.EntityManager;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/** 내 장부 목록(#30). 남의 장부가 섞이지 않는 것은 CrossLedgerAccessTest가 본다. */
@IntegrationTest
class LedgerServiceTest {

    @Autowired LedgerService ledgerService;
    @Autowired UserService userService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;

    @Test
    void 먼저_속한_장부가_앞이고_같은_시각이면_장부_id_순이다() {
        User user = fixtures.user("member@example.com");
        UUID personal = fixtures.personalLedgerId(user);
        // 장부는 나중에 만들어졌지만 가장 먼저 들어갔다.
        UUID first = ledger("5e000000-0000-4000-8000-000000000001", "먼저 들어간 장부", "2026-03-01T00:00:00Z");
        // 같은 시각에 들어간 둘. id 순은 PostgreSQL uuid의 순서(소문자 글자 순과 같다)다.
        // Java의 UUID.compareTo는 부호 있는 비교라 8f…를 1f…보다 앞에 둔다.
        UUID tieHigh = ledger("8f000000-0000-4000-8000-000000000002", "같은 시각 뒤", "2025-01-01T00:00:00Z");
        UUID tieLow = ledger("1f000000-0000-4000-8000-000000000003", "같은 시각 앞", "2025-01-02T00:00:00Z");
        member(first, user, LedgerRole.MEMBER, "2026-01-01T00:00:00Z");
        member(tieHigh, user, LedgerRole.OWNER, "2026-02-01T00:00:00Z");
        member(tieLow, user, LedgerRole.MEMBER, "2026-02-01T00:00:00Z");

        assertThat(ledgerService.memberships(user.getId()))
                .extracting(LedgerMembership::ledgerId, LedgerMembership::name, LedgerMembership::role)
                .containsExactly(
                        tuple(first, "먼저 들어간 장부", LedgerRole.MEMBER),
                        tuple(tieLow, "같은 시각 앞", LedgerRole.MEMBER),
                        tuple(tieHigh, "같은 시각 뒤", LedgerRole.OWNER),
                        tuple(personal, Ledger.PERSONAL_LEDGER_NAME, LedgerRole.OWNER));
    }

    @Test
    void 장부가_늘어도_조회는_한_번이다() {
        User user = fixtures.user("many@example.com");
        fixtures.user("other@example.com");

        assertThat(statements(() -> ledgerService.memberships(user.getId()))).as("장부 1개").isEqualTo(1);

        IntStream.range(0, 4).forEach(i -> member(ledger(UUID.randomUUID().toString(), "장부" + i,
                "2026-01-01T00:00:00Z"), user, LedgerRole.MEMBER, "2026-01-0" + (i + 1) + "T00:00:00Z"));

        assertThat(ledgerService.memberships(user.getId())).hasSize(5);
        assertThat(statements(() -> ledgerService.memberships(user.getId()))).as("장부 5개").isEqualTo(1);
    }

    // --- 장부 만들기·목록·이름 바꾸기(#610) ---

    @Test
    void 만들면_호출자가_소유자인_장부에_가입과_같은_기본_카테고리가_들어_있다() {
        // Fixtures.user는 가입이 만든 기본 카테고리를 지우므로 가입을 바로 부른다.
        User user = userService.createUser("seed@example.com", "password1", "seed", Fixtures.AGREED);
        UUID signedUp = fixtures.personalLedgerId(user);

        LedgerSummary created = ledgerService.create(user.getId(), "  여행 장부\u3000");

        assertThat(created.name()).as("앞뒤 공백류를 뗀다").isEqualTo("여행 장부");
        assertThat(created.role()).isEqualTo(LedgerRole.OWNER);
        assertThat(created.memberCount()).isEqualTo(1);
        assertThat(jdbc.queryForMap("select name, timezone from ledger where id = ?", created.id()))
                .containsEntry("name", "여행 장부").containsEntry("timezone", "Asia/Seoul");
        assertThat(jdbc.queryForList("select user_id, role from ledger_member where ledger_id = ?", created.id()))
                .containsExactly(Map.of("user_id", user.getId(), "role", "OWNER"));
        assertThat(categories(created.id())).as("가입과 같은 씨앗(LedgerContentSeed)")
                .isEqualTo(categories(signedUp))
                .hasSize(17)
                .contains("EXPENSE 미분류 system", "INCOME 미분류 system", "EXPENSE 식비", "INCOME 급여");
    }

    @Test
    void 이름은_겹쳐도_되고_30자까지다() {
        User user = fixtures.user("names@example.com");
        String thirty = "가".repeat(Ledger.NAME_MAX_LENGTH);
        UUID personal = fixtures.personalLedgerId(user);

        UUID first = ledgerService.create(user.getId(), Ledger.PERSONAL_LEDGER_NAME).id();
        UUID second = ledgerService.create(user.getId(), thirty).id();

        assertThat(first).as("가입의 장부와 이름이 같아도 새 장부다").isNotEqualTo(personal);
        // 같은 마이크로초에 들어가면 장부 id 순이라 순서는 보지 않는다(순서는 아래 목록 테스트가 본다).
        assertThat(ledgerService.list(user.getId(), false)).extracting(LedgerSummary::name)
                .containsExactlyInAnyOrder(Ledger.PERSONAL_LEDGER_NAME, Ledger.PERSONAL_LEDGER_NAME, thirty);
        assertThat(second).isNotNull();
        for (String wrong : new String[] {null, "", " \u3000 ", thirty + "가"}) {
            assertThatThrownBy(() -> ledgerService.create(user.getId(), wrong)).as(String.valueOf(wrong))
                    .isInstanceOf(InvalidRequestException.class);
        }
        assertThat(ledgerService.list(user.getId(), false)).as("틀린 이름으로는 만들지 않는다").hasSize(3);
    }

    // --- 소유 장부 수 상한(#664) ---

    @Test
    void 소유한_장부가_19개면_20개째를_만들고_20개면_21개째는_상한이며_아무_행도_늘지_않는다() {
        User user = fixtures.user("limit@example.com");
        ownLedgers(user, 18);
        assertThat(owned(user)).as("가입의 장부도 센다").isEqualTo(19);

        LedgerSummary twentieth = ledgerService.createWithinLimit(user.getId(), "스무째");

        assertThat(twentieth.role()).isEqualTo(LedgerRole.OWNER);
        assertThat(owned(user)).isEqualTo(20);
        Map<String, Object> before = rowCounts();
        assertThatThrownBy(() -> ledgerService.createWithinLimit(user.getId(), "스물한째"))
                .isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThatThrownBy(() -> ledgerService.createWithinLimit(user.getId(), " ")).as("입력 검증이 먼저다")
                .isInstanceOf(InvalidRequestException.class);
        assertThat(rowCounts()).as("장부·구성원·카테고리 수가 그대로").isEqualTo(before);
        assertThat(owned(user)).isEqualTo(20);
    }

    @Test
    void 다른_사용자의_장부와_구성원으로만_들어간_장부는_세지_않는다() {
        User me = fixtures.user("limit-me@example.com");
        User other = fixtures.user("limit-other@example.com");
        ownLedgers(me, 18);
        List<UUID> others = ownLedgers(other, 19);
        // 나는 다른 사람의 장부 셋에 편집 가능·보기 전용으로 들어가 속한 장부가 22개지만 소유한 장부는 19개다.
        member(others.get(0), me, LedgerRole.MEMBER, "2026-01-01T00:00:00Z");
        member(others.get(1), me, LedgerRole.MEMBER, "2026-01-01T00:00:00Z");
        member(others.get(2), me, LedgerRole.VIEWER, "2026-01-01T00:00:00Z");
        // 다른 사람은 내 장부의 구성원이고 소유한 장부가 이미 20개다.
        member(fixtures.personalLedgerId(me), other, LedgerRole.MEMBER, "2026-01-01T00:00:00Z");

        ledgerService.createWithinLimit(me.getId(), "내 스무째");

        assertThat(owned(me)).isEqualTo(20);
        assertThatThrownBy(() -> ledgerService.createWithinLimit(other.getId(), "남의 스물한째"))
                .isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(other)).isEqualTo(20);
    }

    @Test
    void 가입과_내보내기의_자동_장부가_쓰는_만들기는_상한을_보지_않지만_수에는_든다() {
        User user = fixtures.user("limit-unchecked@example.com");
        ownLedgers(user, 19);
        assertThat(owned(user)).isEqualTo(20);

        // 가입(UserService)과 속한 장부가 없어진 구성원의 "내 가계부"(F-831)는 create를 쓴다(architect 판정, #664).
        ledgerService.create(user.getId(), Ledger.PERSONAL_LEDGER_NAME);

        assertThat(owned(user)).isEqualTo(21);
        assertThatThrownBy(() -> ledgerService.createWithinLimit(user.getId(), "스물두째"))
                .isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(user)).isEqualTo(21);
    }

    @Test
    void 목록은_역할과_구성원_수를_주고_장부가_늘어도_조회는_한_번이다() {
        User owner = fixtures.user("list-owner@example.com");
        User me = fixtures.user("list-me@example.com");
        UUID shared = fixtures.personalLedgerId(owner);
        // 가입보다 먼저 들어간 것으로 둔다. 목록은 먼저 속한 장부가 앞이다.
        member(shared, me, LedgerRole.VIEWER, "2026-01-01T00:00:00Z");
        fixtures.addMember(shared, fixtures.user("list-third@example.com"), LedgerRole.MEMBER);
        UUID mine = fixtures.personalLedgerId(me);

        assertThat(ledgerService.list(me.getId(), false))
                .extracting(LedgerSummary::id, LedgerSummary::name, LedgerSummary::role, LedgerSummary::memberCount)
                .containsExactly(tuple(shared, Ledger.PERSONAL_LEDGER_NAME, LedgerRole.VIEWER, 3L),
                        tuple(mine, Ledger.PERSONAL_LEDGER_NAME, LedgerRole.OWNER, 1L));
        assertThat(ledgerService.list(me.getId(), true)).as("삭제된 장부는 #614 전에는 없다").isEmpty();
        assertThat(statements(() -> ledgerService.list(me.getId(), false))).as("장부 2개").isEqualTo(1);

        IntStream.range(0, 3).forEach(i -> ledgerService.create(me.getId(), "장부" + i));

        assertThat(ledgerService.list(me.getId(), false)).hasSize(5);
        assertThat(statements(() -> ledgerService.list(me.getId(), false))).as("장부 5개").isEqualTo(1);
    }

    @Test
    void 이름은_소유자만_바꾸고_구성원이_아니면_구성원_아님이다() {
        User owner = fixtures.user("rename-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User member = fixtures.user("rename-member@example.com");
        User viewer = fixtures.user("rename-viewer@example.com");
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);
        User outsider = fixtures.user("rename-outsider@example.com");

        LedgerSummary renamed = ledgerService.rename(owner.getId(), ledgerId, " 우리집 ");

        assertThat(renamed).isEqualTo(new LedgerSummary(ledgerId, "우리집", LedgerRole.OWNER, 3, null));
        assertThat(ledgerService.rename(owner.getId(), ledgerId, "우리집")).as("같은 이름").isEqualTo(renamed);
        assertThatThrownBy(() -> ledgerService.rename(member.getId(), ledgerId, "바꿈"))
                .isInstanceOf(NotLedgerOwnerException.class);
        assertThatThrownBy(() -> ledgerService.rename(viewer.getId(), ledgerId, "바꿈"))
                .isInstanceOf(NotLedgerOwnerException.class);
        assertThatThrownBy(() -> ledgerService.rename(outsider.getId(), ledgerId, "바꿈"))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerService.rename(owner.getId(), UUID.randomUUID(), "바꿈"))
                .isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerService.rename(owner.getId(), ledgerId, " "))
                .isInstanceOf(InvalidRequestException.class);
        entityManager.flush();
        assertThat(jdbc.queryForObject("select name from ledger where id = ?", String.class, ledgerId))
                .isEqualTo("우리집");
    }

    // --- 구성원 권한 바꾸기(#613) ---

    @Test
    void 권한_바꾸기는_구성원_소유자_대상_값_상태_순으로_본다() {
        User owner = fixtures.user("role-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User member = fixtures.user("role-member@example.com");
        User viewer = fixtures.user("role-viewer@example.com");
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        fixtures.addMember(ledgerId, viewer, LedgerRole.VIEWER);
        User outsider = fixtures.user("role-outsider@example.com");
        UUID elsewhere = fixtures.personalLedgerId(outsider);

        assertThatThrownBy(() -> ledgerService.changeRole(outsider.getId(), ledgerId, member.getId(), null))
                .as("구성원이 아님").isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), UUID.randomUUID(), member.getId(), null))
                .as("없는 장부").isInstanceOf(NotLedgerMemberException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(member.getId(), ledgerId, viewer.getId(), null))
                .as("편집 가능").isInstanceOf(NotLedgerOwnerException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(viewer.getId(), ledgerId, member.getId(), null))
                .as("보기 전용").isInstanceOf(NotLedgerOwnerException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), ledgerId, outsider.getId(), null))
                .as("다른 장부의 사용자는 값보다 먼저 없는 대상").isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), ledgerId, UUID.randomUUID(), null))
                .as("없는 사용자").isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), ledgerId, owner.getId(), null))
                .as("값이 상태보다 먼저").isInstanceOfSatisfying(InvalidRequestException.class, e -> {
                    assertThat(e.field()).isEqualTo("role");
                    assertThat(e.code()).isEqualTo(FieldErrorCode.REQUIRED);
                });
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.OWNER))
                .as("소유자로는 바꾸지 않는다(소유권 넘기기는 따로다)")
                .isInstanceOfSatisfying(InvalidRequestException.class, e -> {
                    assertThat(e.field()).isEqualTo("role");
                    assertThat(e.code()).isEqualTo(FieldErrorCode.NOT_ALLOWED);
                });
        assertThatThrownBy(() -> ledgerService.changeRole(owner.getId(), ledgerId, owner.getId(), LedgerRole.MEMBER))
                .as("대상이 소유자 자신").isInstanceOf(InvalidStateException.class);
        entityManager.flush();
        assertThat(roles(ledgerId)).containsExactlyInAnyOrderEntriesOf(Map.of(owner.getId(), "OWNER",
                member.getId(), "MEMBER", viewer.getId(), "VIEWER"));
        assertThat(roles(elsewhere)).containsExactlyEntriesOf(Map.of(outsider.getId(), "OWNER"));
    }

    @Test
    void 소유자가_다른_구성원을_바꾸면_그_장부의_그_행만_바뀐다() {
        User owner = fixtures.user("change-owner@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        User member = fixtures.user("change-member@example.com");
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        // 같은 사용자가 다른 장부에서는 편집 가능이다.
        UUID other = fixtures.personalLedgerId(fixtures.user("change-other@example.com"));
        fixtures.addMember(other, member, LedgerRole.MEMBER);

        LedgerMember changed = ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.VIEWER);

        assertThat(changed.getLedgerId()).isEqualTo(ledgerId);
        assertThat(changed.getUserId()).isEqualTo(member.getId());
        assertThat(changed.getRole()).isEqualTo(LedgerRole.VIEWER);
        assertThat(ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.VIEWER).getRole())
                .as("같은 권한도 성공").isEqualTo(LedgerRole.VIEWER);
        entityManager.flush();
        assertThat(roles(ledgerId).get(member.getId())).isEqualTo("VIEWER");
        assertThat(roles(other).get(member.getId())).as("다른 장부의 권한은 그대로").isEqualTo("MEMBER");

        assertThat(ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.MEMBER).getRole())
                .isEqualTo(LedgerRole.MEMBER);
        entityManager.flush();
        assertThat(roles(ledgerId).get(member.getId())).isEqualTo("MEMBER");
    }

    /** 장부의 구성원(사용자 id → 역할). */
    Map<UUID, String> roles(UUID ledgerId) {
        Map<UUID, String> roles = new HashMap<>();
        jdbc.query("select user_id, role from ledger_member where ledger_id = ?",
                row -> {
                    roles.put(row.getObject("user_id", UUID.class), row.getString("role"));
                }, ledgerId);
        return roles;
    }

    /** 카테고리를 "구분 이름[ system]"으로 만든 순서대로. 상위가 있으면 앞에 붙인다. */
    List<String> categories(UUID ledgerId) {
        return jdbc.queryForList("""
                select c.kind || ' ' || coalesce(p.name || '>', '') || c.name || case when c.system then ' system' else '' end
                  from category c left join category p on p.id = c.parent_id
                 where c.ledger_id = ?
                 order by c.created_at, c.id
                """, String.class, ledgerId);
    }

    /** 요청 하나가 DB에 보낸 문장 수. 통계는 이 동안만 켠다. */
    long statements(Supplier<?> query) {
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

    UUID ledger(String id, String name, String createdAt) {
        UUID ledgerId = UUID.fromString(id);
        jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, ?, 'Asia/Seoul', ?)",
                ledgerId, name, Timestamp.from(Instant.parse(createdAt)));
        return ledgerId;
    }

    void member(UUID ledgerId, User user, LedgerRole role, String createdAt) {
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, ?, ?)",
                UUID.randomUUID(), ledgerId, user.getId(), role.name(), Timestamp.from(Instant.parse(createdAt)));
    }

    /** 그 사용자가 소유자인 장부를 카테고리 없이 {@code count}개 더 넣는다. */
    List<UUID> ownLedgers(User user, int count) {
        return IntStream.range(0, count).mapToObj(i -> {
            UUID ledgerId = ledger(UUID.randomUUID().toString(), "소유" + i, "2026-01-01T00:00:00Z");
            member(ledgerId, user, LedgerRole.OWNER, "2026-01-01T00:00:00Z");
            return ledgerId;
        }).toList();
    }

    /** 그 사용자가 소유자인 장부 수. */
    long owned(User user) {
        entityManager.flush();
        return jdbc.queryForObject("select count(*) from ledger_member where user_id = ? and role = 'OWNER'",
                Long.class, user.getId());
    }

    /** 장부, 구성원, 카테고리 행의 수. */
    Map<String, Object> rowCounts() {
        entityManager.flush();
        return jdbc.queryForMap("""
                select (select count(*) from ledger) as ledgers, (select count(*) from ledger_member) as members,
                       (select count(*) from category) as categories
                """);
    }
}
