package app.accountbook.event;

import static java.util.stream.Collectors.joining;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.IntegrationTest;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 이벤트의 숫자와 거래 목록(#620)이 장부 크기에 비례해 읽지 않는다(ADR 010 결정 4, docs/db/schema-standards.md 4절).
 * 장부 1,000개가 섞인 DB의 큰 장부(거래 2만 건, 10년치, 이벤트 50개)에서 앱이 보낸 문장을 그 값 그대로
 * {@code EXPLAIN (ANALYZE, BUFFERS)}로 본다. 거래는 장부·날짜 인덱스({@code ix_transaction_ledger_occurred_on})로 그
 * 이벤트의 날짜만 읽고, 기간 밖에 직접 넣은 거래만 {@code ix_transaction_manual_event}로 더 읽어야 한다. 새 인덱스는 없다.
 * 계획은 "[plan] " 줄로 빌드 로그에 남는다.
 *
 * <p>seed와 계획을 고정하는 방법은 {@code TransactionListPlanTest}와 같다: 고정 id를 SQL로 만들어 클래스당 한 번 트랜잭션
 * 밖에서 넣고, REINDEX, VACUUM ANALYZE 뒤에 각 테스트는 읽기만 한다. 끝나면 지운다(직접 넣은 거래가 이벤트를 참조하므로
 * 거래를 먼저 지운다). 시계를 쓰지 않아 컨텍스트를 새로 만들지 않는다.
 *
 * <p>읽은 행의 상한은 거래 테이블을 훑은 노드만 센다. 라인은 거래 id로 찾거나 Hash Join으로 라인 테이블을 통째로 읽는데,
 * 둘의 비용이 이 데이터에서 비슷해 테스트 순서에 따라 갈린다({@code TransactionListPlanTest}의 {@code LINE_SEQ_SCAN}).
 * 시각 없는 거래마다 다른 이벤트가 그날과 겹치는지 보는 하위 질의는 {@code ix_event_ledger_starts_at}을 읽는다.
 */
@IntegrationTest
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class EventPlanTest {

    private static final int LEDGERS = 1_000;
    /** 큰 장부(1번)의 거래 수. 2026-11-27부터 3,650일 앞까지 고르게, 넷에 하나는 시각 없음. */
    private static final int BIG = 20_000;
    private static final int SMALL = 10;
    /** 장부마다의 이벤트 수. k번째 이벤트는 2026-11-27의 73×k일 전 09:00부터 이틀 뒤 18:00까지(사흘)다. 겹치지 않는다. */
    private static final int EVENTS = 50;
    /** 큰 장부의 거래 가운데 번호를 1,000으로 나눈 나머지가 이것이면 1번 이벤트에 직접 넣는다(10년에 흩어진 20건). */
    private static final int INCLUDED = 7;
    /** 나머지가 이것이면 직접 뺀다. */
    private static final int EXCLUDED = 8;

    private static final int USER = 1;
    private static final int LEDGER = 2;
    private static final int MEMBER = 3;
    private static final int ACCOUNT = 4;
    private static final int CATEGORY = 5;
    private static final int TRANSACTION = 6;
    private static final int LINE = 7;
    private static final int EVENT = 8;

    private static final UUID BIG_OWNER = id(USER, 1);
    private static final UUID BIG_LEDGER = id(LEDGER, 1);
    /** 큰 장부의 1번 이벤트: 2026-09-15 09:00 ~ 2026-09-17 18:00. */
    private static final UUID TRIP = id(EVENT, 1);
    private static final String DATE_INDEX = "ix_transaction_ledger_occurred_on";
    private static final String MANUAL_INDEX = "ix_transaction_manual_event";
    private static final Pattern TRANSACTION_SEQ_SCAN = Pattern.compile("Seq Scan on transaction\\s");
    private static final Pattern BIND = Pattern.compile("binding parameter \\((\\d+):[^)]*\\) <- \\[(.*)]");
    private static final AtomicInteger PREPARED = new AtomicInteger();

    @Autowired EventQuery eventQuery;
    @Autowired JdbcTemplate jdbc;

    @BeforeAll
    void seedManyLedgersOnce() {
        deleteSeed();
        jdbc.update("""
                insert into users (id, email, password_hash, display_name, created_at)
                select %s, 'event-plan-' || g || '@example.com', 'hash', 'u' || g, now() from generate_series(1, %d) g
                """.formatted(idSql(USER, "g"), LEDGERS));
        jdbc.update("insert into ledger (id, name, created_at) select %s, 'l' || g, now() from generate_series(1, %d) g"
                .formatted(idSql(LEDGER, "g"), LEDGERS));
        jdbc.update("""
                insert into ledger_member (id, ledger_id, user_id, role, created_at)
                select %s, %s, %s, 'OWNER', now() from generate_series(1, %d) g
                """.formatted(idSql(MEMBER, "g"), idSql(LEDGER, "g"), idSql(USER, "g"), LEDGERS));
        jdbc.update("""
                insert into account (id, ledger_id, name, type, opening_balance, opening_date, created_at)
                select %s, %s, 'a', 'BANK', 0, date '2016-01-01', now() from generate_series(1, %d) g
                """.formatted(idSql(ACCOUNT, "g"), idSql(LEDGER, "g"), LEDGERS));
        jdbc.update("""
                insert into category (id, ledger_id, kind, name, parent_id, system, created_at)
                select %s, %s, 'EXPENSE', 'c', null, false, now() from generate_series(1, %d) g
                """.formatted(idSql(CATEGORY, "g"), idSql(LEDGER, "g"), LEDGERS));
        jdbc.update("""
                insert into event (id, ledger_id, name, starts_at, ends_at, exclude_recurring, created_at, updated_at)
                select %s, %s, 'e' || k, timestamp '2026-11-27 09:00' - k * 73 * interval '1 day',
                       timestamp '2026-11-27 18:00' - (k * 73 - 2) * interval '1 day', true, now(), now()
                from generate_series(1, %d) l, generate_series(1, %d) k
                """.formatted(idSql(EVENT, "(l - 1) * %d + k".formatted(EVENTS)), idSql(LEDGER, "l"), LEDGERS,
                EVENTS));
        insertTransactions("1", "generate_series(1, %d) t".formatted(BIG), "t", "date '2026-11-27' - mod(t, 3650)");
        insertTransactions("l", "generate_series(2, %d) l, generate_series(1, %d) t".formatted(LEDGERS, SMALL),
                "%d + (l - 2) * %d + t".formatted(BIG, SMALL), "date '2026-11-27' - mod(l * 37 + t * 365, 3650)");
        jdbc.update("update transaction set event_mode = 'INCLUDED', manual_event_id = ? where ledger_id = ? and id in ("
                + "select %s from generate_series(1, %d) t where mod(t, 1000) = %d)".formatted(idSql(TRANSACTION, "t"),
                BIG, INCLUDED), TRIP, BIG_LEDGER);
        jdbc.update("update transaction set event_mode = 'EXCLUDED' where ledger_id = ? and id in ("
                + "select %s from generate_series(1, %d) t where mod(t, 1000) = %d)".formatted(idSql(TRANSACTION, "t"),
                BIG, EXCLUDED), BIG_LEDGER);
        jdbc.execute("reindex table transaction_line");
        jdbc.execute("reindex table transaction");
        jdbc.execute("vacuum analyze users, ledger, ledger_member, account, category, event, transaction, "
                + "transaction_line");
    }

    @AfterAll
    void deleteSeed() {
        String seeded = "ledger_id::text like '00000002-0000-4000-8000-%'";
        for (String table : List.of("transaction_line", "transaction", "event", "category", "account",
                "ledger_member")) {
            jdbc.update("delete from " + table + " where " + seeded);
        }
        jdbc.update("delete from ledger where id::text like '00000002-0000-4000-8000-%'");
        jdbc.update("delete from users where id::text like '00000001-0000-4000-8000-%'");
    }

    private void insertTransactions(String ledger, String rows, String n, String date) {
        jdbc.update("""
                insert into transaction (id, ledger_id, type, occurred_on, occurred_time, status, created_by, paid_by,
                                         version, created_at, updated_at)
                select %s, %s, 'EXPENSE', %s,
                       case when mod(%s, 4) = 0 then null else time '00:00' + mod(%s, 1440) * interval '1 minute' end,
                       'POSTED', %s, %s, 1, now(), now()
                from %s
                """.formatted(idSql(TRANSACTION, n), idSql(LEDGER, ledger), date, n, n, idSql(USER, ledger),
                idSql(USER, ledger), rows));
        jdbc.update("""
                insert into transaction_line (id, transaction_id, ledger_id, account_id, category_id, amount, created_at)
                select %s, %s, %s, %s, %s, -1000, now() from %s
                """.formatted(idSql(LINE, n), idSql(TRANSACTION, n), idSql(LEDGER, ledger), idSql(ACCOUNT, ledger),
                idSql(CATEGORY, ledger), rows));
    }

    /** 목록의 총액은 이벤트마다 그 날짜와 직접 넣은 거래만 읽는 한 문장이다. 이벤트 50개의 사흘씩과 직접 넣은 20건이다. */
    @Test
    void 목록의_총액은_이벤트마다_그_날짜만_읽는다() {
        Statement totals = pick(statements("목록", () -> assertThat(eventQuery.list(BIG_OWNER, BIG_LEDGER))
                .hasSize(EVENTS)), Kind.TOTALS);

        assertReadsOnlyEventDays(totals, true, 2_000);
    }

    /** 상세의 숫자는 그 이벤트의 사흘(약 16건)과 기간 밖에 직접 넣은 20건만 읽는다. */
    @Test
    void 상세의_숫자는_그_이벤트의_날짜와_직접_넣은_거래만_읽는다() {
        Statement numbers = pick(statements("상세", () -> assertThat(
                eventQuery.detail(BIG_OWNER, BIG_LEDGER, TRIP).outOfPeriodCount()).isEqualTo(20)), Kind.NUMBERS);

        assertReadsOnlyEventDays(numbers, true, 500);
    }

    @Test
    void 소속_거래_목록은_그_이벤트의_날짜와_직접_넣은_거래만_읽는다() {
        Statement page = pick(statements("소속 거래", () -> assertThat(eventQuery.transactions(BIG_OWNER, BIG_LEDGER,
                TRIP, EventTransactionList.BOUND, null, 10).next()).isNotNull()), Kind.BOUND);

        assertReadsOnlyEventDays(page, true, 500);
    }

    @Test
    void 직접_뺀_거래_목록은_그_이벤트의_날짜만_읽는다() {
        Statement page = pick(statements("직접 뺀 거래", () -> eventQuery.transactions(BIG_OWNER, BIG_LEDGER, TRIP,
                EventTransactionList.EXCLUDED, null, 50)), Kind.EXCLUDED);

        assertReadsOnlyEventDays(page, false, 500);
    }

    /** 넣을 수 있는 거래는 앞뒤 7일을 더한 17일(약 93건)만 읽는다. */
    @Test
    void 넣을_수_있는_거래는_앞뒤_7일만_읽는다() {
        Statement page = pick(statements("넣을 수 있는 거래", () -> assertThat(eventQuery.candidates(BIG_OWNER,
                BIG_LEDGER, TRIP, null, 50).next()).isNotNull()), Kind.CANDIDATES);

        assertReadsOnlyEventDays(page, false, 500);
    }

    /**
     * custom 계획과 generic 계획 모두 장부·날짜 인덱스로(직접 넣은 거래가 있으면 그 인덱스도) 읽고 거래 테이블을 통째로 읽지
     * 않으며, 거래 테이블에서 읽은 행이 상한 아래다. generic 계획은 값을 몰라도 장부의 거래를 모두 읽지 않아야 한다: 직접 넣은
     * 이벤트와 날짜를 또는으로 이은 조건은 generic 계획에서 장부 조건만으로 인덱스를 읽고 나머지를 걸렀다(2만 건).
     */
    private void assertReadsOnlyEventDays(Statement statement, boolean manual, long most) {
        for (String mode : List.of("force_custom_plan", "force_generic_plan")) {
            String plan = explain(statement, mode);
            assertThat(plan).as(mode).contains(DATE_INDEX).doesNotContainPattern(TRANSACTION_SEQ_SCAN);
            if (manual) {
                assertThat(plan).as(mode).contains(MANUAL_INDEX);
            }
            assertThat(mostRowsReadFromTransactions(plan)).as("%s %s: 큰 장부 %d건 가운데 한 훑기가 읽은 거래",
                    statement.kind(), mode, BIG).isLessThan(most);
        }
    }

    /** 앱의 문장을 그대로 PREPARE하고 받은 값으로 실행한 계획. */
    private String explain(Statement statement, String planCacheMode) {
        String name = "event_plan_" + PREPARED.incrementAndGet();
        jdbc.execute("prepare " + name + " as " + numbered(statement.sql()));
        String execute = "execute " + name + statement.values().stream()
                .map(value -> "'" + value.replace("'", "''") + "'")
                .collect(joining(", ", "(", ")"));
        jdbc.execute("set local plan_cache_mode = " + planCacheMode);
        String plan = plan(statement.label() + " " + statement.kind() + ": " + planCacheMode,
                "explain (analyze, buffers) " + execute);
        jdbc.execute("set local plan_cache_mode = force_custom_plan");
        jdbc.execute("deallocate " + name);
        return plan;
    }

    private static Statement pick(List<Statement> statements, Kind kind) {
        List<Statement> found = statements.stream().filter(statement -> statement.kind() == kind).toList();
        assertThat(found).as(kind.name()).hasSize(1);
        return found.getFirst();
    }

    /** call이 Hibernate로 보낸 문장과 그 값을 순서대로. */
    private List<Statement> statements(String label, Runnable call) {
        Logger sqlLog = (Logger) LoggerFactory.getLogger("org.hibernate.SQL");
        Logger bindLog = (Logger) LoggerFactory.getLogger("org.hibernate.orm.jdbc.bind");
        Level sqlLevel = sqlLog.getLevel();
        Level bindLevel = bindLog.getLevel();
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        sqlLog.addAppender(appender);
        bindLog.addAppender(appender);
        sqlLog.setLevel(Level.DEBUG);
        bindLog.setLevel(Level.TRACE);
        try {
            call.run();
        } finally {
            sqlLog.setLevel(sqlLevel);
            bindLog.setLevel(bindLevel);
            sqlLog.detachAppender(appender);
            bindLog.detachAppender(appender);
        }
        List<Statement> statements = new ArrayList<>();
        for (ILoggingEvent event : appender.list) {
            String message = event.getFormattedMessage().strip();
            Matcher bind = BIND.matcher(message);
            if (event.getLoggerName().equals("org.hibernate.SQL")) {
                statements.add(new Statement(label, message, new ArrayList<>()));
            } else if (bind.matches()) {
                List<String> values = statements.getLast().values();
                assertThat(Integer.parseInt(bind.group(1))).isEqualTo(values.size() + 1);
                values.add(bind.group(2));
            }
        }
        statements.forEach(statement -> assertThat(statement.sql().chars().filter(c -> c == '?').count())
                .as(statement.sql()).isEqualTo(statement.values().size()));
        print(label + "의 문장", statements.stream().map(Statement::sql).toList());
        return statements;
    }

    /** 거래 테이블을 훑은 노드마다 실제로 읽은 행(내놓은 행과 조건으로 거른 행을 더해 loops를 곱한 값) 가운데 가장 큰 값. */
    private static long mostRowsReadFromTransactions(String plan) {
        Pattern node = Pattern.compile("actual time=\\S+ rows=(\\d+)(?:\\.\\d+)? loops=(\\d+)");
        Pattern removed = Pattern.compile("Rows Removed by (?:Filter|Index Recheck): (\\d+)");
        long most = 0;
        long rows = 0;
        long loops = 0;
        for (String line : plan.lines().toList()) {
            Matcher read = node.matcher(line);
            Matcher filtered = removed.matcher(line);
            if (read.find()) {
                boolean scan = line.contains("Scan") && line.contains(" on transaction ");
                rows = scan ? Long.parseLong(read.group(1)) : 0;
                loops = scan ? Long.parseLong(read.group(2)) : 0;
            } else if (filtered.find()) {
                rows += Long.parseLong(filtered.group(1));
            }
            most = Math.max(most, rows * loops);
        }
        assertThat(most).as(plan).isPositive();
        return most;
    }

    private String plan(String title, String explain) {
        List<String> lines = jdbc.queryForList(explain, String.class);
        print(title, lines);
        return String.join("\n", lines);
    }

    /** JDBC의 ? 자리를 PREPARE의 $1, $2...로 바꾼다. 이벤트 문장에는 ? 글자가 없다. */
    private static String numbered(String sql) {
        StringBuilder out = new StringBuilder();
        int n = 0;
        for (char c : sql.toCharArray()) {
            out.append(c == '?' ? "$" + ++n : String.valueOf(c));
        }
        return out.toString();
    }

    /** build.gradle이 "[plan] "으로 시작하는 줄만 빌드 로그에 옮긴다. */
    private static void print(String title, List<String> texts) {
        System.out.println("[plan] ==== " + title + " ====");
        texts.stream().flatMap(String::lines).forEach(line -> System.out.println("[plan] " + line));
    }

    private static UUID id(int table, long n) {
        return UUID.fromString("0000000%d-0000-4000-8000-%012x".formatted(table, n));
    }

    private static String idSql(int table, String n) {
        return "('0000000" + table + "-0000-4000-8000-' || lpad(to_hex(" + n + "), 12, '0'))::uuid";
    }

    private record Statement(String label, String sql, List<String> values) {

        /** 이벤트 조회가 보내는 문장의 종류. 구성원 확인, 이벤트 읽기, 거래 읽기 모델 등은 null이다. */
        Kind kind() {
            if (sql.contains("group by m.event_id")) {
                return Kind.TOTALS;
            }
            if (sql.contains("grouping sets")) {
                return Kind.NUMBERS;
            }
            if (!sql.contains("from event e") || !sql.contains("limit ")) {
                return null;
            }
            if (sql.contains("is not true")) {
                return Kind.CANDIDATES;
            }
            return sql.contains("t.event_mode = 'EXCLUDED' and t.type") ? Kind.EXCLUDED : Kind.BOUND;
        }
    }

    /** 목록의 총액, 상세의 숫자, 소속 거래, 직접 뺀 거래, 넣을 수 있는 거래. */
    private enum Kind {
        TOTALS, NUMBERS, BOUND, EXCLUDED, CANDIDATES
    }
}
