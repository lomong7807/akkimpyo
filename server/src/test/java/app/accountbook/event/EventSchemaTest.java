package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.accountbook.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

/** V35 event 표(#611, 계약 6절 7번). 앱을 거치지 않고 DB에 바로 넣어 제약이 막는지 본다. 이름 글자 규칙은 TextSchemaTest가 본다. */
@IntegrationTest
class EventSchemaTest {

    @Autowired JdbcTemplate jdbc;

    UUID ledgerId;

    @BeforeEach
    void setUp() {
        ledgerId = UUID.randomUUID();
        jdbc.update("insert into ledger (id, name, created_at) values (?, '장부', now())", ledgerId);
    }

    @Test
    void 반복_거래_제외는_기본이_참이다() {
        UUID id = insert("2026-11-10 10:00", "2026-11-12 10:00");

        assertThat(jdbc.queryForObject("select exclude_recurring from event where id = ?", Boolean.class, id)).isTrue();
    }

    @Test
    void 일시는_분_단위이고_종료가_시작보다_뒤다() {
        assertRejectedBy("ck_event_starts_at_minute", () -> insert("2026-11-10 10:00:30", "2026-11-12 10:00"));
        assertRejectedBy("ck_event_ends_at_minute", () -> insert("2026-11-10 10:00", "2026-11-12 10:00:00.001"));
        assertRejectedBy("ck_event_period", () -> insert("2026-11-10 10:00", "2026-11-10 10:00"));
        assertRejectedBy("ck_event_period", () -> insert("2026-11-10 10:00", "2026-11-10 09:59"));
        assertRejectedBy("ck_event_starts_at_min", () -> insert("1999-12-31 23:59", "2000-01-01 00:01"));
        assertRejectedBy("ck_event_ends_at_finite", () -> insert("2026-11-10 10:00", "infinity"));
        assertThatCode(() -> insert("2000-01-01 00:00", "2000-01-01 00:01")).doesNotThrowAnyException();
    }

    /** 겹침은 앱이 막는다(배제 제약 없음, dba 결정). DB는 겹친 행을 받고 docs/db/integrity-checks.sql이 찾는다. */
    @Test
    void DB는_겹침을_막지_않는다() {
        insert("2026-11-10 10:00", "2026-11-12 10:00");

        assertThatCode(() -> insert("2026-11-11 10:00", "2026-11-13 10:00")).doesNotThrowAnyException();
    }

    @Test
    void 이벤트_id와_장부_id의_쌍은_유일_키다() {
        assertThat(jdbc.queryForObject("""
                select pg_get_constraintdef(oid) from pg_constraint
                 where conrelid = 'event'::regclass and conname = 'uq_event_id_ledger'
                """, String.class)).isEqualTo("UNIQUE (id, ledger_id)");
        assertThat(jdbc.queryForObject("""
                select pg_get_indexdef('ix_event_ledger_starts_at'::regclass)
                """, String.class)).endsWith("USING btree (ledger_id, starts_at)");
    }

    private UUID insert(String startsAt, String endsAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into event (id, ledger_id, name, starts_at, ends_at, created_at, updated_at)
                values (?, ?, '여행', ?::timestamp, ?::timestamp, now(), now())
                """, id, ledgerId, startsAt, endsAt);
        return id;
    }

    /** 실패한 문장 뒤에는 트랜잭션이 막히므로 SAVEPOINT로 되돌린다. */
    private void assertRejectedBy(String constraint, Runnable statement) {
        jdbc.execute("SAVEPOINT before_rejected");
        assertThatThrownBy(statement::run).as(constraint)
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining(constraint);
        jdbc.execute("ROLLBACK TO SAVEPOINT before_rejected");
    }
}
