package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 탈퇴 정리(#109)에서 ledger가 맡는 순서. 값 비우기가 구성원 기록을 지우기 전이다: 2단계에 대상 장부를 지난 구성원 기록으로
 * 찾게 되어도 기록이 남아 있을 때 비운다(ADR 007 결정 5). 비우기 자체는 WithdrawalSharedLedgerTest가 본다.
 */
@IntegrationTest
class WithdrawnMembersTest {

    @Autowired LedgerMemberRepository memberRepository;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    @Test
    void 값을_비운_뒤에_그_사용자의_구성원_행을_모두_지운다() {
        User leaving = fixtures.user("leaving@example.com");
        User owner = fixtures.user("owner@example.com");
        UUID shared = fixtures.personalLedgerId(owner);
        fixtures.addMember(shared, leaving, LedgerRole.MEMBER);
        memberRepository.flush();
        List<Long> membershipsWhenCleared = new ArrayList<>();
        WithdrawnMemberTraces.Cleared cleared = new WithdrawnMemberTraces.Cleared(1, 2, 3, 4);
        WithdrawnMembers members = new WithdrawnMembers(userId -> {
            membershipsWhenCleared.add(memberships(userId));
            return cleared;
        }, memberRepository);

        assertThat(members.remove(leaving.getId())).isEqualTo(cleared);

        assertThat(membershipsWhenCleared).as("비울 때는 개인 장부와 공유 장부의 구성원 행이 남아 있다").containsExactly(2L);
        assertThat(memberships(leaving.getId())).isZero();
        assertThat(memberships(owner.getId())).as("다른 사람의 구성원 행은 그대로다").isOne();
    }

    private long memberships(UUID userId) {
        return jdbc.queryForObject("select count(*) from ledger_member where user_id = ?", Long.class, userId);
    }
}
