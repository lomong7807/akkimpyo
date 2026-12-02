package app.accountbook.stats;

import static java.util.stream.Collectors.joining;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.IntegrationTest;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 장부 전체 잔액({@link BalanceQuery#balances})이 큰 장부에서도 라인 테이블을 통째로 읽지 않는다(#501, #113 결정,
 * docs/db/schema-standards.md 4절). 장부 1,000개가 섞인 DB의 큰 장부에서 앱이 보낸 문장을 그 값 그대로
 * {@code EXPLAIN (ANALYZE, BUFFERS)}로 본다. 계획을 흔들리지 않게 하는 방법은 {@code TransactionListPlanTest}의 옛 방식이다(그쪽은 #520에서
 * seed를 클래스당 한 번 트랜잭션 밖에 넣고 VACUUM ANALYZE로 바꿨다):
 * 고정 id를 SQL로 만들고, 테이블마다 3만 행 이하라 ANALYZE가 모든 행을 읽으며, ANALYZE를 테스트 트랜잭션 안에서 한다.
 * 계획은 "[plan] " 줄로 빌드 로그에 남는다.
 *
 * <p>큰 장부의 라인(1천 건)은 라인 테이블(약 2만 1천 건)의 약 5%다. 라인을 장부로 찾는 인덱스가 없으면 거래 1천 건마다 라인을
 * 거래 id로 찾는 것보다 라인 테이블을 통째로 읽고 해시로 잇는 쪽이 싸서, 계획이 Seq Scan이 된다. 그러면 비용이 모든 사용자의
 * 라인 수에 비례한다. {@code ix_transaction_line_ledger_account}(V29)가 그 장부의 라인만 읽게 한다. 같은 데이터에서 인덱스를
 * 지운 계획도 보아, 이 데이터가 그 차이를 잡는지 확인한다. {@code account}는 장부 조건이 없어 통째로 읽는다(받아들인 것,
 * schema-standards 4절, PR #170).
 *
 * <p>seed 뒤에 라인·거래 테이블을 {@code REINDEX}한다. 테스트들은 DB 하나를 같이 쓰고 저마다 넣은 행을 롤백한다. 롤백된 행의
 * 인덱스 항목은 인덱스에 남고, VACUUM이 치워도 인덱스 파일은 줄지 않는다. 플래너는 인덱스 경로의 비용을 인덱스의 실제 페이지
 * 수로 내므로, 앞서 돈 테스트에 따라 같은 데이터에서도 계획이 바뀐다(CI run 46601423176에서 이 테스트가 Seq Scan으로
 * 실패했다). {@code REINDEX}는 지금 보이는 행만으로 인덱스를 다시 만들어 계획이 이 테스트의 데이터로만 정해지게 한다.
 * 다시 만든 인덱스도 테스트의 롤백으로 원래대로 돌아간다. 전후 페이지 수를 "[plan] " 줄로 남긴다.
 */
@IntegrationTest
class BalancePlanTest {

    private static final int LEDGERS = 1_000;
    /** 큰 장부(1번)의 거래 수. 거래마다 라인 하나이고 장부의 두 계좌에 번갈아 들어간다. */
    private static final int BIG = 1_000;
    /** 나머지 장부마다의 거래 수. */
    private static final int SMALL = 20;

    private static final int USER = 1;
    private static final int LEDGER = 2;
    private static final int MEMBER = 3;
    private static final int ACCOUNT = 4;
    private static final int CATEGORY = 5;
    private static final int TRANSACTION = 6;
    private static final int LINE = 7;

    private static final UUID BIG_OWNER = id(USER, 1);
    private static final UUID BIG_LEDGER = id(LEDGER, 1);
    private static final String LEDGER_ACCOUNT_INDEX = "ix_transaction_line_ledger_account";
    private static final String LINE_SEQ_SCAN = "Seq Scan on transaction_line";
    private static final Pattern BIND = Pattern.compile("binding parameter \\((\\d+):[^)]*\\) <- \\[(.*)]");
    /** PREPARE는 롤백돼도 연결에 남는다. 테스트가 중간에 실패해도 다음 이름과 겹치지 않게 번호를 붙인다. */
    private static final AtomicInteger PREPARED = new AtomicInteger();

    @Autowired BalanceQuery balanceQuery;
    @Autowired JdbcTemplate jdbc;

    /** 장부마다 계좌 2, 카테고리 1. 거래 번호는 장부 l, 순번 t로 l * 10000 + t이고, 장부 하나의 거래와 라인은 한데 모여 들어간다. */
    @BeforeEach
    void seedManyLedgersAndAnalyze() {
        jdbc.update("""
                insert into users (id, email, password_hash, display_name, created_at)
                select %s, 'balance-plan-' || g || '@example.com', 'hash', 'u' || g, now() from generate_series(1, %d) g
                """.formatted(idSql(USER, "g"), LEDGERS));
        jdbc.update("insert into ledger (id, name, created_at) select %s, 'l' || g, now() from generate_series(1, %d) g"
                .formatted(idSql(LEDGER, "g"), LEDGERS));
        jdbc.update("""
                insert into ledger_member (id, ledger_id, user_id, role, created_at)
                select %s, %s, %s, 'OWNER', now() from generate_series(1, %d) g
                """.formatted(idSql(MEMBER, "g"), idSql(LEDGER, "g"), idSql(USER, "g"), LEDGERS));
        jdbc.update("""
                insert into account (id, ledger_id, name, type, opening_balance, opening_date, created_at)
                select %s, %s, 'a' || a, 'BANK', 0, date '2016-01-01', now()
                from generate_series(1, %d) l, generate_series(1, 2) a
                """.formatted(idSql(ACCOUNT, "(l - 1) * 2 + a"), idSql(LEDGER, "l"), LEDGERS));
        jdbc.update("""
                insert into category (id, ledger_id, kind, name, parent_id, system, created_at)
                select %s, %s, 'EXPENSE', 'c', null, false, now() from generate_series(1, %d) g
                """.formatted(idSql(CATEGORY, "g"), idSql(LEDGER, "g"), LEDGERS));
        String rows = "generate_series(1, %d) l, generate_series(1, case when l = 1 then %d else %d end) t"
                .formatted(LEDGERS, BIG, SMALL);
        jdbc.update("""
                insert into transaction (id, ledger_id, type, occurred_on, status, created_by, paid_by, version,
                                         created_at, updated_at)
                select %s, %s, 'EXPENSE', date '2026-11-27' - mod(t, 3650), 'POSTED', %s, %s, 1, now(), now()
                from %s
                """.formatted(idSql(TRANSACTION, "l * 10000 + t"), idSql(LEDGER, "l"), idSql(USER, "l"),
                idSql(USER, "l"), rows));
        jdbc.update("""
                insert into transaction_line (id, transaction_id, ledger_id, account_id, category_id, amount, created_at)
                select %s, %s, %s, %s, %s, -1000, now() from %s
                """.formatted(idSql(LINE, "l * 10000 + t"), idSql(TRANSACTION, "l * 10000 + t"), idSql(LEDGER, "l"),
                idSql(ACCOUNT, "(l - 1) * 2 + mod(t, 2) + 1"), idSql(CATEGORY, "l"), rows));
        // 다른 테스트가 넣고 롤백한 행의 인덱스 항목을 지운다. REINDEX도 테스트의 롤백으로 되돌아간다.
        print("라인·거래 테이블과 인덱스의 페이지 수: REINDEX 전", pages());
        jdbc.execute("reindex table transaction_line");
        jdbc.execute("reindex table transaction");
        print("라인·거래 테이블과 인덱스의 페이지 수: REINDEX 뒤", pages());
        jdbc.execute("analyze users, ledger, ledger_member, account, category, transaction, transaction_line");
    }

    /** 라인·거래 테이블과 그 인덱스가 디스크에서 차지하는 페이지 수. 플래너는 인덱스 비용을 이 실제 크기로 낸다. */
    private List<String> pages() {
        return jdbc.queryForList("""
                select c.relname || ' ' || pg_relation_size(c.oid) / current_setting('block_size')::int
                from pg_class c
                where c.oid in ('transaction_line'::regclass, 'transaction'::regclass)
                   or c.oid in (select indexrelid from pg_index
                                where indrelid in ('transaction_line'::regclass, 'transaction'::regclass))
                order by c.relname
                """, String.class);
    }

    @Test
    void 장부_전체_잔액은_큰_장부에서도_라인_테이블을_통째로_읽지_않는다() {
        Statement sums = sumStatement(() -> assertThat(balanceQuery.balances(BIG_OWNER, BIG_LEDGER))
                .isEqualTo(Map.of(id(ACCOUNT, 1), -500_000L, id(ACCOUNT, 2), -500_000L)));

        assertThat(explain(sums, "force_custom_plan")).contains(LEDGER_ACCOUNT_INDEX).doesNotContain(LINE_SEQ_SCAN);
        assertThat(explain(sums, "force_generic_plan")).doesNotContain(LINE_SEQ_SCAN);

        // 이 데이터가 차이를 잡는지: 인덱스가 없으면 같은 문장이 라인 테이블을 통째로 읽는다. 지운 인덱스는 테스트의 롤백으로 돌아온다.
        jdbc.execute("drop index " + LEDGER_ACCOUNT_INDEX);
        assertThat(explain(sums, "force_custom_plan")).as("인덱스가 없을 때").contains(LINE_SEQ_SCAN);
    }

    /** call이 Hibernate로 보낸 문장 가운데 합계를 내는 문장 하나와 그 값. */
    private Statement sumStatement(Runnable call) {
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
                statements.add(new Statement(message, new ArrayList<>()));
            } else if (bind.matches()) {
                List<String> values = statements.getLast().values();
                assertThat(Integer.parseInt(bind.group(1))).isEqualTo(values.size() + 1);
                values.add(bind.group(2));
            }
        }
        print("장부 전체 잔액의 문장", statements.stream().map(Statement::sql).toList());
        List<Statement> sums = statements.stream().filter(statement -> statement.sql().contains("sum(")).toList();
        assertThat(sums).hasSize(1);
        Statement sum = sums.getFirst();
        assertThat(sum.sql().chars().filter(c -> c == '?').count()).as(sum.sql()).isEqualTo(sum.values().size());
        return sum;
    }

    /** 앱의 문장을 그대로 PREPARE하고 받은 값으로 실행한 계획. */
    private String explain(Statement statement, String planCacheMode) {
        String name = "balance_plan_" + PREPARED.incrementAndGet();
        jdbc.execute("prepare " + name + " as " + numbered(statement.sql()));
        String execute = "execute " + name + statement.values().stream()
                .map(value -> "'" + value.replace("'", "''") + "'")
                .collect(joining(", ", "(", ")"));
        jdbc.execute("set local plan_cache_mode = " + planCacheMode);
        List<String> lines = jdbc.queryForList("explain (analyze, buffers) " + execute, String.class);
        jdbc.execute("set local plan_cache_mode = force_custom_plan");
        jdbc.execute("deallocate " + name);
        print("장부 전체 잔액: " + planCacheMode, lines);
        return String.join("\n", lines);
    }

    /** JDBC의 ? 자리를 PREPARE의 $1, $2...로 바꾼다. 이 문장에는 문자열 상수가 없다. */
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

    private record Statement(String sql, List<String> values) {
    }
}
