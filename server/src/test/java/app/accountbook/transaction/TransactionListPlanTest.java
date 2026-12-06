package app.accountbook.transaction;

import static java.util.stream.Collectors.joining;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.stats.DailyStatsQuery;
import app.accountbook.stats.MonthlyStatsQuery;
import app.accountbook.stats.YearlyStatsQuery;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.transaction.TransactionScope.Month;
import app.accountbook.transaction.TransactionScope.WholeLedger;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 거래 목록의 쪽 질의가 장부 크기에 비례해 읽지 않는다(#15, docs/db/schema-standards.md 4절). 장부 1,000개가 섞인 DB의
 * 큰 장부(거래 2만 건, 10년치)에서 앱이 보낸 문장을 그 값 그대로 {@code EXPLAIN (ANALYZE, BUFFERS)}로 본다.
 * 계획을 흔들리지 않게 하는 방법은 {@code LookupIndexPlanTest}와 같다: 고정 id를 SQL로 만들고, 테이블마다 3만 행 이하라
 * ANALYZE가 모든 행을 읽는다. 계획은 "[plan] " 줄로 빌드 로그에 남는다.
 *
 * <p>seed는 클래스당 한 번, 트랜잭션 밖에서 넣고 커밋한다(#520). 순서는 seed → {@code VACUUM FULL} → {@code VACUUM ANALYZE}이고,
 * 그 뒤 각 테스트(트랜잭션을 열고 롤백한다)는 읽기만 한다. 테스트마다 2만 행을 넣고 되돌리면 테스트 사이에 시간이 들고
 * (#485 뒤 main CI가 10분 시간 초과로 취소됐다) 롤백된 행이 쌓여 계획이 앞선 테스트에 따라 바뀌었다. VACUUM은 가시성 맵을
 * 채워 Index Only Scan의 모습과 읽은 행 수를 고정한다. 트랜잭션 밖이라 ANALYZE도 VACUUM도 자기 잠금을 롤백까지 쥐지 않는다.
 * seed는 클래스가 끝나면 지운다. 같은 DB를 쓰는 접근 테스트들의 스냅샷({@code TableRows})에 남지 않게 하려는 것이다.
 *
 * <p>VACUUM FULL은 {@code BalancePlanTest}의 REINDEX와 같은 이유에 테이블까지 더한 것이다. 다른 테스트가 넣고 롤백한 행의 인덱스
 * 항목이 인덱스 파일을 키우고, 플래너는 인덱스 경로의 비용을 그 실제 페이지 수로 내므로 앞서 돈 테스트에 따라 계획이 바뀐다.
 * #535의 CI 측정에서 REINDEX 전 장부·계좌 인덱스는 1,785쪽, 뒤는 286쪽이었고, 확장 통계가 없을 때 필터 합계의 generic 계획이
 * REINDEX 전에는 라인 2만 행을 바깥에 두는 계획(4.3초), 뒤에는 그 달의 거래를 바깥에 두는 계획(0.4ms)이었다. 테이블의 빈자리는
 * REINDEX로 줄지 않아 라인 테이블이 CI 실행마다 466~1,717쪽으로 달랐고, 466쪽인 실행에서만 두 테스트가 빨강이었다(#737).
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TransactionListPlanTest {

    private static final int LEDGERS = 1_000;
    /** 큰 장부(1번)의 거래 수. 2026-11-27부터 3,650일 앞까지 고르게, 넷에 하나는 시각 없음. */
    private static final int BIG = 20_000;
    /** 나머지 장부마다의 거래 수. 큰 장부와 같은 10년에 흩어 둔다. 한 달에 몰면 날짜 통계가 운영과 달라진다. */
    private static final int SMALL = 10;

    /** 중복 경고 테스트가 읽는 날. 큰 장부의 이날 거래에 seed가 가맹점을 넣는다(테스트는 읽기만 한다). */
    private static final LocalDate DUPLICATE_DAY = LocalDate.of(2026, 11, 18);

    private static final int USER = 1;
    private static final int LEDGER = 2;
    private static final int MEMBER = 3;
    private static final int ACCOUNT = 4;
    private static final int CATEGORY = 5;
    private static final int TRANSACTION = 6;
    private static final int LINE = 7;
    private static final int EVENT = 8;
    /** 장부마다의 이벤트 수(#621). 73일마다 3일 8시간 30분짜리로 10년에 걸친다. 1번은 2026-11-10 09:30 ~ 11-13 18:00. */
    private static final int EVENTS = 50;

    private static final UUID BIG_OWNER = id(USER, 1);
    private static final UUID BIG_LEDGER = id(LEDGER, 1);
    private static final String INDEX_BACKWARD = "Index Scan Backward using ix_transaction_ledger_occurred_on";
    /**
     * 그 달의 거래(약 160건)와 라인을 잇는 계획은 이 데이터에서 둘로 갈린다. 거래마다 라인을 거래 id의 인덱스로 찾는
     * Nested Loop(비용 약 1,480)와 라인 테이블(약 3만 행)을 통째로 읽는 Hash Join(약 1,365)의 비용이 비슷해, 통계와 행 수가
     * 같아도 라인 테이블의 쪽 수가 달라지면(VACUUM FULL 전 CI에서 462쪽과 1,387쪽) 계획이 바뀐다.
     * 운영 크기에서는 라인 테이블이 커서 Nested Loop다(큰 데이터의 확인은 #171). 그래서 이 노드만 읽은 행 상한에서 뺀다.
     */
    private static final String LINE_SEQ_SCAN = "Seq Scan on transaction_line";
    /**
     * 연 단위 통계의 읽은 행 상한은 거래 테이블을 훑은 노드(Seq Scan, Index Scan, Bitmap Heap Scan)만 센다. 그해의 거래
     * 2,190건과 잇는 쪽은 이 데이터에서 테이블을 통째로 읽는다: CI에서 라인은 Hash Join의 Seq Scan(장부의 2만 행),
     * 카테고리는 Seq Scan(테스트 DB 전체의 카테고리)이었다. 운영 크기에서는 라인 테이블이 커서 Nested Loop다(#171).
     * Bitmap Index Scan도 세지 않는다. 그 rows는 이 클래스의 앞선 테스트가 같은 id로 넣고 되돌린 거래의 인덱스 항목까지 들어
     * 테스트 순서에 따라 바뀐다(CI에서 2,190건의 4배인 8,760). 라인을 카테고리 인덱스로 읽는 계획(#16이 막은 것)은 따로 막는다.
     */
    private static final Predicate<String> ON_TRANSACTION_TABLE = line -> line.contains(" on transaction ");
    private static final Pattern BIND = Pattern.compile("binding parameter \\((\\d+):[^)]*\\) <- \\[(.*)]");
    private static final AtomicInteger PREPARED = new AtomicInteger();

    @Autowired TransactionListQuery listQuery;
    @Autowired DailyStatsQuery dailyStatsQuery;
    @Autowired MonthlyStatsQuery monthlyStatsQuery;
    @Autowired YearlyStatsQuery yearlyStatsQuery;
    @Autowired StoppedClock clock;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void stopClock() {
        clock.stopAt(Instant.parse("2026-11-27T03:00:00Z"));
    }

    /** 클래스당 한 번, 트랜잭션 밖에서(커밋한다) seed를 넣고 VACUUM FULL, VACUUM ANALYZE까지 끝낸다. */
    @BeforeAll
    void seedManyLedgersOnce() {
        deleteSeed();
        jdbc.update("""
                insert into users (id, email, password_hash, display_name, created_at)
                select %s, 'list-plan-' || g || '@example.com', 'hash', 'u' || g, now() from generate_series(1, %d) g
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
        // 거래 번호 n: 큰 장부는 1..BIG, 나머지 장부 l(2..)은 BIG + (l - 2) * SMALL + t.
        insertTransactions("1", "generate_series(1, %d) t".formatted(BIG), "t",
                "date '2026-11-27' - mod(t, 3650)");
        insertTransactions("l", "generate_series(2, %d) l, generate_series(1, %d) t".formatted(LEDGERS, SMALL),
                "%d + (l - 2) * %d + t".formatted(BIG, SMALL), "date '2026-11-27' - mod(l * 37 + t * 365, 3650)");
        // 라인 번호는 그 거래의 번호와 같다. 운영처럼 거래 날짜 차례로 넣어 장부와 카테고리가 라인 테이블에 섞이게 한다.
        // 장부 차례로 넣으면 큰 장부의 라인 2만 행이 테이블 앞에 몰려 카테고리 인덱스의 상관이 0.97이 되고, 라인을 그
        // 인덱스로 모두 읽는 비용이 Seq Scan보다 싸게 나온다(#737). 운영에서는 생기지 않는 계획이다.
        jdbc.update("""
                insert into transaction_line (id, transaction_id, ledger_id, account_id, category_id, amount, created_at)
                select ('0000000%d' || substr(t.id::text, 9))::uuid, t.id, t.ledger_id,
                       ('0000000%d' || substr(t.ledger_id::text, 9))::uuid,
                       ('0000000%d' || substr(t.ledger_id::text, 9))::uuid, -1000, now()
                from transaction t where t.ledger_id::text like '0000000%d-0000-4000-8000-%%'
                order by t.occurred_on, t.id
                """.formatted(LINE, ACCOUNT, CATEGORY, LEDGER));
        jdbc.update("update transaction set payee = 'P 7' where ledger_id = ? and occurred_on = ?", BIG_LEDGER,
                DUPLICATE_DAY);
        // 이벤트 번호: 장부 g의 k번째는 (g - 1) * EVENTS + k. 큰 장부의 11-11 거래는 직접 빼고, 11-20 거래는 1번에 직접 넣는다.
        jdbc.update("""
                insert into event (id, ledger_id, name, starts_at, ends_at, created_at, updated_at)
                select %s, %s, 'e' || k,
                       timestamp '2026-11-10 09:30' - (k - 1) * interval '73 days',
                       timestamp '2026-11-13 18:00' - (k - 1) * interval '73 days', now(), now()
                from generate_series(1, %d) g, generate_series(1, %d) k
                """.formatted(idSql(EVENT, "(g - 1) * %d + k".formatted(EVENTS)), idSql(LEDGER, "g"), LEDGERS,
                EVENTS));
        jdbc.update("update transaction set event_mode = 'EXCLUDED' where ledger_id = ? and occurred_on = ?",
                BIG_LEDGER, LocalDate.of(2026, 11, 11));
        jdbc.update("""
                update transaction set event_mode = 'INCLUDED', manual_event_id = ?
                where ledger_id = ? and occurred_on = ?
                """, id(EVENT, 1), BIG_LEDGER, LocalDate.of(2026, 11, 20));
        // 다른 테스트가 넣고 롤백한 행의 빈자리와 인덱스 항목을 지운다. REINDEX만 하면 테이블의 쪽 수가 앞선 테스트와
        // autovacuum에 따라 달라져(CI에서 라인 466~1,717쪽) 계획이 바뀌었다(#737). VACUUM FULL은 인덱스도 다시 만든다.
        print("라인·거래 테이블과 인덱스의 페이지 수: VACUUM FULL 전", pages());
        jdbc.execute("vacuum full transaction_line, transaction");
        print("라인·거래 테이블과 인덱스의 페이지 수: VACUUM FULL 뒤", pages());
        jdbc.execute(
                "vacuum analyze users, ledger, ledger_member, account, category, transaction, transaction_line, event");
    }

    /** 다른 테스트 클래스(접근 테스트의 DB 스냅샷)에 seed가 남지 않게 한다. 시작에도 불러 앞선 실행이 남긴 것을 치운다. */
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
    }

    /** 홈의 최근 거래와 오프라인 사본(#238)이 쓰는 장부 전체 모드: 첫 쪽과, 시각 있는 키 뒤의 쪽, 그 쪽의 날마다 합계. */
    @Test
    void 장부_전체_모드는_큰_장부에서도_인덱스를_거꾸로_읽다가_쪽이_차면_멈춘다() {
        List<Statement> first = statements(new WholeLedger(), null);
        List<Statement> after = statements(new WholeLedger(),
                new TransactionKey(LocalDate.of(2026, 6, 1), LocalTime.of(12, 0), UUID.randomUUID()));

        for (Statement page : List.of(pick(first, Kind.PAGE), pick(after, Kind.PAGE))) {
            String custom = explain(page, "force_custom_plan");
            // 비트맵 훑기는 장부의 거래를 모두 모은 뒤 정렬한다. 바깥 질의도 쪽의 id로만 찾아야 한다.
            assertThat(custom).contains(INDEX_BACKWARD).doesNotContain("Seq Scan", "Bitmap Heap Scan");
            assertThat(rowsReadFromIndex(custom)).as("큰 장부 %d건 가운데 읽은 거래", BIG).isLessThan(500);
            assertThat(explain(page, "force_generic_plan")).doesNotContain("Seq Scan");
        }
        assertThat(first.stream().map(Statement::kind)).as("장부 전체 모드에는 범위 합계가 없다")
                .doesNotContain(Kind.TOTALS, Kind.MONTH_DAYS);
        Statement days = pick(first, Kind.DAYS);
        assertThat(explain(days, "force_custom_plan")).contains("ix_transaction_ledger_occurred_on")
                .doesNotContain("Seq Scan");
        assertThat(explain(days, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 달 모드는 쪽도, 합계도 그 달만 읽는다. 첫 쪽의 합계는 그 달을 날마다 묶은 한 문장이고, 그 달의 합계와 쪽의 날마다
     * 합계를 함께 낸다(#331). 큰 장부의 한 달은 약 165건이다. 그 달의 거래와 라인을 잇는 문장은 날짜별 합계와 같은 까닭으로
     * 라인 테이블의 Seq Scan으로 갈릴 수 있어 그 노드만 상한에서 뺀다({@link #LINE_SEQ_SCAN}, CI에서 그 달의 합계가
     * Hash Join을 골랐다, #419).
     */
    @Test
    void 달_모드는_큰_장부에서_그_달의_거래만_읽는다() {
        List<Statement> month = statements(new Month(YearMonth.of(2026, 11)), null);
        assertThat(month.stream().map(Statement::kind)).as("첫 쪽의 합계는 한 문장이다")
                .doesNotContain(Kind.TOTALS, Kind.DAYS);

        for (Kind kind : List.of(Kind.PAGE, Kind.MONTH_DAYS)) {
            Statement statement = pick(month, kind);
            String custom = explain(statement, "force_custom_plan");
            assertThat(custom).contains("ix_transaction_ledger_occurred_on");
            assertThat(mostRowsReadExceptLineSeqScan(custom)).as("%s: 큰 장부 %d건 가운데 한 훑기가 읽은 행", kind, BIG)
                    .isLessThan(500);
            assertThat(explain(statement, "force_generic_plan")).doesNotContain("Seq Scan");
        }
    }

    /**
     * 필터(#62)를 모두 켠 달 모드도 쪽과 합계(그 달을 날마다 묶은 한 문장)가 새 인덱스 없이 장부·날짜 인덱스로 그 달만 읽는다. 계좌와
     * 카테고리 조건은 라인에 걸려 라인 테이블의 Seq Scan으로 갈릴 수 있어 그 노드만 상한에서 뺀다({@link #LINE_SEQ_SCAN}).
     * 큰 장부의 라인은 모두 같은 계좌·카테고리라, 라인을 계좌나 카테고리의 인덱스로 읽는 계획이면 2만 행으로 걸린다.
     *
     * <p>그 달의 합계는 generic 계획도 그 달만 읽는다(#535). 계좌는 장부 하나에 속하는데, 플래너가 그 종속을 모르면 장부와
     * 계좌 조건의 선택도를 곱해 큰 장부의 라인 2만 행을 1행으로 추정하고, 장부·계좌 인덱스(V29)로 라인을 바깥에 두는 계획을
     * 고를 수 있다. V30의 확장 통계가 그 종속을 알려 준다. VACUUM FULL 뒤에는 통계 없이도 그 달의 거래를 바깥에 두는 계획이
     * 나와 읽은 행만으로는 통계가 빠진 것을 잡지 못해, 추정 행도 본다.
     */
    @Test
    void 필터를_켠_달_모드도_큰_장부에서_그_달의_거래만_읽는다() {
        TransactionFilter filter = new TransactionFilter(Set.of(id(ACCOUNT, 1)), Set.of(id(CATEGORY, 1)),
                Set.of(TransactionType.EXPENSE), TransactionStatus.POSTED);
        List<Statement> month = statements("필터 2026-11", () -> assertThat(listQuery.page(BIG_OWNER, BIG_LEDGER,
                new Month(YearMonth.of(2026, 11)), filter, null, TransactionListQuery.MAX_LIMIT).items())
                .hasSize(TransactionListQuery.MAX_LIMIT));

        for (Kind kind : List.of(Kind.PAGE, Kind.MONTH_DAYS)) {
            Statement statement = pick(month, kind);
            String custom = explain(statement, "force_custom_plan");
            assertThat(custom).contains("ix_transaction_ledger_occurred_on");
            assertThat(mostRowsReadExceptLineSeqScan(custom)).as("%s: 큰 장부 %d건 가운데 한 훑기가 읽은 행", kind, BIG)
                    .isLessThan(500);
            String generic = explain(statement, "force_generic_plan");
            assertThat(generic).doesNotContain("Seq Scan");
            if (kind == Kind.MONTH_DAYS) {
                assertThat(mostRowsReadExceptLineSeqScan(generic))
                        .as("%s generic: 큰 장부 %d건 가운데 한 훑기가 읽은 행", kind, BIG).isLessThan(500);
            }
        }
        // 통계가 없으면 장부 조건을 더한 추정이 계좌만 건 추정(약 30행)의 1/1,000로 줄어 1행이 된다.
        long accountOnly = genericLineEstimate("account_id = $1", id(ACCOUNT, 1));
        assertThat(genericLineEstimate("ledger_id = $1 and account_id = $2", BIG_LEDGER, id(ACCOUNT, 1)))
                .as("generic 추정: 장부와 계좌로 거른 라인. 계좌만으로 거르면 %d행", accountOnly)
                .isGreaterThanOrEqualTo(accountOnly / 2);
    }

    /** 라인을 where로 거르는 문장을 PREPARE해 generic 계획으로 세운 추정 행 수. generic 계획은 받은 값을 보지 않는다. */
    private long genericLineEstimate(String where, UUID... values) {
        String name = "list_plan_" + PREPARED.incrementAndGet();
        jdbc.execute("prepare " + name + " as select 1 from transaction_line where " + where);
        jdbc.execute("set local plan_cache_mode = force_generic_plan");
        String plan = plan("라인 generic 추정: " + where, "explain execute " + name + Arrays.stream(values)
                .map(value -> "'" + value + "'").collect(joining(", ", "(", ")")));
        jdbc.execute("set local plan_cache_mode = force_custom_plan");
        jdbc.execute("deallocate " + name);
        Matcher rows = Pattern.compile("rows=(\\d+)").matcher(plan);
        assertThat(rows.find()).as(plan).isTrue();
        return Long.parseLong(rows.group(1));
    }

    /**
     * 달력의 날짜별 합계(#66)는 그 달만 읽는다. 큰 장부의 11월(1일~27일)은 약 150건이다. 거래는 장부·날짜 인덱스로 그 달만
     * 읽고, 라인 테이블의 Seq Scan({@link #LINE_SEQ_SCAN})을 뺀 어느 훑기도 그보다 크게 늘지 않는다.
     */
    @Test
    void 날짜별_합계는_큰_장부에서_그_달의_거래만_읽는다() {
        List<Statement> daily = statements("날짜별 합계 2026-11", () -> assertThat(
                listQuery.dailyTotals(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11))).hasSize(27));

        Statement sums = pick(daily, Kind.MONTH_DAYS);
        String custom = explain(sums, "force_custom_plan");
        assertThat(custom).contains("ix_transaction_ledger_occurred_on");
        assertThat(mostRowsReadExceptLineSeqScan(custom)).as("큰 장부 %d건 가운데 한 훑기가 읽은 행", BIG)
                .isLessThan(500);
        assertThat(explain(sums, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 월별 통계(#16)도 그 달만 읽는다. 달의 구간 조건이 날짜별 합계와 같다. 카테고리에 장부 조건을 걸면 카테고리부터 읽어
     * 그 카테고리의 라인 2만 건을 라인의 카테고리 인덱스로 모두 읽었다. 그 계획은 읽은 행 상한이 막는다(라인 테이블의
     * Seq Scan만 상한에서 빠진다, {@link #LINE_SEQ_SCAN}).
     */
    @Test
    void 월별_통계는_큰_장부에서_그_달의_거래만_읽는다() {
        List<Statement> monthly = statements("월별 통계 2026-11", () -> assertThat(
                monthlyStatsQuery.monthly(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11), false).expense()).isPositive());

        Statement sums = pick(monthly, Kind.TOTALS);
        String custom = explain(sums, "force_custom_plan");
        assertThat(custom).contains("ix_transaction_ledger_occurred_on");
        assertThat(mostRowsReadExceptLineSeqScan(custom)).as("큰 장부 %d건 가운데 한 훑기가 읽은 행", BIG)
                .isLessThan(500);
        assertThat(explain(sums, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 연 단위 통계(#10)는 한 문장으로 그해만 읽는다. 큰 장부의 2025년은 2,190건이다(2만 건 가운데). 조건은 월별 통계와 같고
     * 범위만 한 해다. 거래는 장부·날짜 인덱스로 그해만 읽는다({@link #ON_TRANSACTION_TABLE}).
     */
    @Test
    void 연_단위_통계는_큰_장부에서_그해의_거래만_한_문장으로_읽는다() {
        List<Statement> yearly = statements("연 단위 통계 2025", () -> assertThat(
                yearlyStatsQuery.yearly(BIG_OWNER, BIG_LEDGER, Year.of(2025), false).expense()).isEqualTo(2_190_000));

        Statement sums = pick(yearly, Kind.YEAR_MONTHS);
        String custom = explain(sums, "force_custom_plan");
        assertThat(custom).contains("ix_transaction_ledger_occurred_on").doesNotContain("ix_transaction_line_category");
        assertThat(mostRowsRead(custom, ON_TRANSACTION_TABLE)).as("큰 장부 %d건 가운데 거래 테이블에서 읽은 행", BIG)
                .isLessThan(3_000);
        assertThat(explain(sums, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 이벤트를 뺀 날짜별 합계(#621, ADR 010 결정 4)도 거래는 장부·날짜 인덱스로 그 달만 읽는다. 이벤트는 그 장부의 것만
     * 장부·시작 인덱스로 읽는다(새 인덱스 없음). 11월은 1번 이벤트(11-10 09:30 ~ 11-13 18:00)와 직접 넣은 11-20이 빠진다.
     */
    @Test
    void 이벤트를_뺀_날짜별_합계도_그_달의_거래만_읽는다() {
        long all = dailyStatsQuery.daily(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11), false).stream()
                .mapToLong(TransactionPage.DayTotals::expense).sum();
        List<Statement> daily = statements("이벤트를 뺀 날짜별 합계 2026-11", () -> assertThat(
                dailyStatsQuery.daily(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11), true).stream()
                        .mapToLong(TransactionPage.DayTotals::expense).sum()).isPositive().isLessThan(all));

        assertReadsMonthThenLedgerEvents(pick(daily, Kind.MONTH_DAYS), 500);
    }

    @Test
    void 이벤트를_뺀_월별_통계도_그_달의_거래만_읽는다() {
        long all = monthlyStatsQuery.monthly(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11), false).expense();
        List<Statement> monthly = statements("이벤트를 뺀 월별 통계 2026-11", () -> assertThat(
                monthlyStatsQuery.monthly(BIG_OWNER, BIG_LEDGER, YearMonth.of(2026, 11), true).expense())
                .isPositive().isLessThan(all));

        assertReadsMonthThenLedgerEvents(pick(monthly, Kind.TOTALS), 500);
    }

    /** 2025년에는 이벤트가 다섯 개 걸린다(73일마다). 거래는 그해의 2,190건만 읽는다. */
    @Test
    void 이벤트를_뺀_연_단위_통계도_그해의_거래만_읽는다() {
        List<Statement> yearly = statements("이벤트를 뺀 연 단위 통계 2025", () -> assertThat(
                yearlyStatsQuery.yearly(BIG_OWNER, BIG_LEDGER, Year.of(2025), true).expense())
                .isPositive().isLessThan(2_190_000));

        assertReadsMonthThenLedgerEvents(pick(yearly, Kind.YEAR_MONTHS), 3_000);
    }

    /**
     * 날짜 조건이 먼저다: 거래는 장부·날짜 인덱스로 그 구간만 읽고(거래 테이블에서 읽은 행이 상한 아래), 이벤트는 장부·시작
     * 인덱스로 그 장부의 것만 읽는다(이벤트 테이블 전체 {@value #LEDGERS} × {@value #EVENTS}건을 훑지 않는다).
     */
    private void assertReadsMonthThenLedgerEvents(Statement sums, long transactionRows) {
        String custom = explain(sums, "force_custom_plan");
        assertThat(custom).contains("ix_transaction_ledger_occurred_on", "ix_event_ledger_starts_at")
                .doesNotContain("Seq Scan on event", "ix_transaction_line_category");
        assertThat(mostRowsRead(custom, ON_TRANSACTION_TABLE)).as("큰 장부 %d건 가운데 거래 테이블에서 읽은 행", BIG)
                .isLessThan(transactionRows);
        assertThat(explain(sums, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 중복 경고(#59)는 새 인덱스 없이 장부·날짜 인덱스로 그날의 거래만 읽는다(큰 장부의 하루는 약 6건). 그날의 거래에
     * 가맹점을 넣어 라인까지 읽게 한다. 읽은 행 상한은 날짜별 합계와 같은 방식이다({@link #LINE_SEQ_SCAN}).
     */
    @Test
    void 중복_경고는_큰_장부에서_그날의_거래만_읽는다() {
        LocalDate day = DUPLICATE_DAY;
        List<Statement> found = statements("중복 경고 " + day, () -> assertThat(
                listQuery.duplicates(BIG_OWNER, BIG_LEDGER, day, 1_000, "p7", null)).isNotEmpty());

        Statement duplicates = pick(found, Kind.DUPLICATES);
        String custom = explain(duplicates, "force_custom_plan");
        assertThat(custom).contains("ix_transaction_ledger_occurred_on");
        assertThat(mostRowsReadExceptLineSeqScan(custom)).as("큰 장부 %d건 가운데 한 훑기가 읽은 행", BIG)
                .isLessThan(100);
        assertThat(explain(duplicates, "force_generic_plan")).doesNotContain("Seq Scan");
    }

    /**
     * 검색(#64)은 새 인덱스 없이 장부·날짜 인덱스로 좁힌다. 기간을 주면 쪽과 합계가 그 기간만 읽지만, 기간이 없으면 장부의
     * 거래를 모두 훑는다(가맹점·메모의 부분 일치에 쓸 인덱스가 없다. 받아들일지는 perf·dba가 정한다). 맞는 거래가 없는
     * 검색어라 쪽이 차서 멈추지 않는다. 숫자라 금액 조건도 든다.
     */
    @Test
    void 검색은_기간을_주면_그_기간만_읽고_기간이_없으면_장부_전체를_훑는다() {
        TransactionSearch month = new TransactionSearch("12345", LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30));
        List<Statement> november = statements("검색 2026-11", () -> assertThat(listQuery.search(BIG_OWNER, BIG_LEDGER,
                month, TransactionFilter.NONE, null).items()).isEmpty());
        TransactionSearch always = new TransactionSearch("12345", null, null);
        List<Statement> whole = statements("검색 기간 없음", () -> assertThat(listQuery.search(BIG_OWNER, BIG_LEDGER,
                always, TransactionFilter.NONE, null).items()).isEmpty());

        for (Kind kind : List.of(Kind.PAGE, Kind.TOTALS)) {
            String custom = explain(pick(november, kind), "force_custom_plan");
            assertThat(custom).contains("ix_transaction_ledger_occurred_on");
            assertThat(mostRowsReadExceptLineSeqScan(custom)).as("%s: 큰 장부 %d건 가운데 한 훑기가 읽은 행", kind, BIG)
                    .isLessThan(500);
            assertThat(mostRowsReadExceptLineSeqScan(explain(pick(whole, kind), "force_custom_plan")))
                    .as("%s: 기간 없는 검색은 큰 장부의 거래 %d건을 모두 읽는다", kind, BIG).isGreaterThanOrEqualTo(BIG);
        }
    }

    /** 앱의 문장을 그대로 PREPARE하고 받은 값으로 실행한 계획. 비교용으로 인덱스를 끈 계획의 비용도 남긴다. */
    private String explain(Statement statement, String planCacheMode) {
        String name = "list_plan_" + PREPARED.incrementAndGet();
        jdbc.execute("prepare " + name + " as " + numbered(statement.sql()));
        // 로그의 날짜는 LocalDate.toString이라 네 자리를 넘는 해에 +가 붙는다(종료일 없는 검색의 끝인 10000-01-01).
        // PostgreSQL의 날짜 입력은 +를 받지 않아 뗀다. 앱은 JDBC로 날짜 값을 보내므로 이 글자를 쓰지 않는다.
        String execute = "execute " + name + statement.values().stream()
                .map(value -> value.matches("\\+[0-9]{5,}-[0-9]{2}-[0-9]{2}") ? value.substring(1) : value)
                .map(value -> "'" + value.replace("'", "''") + "'")
                .collect(joining(", ", "(", ")"));
        jdbc.execute("set local plan_cache_mode = " + planCacheMode);
        String title = statement.label() + " " + statement.kind();
        String plan = plan(title + ": " + planCacheMode, "explain (analyze, buffers) " + execute);
        jdbc.execute("set local plan_cache_mode = force_custom_plan");
        if (planCacheMode.equals("force_custom_plan")) {
            jdbc.execute("set local enable_indexscan = off");
            jdbc.execute("set local enable_bitmapscan = off");
            plan(title + ": 비교용, 인덱스를 끈 계획", "explain " + execute);
            jdbc.execute("set local enable_indexscan = on");
            jdbc.execute("set local enable_bitmapscan = on");
        }
        jdbc.execute("deallocate " + name);
        return plan;
    }

    private static Statement pick(List<Statement> statements, Kind kind) {
        List<Statement> found = statements.stream().filter(statement -> statement.kind() == kind).toList();
        assertThat(found).as(kind.name()).hasSize(1);
        return found.getFirst();
    }

    /** 큰 장부의 한 쪽을 실제로 읽고, 그때 Hibernate가 보낸 문장과 그 값을 순서대로. */
    private List<Statement> statements(TransactionScope scope, TransactionKey after) {
        return statements(scope + (after == null ? " 첫 쪽" : " 다음 쪽"), () -> assertThat(
                listQuery.page(BIG_OWNER, BIG_LEDGER, scope, TransactionFilter.NONE, after,
                        TransactionListQuery.MAX_LIMIT).items())
                .hasSize(TransactionListQuery.MAX_LIMIT));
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

    /** 인덱스 훑기 노드가 실제로 내놓은 행 수. */
    private static long rowsReadFromIndex(String plan) {
        Matcher matcher = Pattern.compile(Pattern.quote(INDEX_BACKWARD) + ".*?actual time=\\S+ rows=(\\d+)")
                .matcher(plan);
        assertThat(matcher.find()).as(plan).isTrue();
        return Long.parseLong(matcher.group(1));
    }

    /**
     * 훑기 노드마다 실제로 읽은 행(내놓은 행과 조건으로 거른 행을 더해 loops를 곱한 값) 가운데 가장 큰 값. 라인 테이블의
     * Seq Scan({@link #LINE_SEQ_SCAN})은 뺀다. 거래를 장부 전체로 읽거나 라인을 거래 id가 아닌 인덱스(카테고리 등)로 많이
     * 읽는 계획이면 Seq Scan이 아니어도 여기서 큰 장부의 거래 수만큼 나온다.
     */
    private static long mostRowsReadExceptLineSeqScan(String plan) {
        return mostRowsRead(plan, line -> !line.contains(LINE_SEQ_SCAN));
    }

    /** 훑기 노드 가운데 counted가 받는 줄만 세는 {@link #mostRowsReadExceptLineSeqScan}. */
    private static long mostRowsRead(String plan, Predicate<String> counted) {
        Pattern node = Pattern.compile("actual time=\\S+ rows=(\\d+)(?:\\.\\d+)? loops=(\\d+)");
        Pattern removed = Pattern.compile("Rows Removed by (?:Filter|Index Recheck): (\\d+)");
        long most = 0;
        long rows = 0;
        long loops = 0;
        for (String line : plan.lines().toList()) {
            Matcher read = node.matcher(line);
            Matcher filtered = removed.matcher(line);
            if (read.find()) {
                boolean scan = line.contains("Scan") && counted.test(line);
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

    /** JDBC의 ? 자리를 PREPARE의 $1, $2...로 바꾼다. 문장의 문자열 상수는 검색의 이스케이프 글자 '!'뿐이다. */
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

        /** 목록이 보내는 문장의 종류. 구성원 확인 등 그 밖의 문장은 null이다. 구성원 확인(exists)도 fetch first를 쓴다. */
        Kind kind() {
            if (sql.contains("translate(")) {
                return Kind.DUPLICATES;
            }
            if (sql.contains("left join transaction_line") && sql.contains("fetch first")) {
                return Kind.PAGE;
            }
            if (sql.contains("sum(") && sql.contains("extract(")) {
                return Kind.YEAR_MONTHS;
            }
            if (sql.contains("sum(") && sql.contains("occurred_on>=") && sql.contains("group by")
                    && sql.substring(sql.indexOf("group by")).contains("occurred_on")) {
                return Kind.MONTH_DAYS;
            }
            if (sql.contains("sum(") && sql.contains("occurred_on>=")) {
                return Kind.TOTALS;
            }
            if (sql.contains("sum(") && sql.contains("occurred_on in (")) {
                return Kind.DAYS;
            }
            return null;
        }
    }

    /**
     * 쪽(거래와 라인), 범위 합계(검색), 쪽에 나온 날마다 합계, 범위를 날마다 묶은 합계(달력의 날짜별 합계와 달·하루 모드의 첫 쪽,
     * #331), 중복 경고, 연 단위 통계(한 해를 달마다 묶는다).
     */
    private enum Kind {
        PAGE, TOTALS, DAYS, MONTH_DAYS, DUPLICATES, YEAR_MONTHS
    }
}
