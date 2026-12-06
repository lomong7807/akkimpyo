package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 소속 규칙 한 곳({@link EventMembership#RULE})을 HQL 함수로 옮긴 글(#621, #737). */
class EventMembershipTest {

    @Test
    void 함수의_글은_규칙의_거래_열을_모두_인자로_바꾼다() {
        String pattern = EventMembership.pattern();

        assertThat(pattern).doesNotContainPattern("\\bt\\.")
                .startsWith("(not exists (select 1 from event e where e.ledger_id = ?1 and (?2 = 'INCLUDED'")
                .contains("e.id = ?3", "?4 = 'EXPENSE'", "?5 + ?6", "o.ledger_id = ?1")
                .doesNotContain("\n", "  ");
        assertThat(EventMembership.NOT_BOUND).startsWith(EventMembership.FUNCTION + "(");
    }

    /** 통계는 갈래마다 따로 Anti Join이 되게 {@code not exists}를 갈래 수만큼 and로 잇는다(#737). 규칙의 갈래는 셋이다. */
    @Test
    void 함수의_글은_규칙의_갈래마다_not_exists를_and로_잇는다() {
        String pattern = EventMembership.pattern();

        assertThat(pattern.split("not exists \\(select 1 from event e ", -1)).hasSize(4);
        assertThat(pattern.split("\\) and \\(?not exists \\(select 1 from event e ", -1)).hasSize(3);
        assertThat(EventMembership.RULE.split("\n  or ", -1)).hasSize(3);
    }
}
