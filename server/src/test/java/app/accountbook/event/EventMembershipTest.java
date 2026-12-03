package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 소속 규칙 한 곳({@link EventMembership#RULE})을 HQL 함수로 옮긴 글(#621). */
class EventMembershipTest {

    @Test
    void 함수의_글은_규칙의_거래_열을_모두_인자로_바꾼다() {
        String pattern = EventMembership.pattern();

        assertThat(pattern).doesNotContainPattern("\\bt\\.")
                .startsWith("exists (select 1 from event e where e.ledger_id = ?1 and ((?2 = 'INCLUDED'")
                .contains("e.id = ?3", "?4 = 'EXPENSE'", "?5 + ?6", "o.ledger_id = ?1")
                .doesNotContain("\n", "  ");
        assertThat(EventMembership.NOT_BOUND).startsWith("not " + EventMembership.FUNCTION + "(");
    }
}
