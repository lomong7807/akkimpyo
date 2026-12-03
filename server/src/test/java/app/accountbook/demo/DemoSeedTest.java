package app.accountbook.demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.accountbook.account.Account;
import app.accountbook.account.AccountService;
import app.accountbook.account.AccountType;
import app.accountbook.auth.LoginService;
import app.accountbook.auth.PasswordResetService;
import app.accountbook.category.CategoryService;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerService;
import app.accountbook.support.Fixtures;
import app.accountbook.support.HttpServerTest;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.transaction.TransactionService;
import app.accountbook.user.ConsentProperties;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.context.support.StaticApplicationContext;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 데모 데이터 넣기·지우기(#349, #780). 컨텍스트를 늘리지 않게 공용 컨텍스트의 서비스와 local 환경으로 DemoSeed를 직접 만든다.
 */
@IntegrationTest
class DemoSeedTest {

    /** 서울은 2026-03-01 00:30이고 UTC는 아직 2월 28일이다. */
    private static final Instant SEOUL_MARCH_FIRST = Instant.parse("2026-02-28T15:30:00Z");
    private static final String OTHER_EMAIL = "other-user@example.com";

    private final StaticApplicationContext seedContext = new StaticApplicationContext();
    private final ConfigurableEnvironment environment = seedContext.getEnvironment();
    private DemoSeed seed;

    @Autowired
    ApplicationContext app;

    @Autowired
    Fixtures fixtures;

    @Autowired
    LoginService loginService;

    @Autowired
    PasswordResetService passwordResetService;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    EntityManager entityManager;

    @BeforeEach
    void localSeed() {
        environment.setActiveProfiles(DemoSeed.PROFILE);
        seed = seedAt(SEOUL_MARCH_FIRST);
    }

    private DemoSeed seedAt(Instant now) {
        StoppedClock clock = new StoppedClock();
        clock.stopAt(now);
        return new DemoSeed(app.getBean(UserService.class), app.getBean(ConsentProperties.class),
                app.getBean(LedgerService.class), app.getBean(AccountService.class), app.getBean(CategoryService.class),
                app.getBean(TransactionService.class), app.getBean(EventService.class), jdbc, app.getBean(TransactionTemplate.class), seedContext,
                clock);
    }

    @Test
    void 넣으면_장부_하나와_계좌_3개_기본_카테고리_서울_날짜의_거래가_생기고_두_번째_넣기는_아무것도_더하지_않는다() {
        assertThat(seed.insert()).isTrue();

        UUID ledgerId = demoLedgerId();
        assertThat(jdbc.queryForList("select name from account where ledger_id = ?", String.class, ledgerId))
                .containsExactlyInAnyOrder("지갑", "새봄은행 생활통장", "누리카드 신용");
        assertThat(count("select count(*) from category where ledger_id = ?", ledgerId)).isEqualTo(17);
        // 데모 계정도 두 문서의 지금 버전에 동의한 기록을 남긴다(#504).
        assertThat(jdbc.queryForList("""
                        select c.kind || ' ' || c.version from user_consent c join users u on u.id = c.user_id
                        where u.email = ?
                        """, String.class, DemoSeed.EMAIL))
                .containsExactlyInAnyOrder("TERMS " + HttpServerTest.TERMS_VERSION,
                        "PRIVACY " + HttpServerTest.PRIVACY_VERSION);
        assertThat(jdbc.queryForList("select type from transaction where ledger_id = ?", String.class, ledgerId))
                .hasSize(DemoSamples.on(LocalDate.of(2026, 3, 1)).size())
                .contains("EXPENSE", "INCOME", "TRANSFER");
        // 이번 달 거래는 모두 서울의 오늘(3월 1일)이다. 1일의 지출 셋과 오늘로 앞당긴 급여(10일)다. 고정 지출은 아직 날이 안 됐다.
        assertThat(jdbc.queryForList("select occurred_on from transaction where ledger_id = ?", LocalDate.class,
                ledgerId))
                .allMatch(on -> !on.isBefore(LocalDate.of(2026, 1, 1)) && !on.isAfter(LocalDate.of(2026, 3, 1)))
                .contains(LocalDate.of(2026, 3, 1), LocalDate.of(2026, 2, 28), LocalDate.of(2026, 1, 2));
        assertThat(count("select count(*) from transaction where ledger_id = ? and occurred_on = ?", ledgerId,
                LocalDate.of(2026, 3, 1))).isEqualTo(4);
        // 이벤트 둘. 기간 규칙으로 속한 지출이 있다(E3, 제주 여행은 1월 14~16일).
        assertThat(jdbc.queryForList("select name from event where ledger_id = ? order by starts_at", String.class,
                ledgerId)).containsExactly("제주 가족여행", "부모님 생신 모임");
        assertThat(jdbc.queryForList("select starts_at || ' ' || ends_at from event where ledger_id = ? "
                + "order by starts_at", String.class, ledgerId))
                .containsExactly("2026-01-14 00:00:00 2026-01-17 00:00:00", "2026-02-22 00:00:00 2026-02-24 00:00:00");

        Map<String, Integer> once = rowCounts();
        assertThat(seed.insert()).isFalse();
        assertThat(rowCounts()).isEqualTo(once);
    }

    /**
     * 서울 날짜로 월초(UTC는 아직 지난달), 31일 월말, 2월 28일에 넣어도 DB의 이번 달에 급여가 있고, 지출이 수입보다 작으며, 한
     * 카테고리가 이번 달 지출의 절반을 넘지 않고, 오늘 뒤의 거래가 없다(#780). 윤년 2월 29일은 날짜 상한(1년 뒤) 때문에
     * DemoSamplesTest만 본다.
     */
    @ParameterizedTest
    @CsvSource({"2026-02-28T15:30:00Z, 2026-03-01", "2026-01-30T23:00:00Z, 2026-01-31",
            "2026-02-27T15:10:00Z, 2026-02-28"})
    void 서울_날짜로_어느_날에_넣어도_이번_달에_급여와_여러_카테고리_지출이_있다(Instant now, LocalDate seoulToday) {
        assertThat(seedAt(now).insert()).isTrue();

        UUID ledgerId = demoLedgerId();
        assertThat(jdbc.queryForObject("select max(occurred_on) from transaction where ledger_id = ?", LocalDate.class,
                ledgerId)).isBeforeOrEqualTo(seoulToday);
        Map<String, Long> income = new HashMap<>();
        Map<String, Long> expense = new HashMap<>();
        jdbc.query("""
                        select t.type, c.name, sum(abs(l.amount)) as amount from transaction t
                        join transaction_line l on l.transaction_id = t.id
                        join category c on c.id = l.category_id
                        where t.ledger_id = ? and t.occurred_on >= ?
                        group by t.type, c.name
                        """, row -> {
                    (row.getString("type").equals("INCOME") ? income : expense)
                            .put(row.getString("name"), row.getLong("amount"));
                }, ledgerId, seoulToday.withDayOfMonth(1));
        long expenseSum = expense.values().stream().mapToLong(Long::longValue).sum();
        assertThat(income).containsKey("급여");
        assertThat(expenseSum).isPositive().isLessThan(income.values().stream().mapToLong(Long::longValue).sum());
        assertThat(expense).hasSizeGreaterThanOrEqualTo(3);
        assertThat(expense.values()).as("한 카테고리 ≤ 이번 달 지출의 절반 " + expense)
                .allMatch(amount -> amount * 2 <= expenseSum);
    }

    @Test
    void 지우면_데모_계정의_행을_모두_지우고_다른_사용자의_데이터는_남긴다() {
        User other = fixtures.user(OTHER_EMAIL);
        UUID otherLedger = fixtures.personalLedgerId(other);
        Account otherAccount = fixtures.account(other, otherLedger, "다른 통장", AccountType.BANK, 10_000,
                LocalDate.of(2026, 2, 1));
        fixtures.expense(other, otherLedger, otherAccount.getId(), null, LocalDate.of(2026, 2, 27), 5_000);
        app.getBean(EventService.class).create(other.getId(), otherLedger, new EventCommand("다른 이벤트",
                LocalDate.of(2026, 2, 10), LocalTime.MIDNIGHT, LocalDate.of(2026, 2, 12), LocalTime.MIDNIGHT, true));
        loginService.login(OTHER_EMAIL, "password1", null);
        passwordResetService.request(OTHER_EMAIL);
        Map<String, Integer> before = rowCounts();

        seed.insert();
        loginService.login(DemoSeed.EMAIL, DemoSeed.PASSWORD, null); // 웹에서 로그인한 것처럼 refresh token 행을 만든다
        passwordResetService.request(DemoSeed.EMAIL); // 비밀번호 재설정 토큰 행(#503). 롤백되므로 메일은 나가지 않는다
        entityManager.flush();
        assertThat(count("select count(*) from event")).isEqualTo(before.get("event") + DemoSamples.EVENTS.size());
        assertThat(seed.remove()).isTrue();

        // 이벤트와 거래의 소속(manual_event_id를 포함한 거래 행)까지 모든 표가 넣기 전과 같다. 다른 사용자의 이벤트는 남는다.
        assertThat(rowCounts()).isEqualTo(before);
        assertThat(jdbc.queryForList("select name from event", String.class)).contains("다른 이벤트")
                .doesNotContain("제주 가족여행", "부모님 생신 모임");
        assertThat(seed.remove()).as("지울 데모 계정이 없다").isFalse();
    }

    @Test
    void 데모_장부에_다른_사용자가_있으면_아무것도_지우지_않는다() {
        seed.insert();
        fixtures.addMember(demoLedgerId(), fixtures.user(OTHER_EMAIL), LedgerRole.MEMBER);
        Map<String, Integer> before = rowCounts();

        assertThatThrownBy(seed::remove).isInstanceOf(IllegalStateException.class);
        assertThat(rowCounts()).isEqualTo(before);
    }

    @Test
    void 활성_프로파일에_다른_프로파일이_섞이면_넣지도_지우지도_않는다() {
        seed.insert();
        Map<String, Integer> before = rowCounts();

        environment.addActiveProfile("prod");
        assertThatThrownBy(seed::insert).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(seed::remove).isInstanceOf(IllegalStateException.class);
        assertThat(rowCounts()).isEqualTo(before);
    }

    private UUID demoLedgerId() {
        entityManager.flush();
        return jdbc.queryForObject("select m.ledger_id from ledger_member m join users u on u.id = m.user_id "
                + "where u.email = ? and m.role = 'OWNER'", UUID.class, DemoSeed.EMAIL);
    }

    private int count(String sql, Object... args) {
        entityManager.flush();
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    /**
     * 스키마의 모든 테이블의 행 수. Flyway 기록과 보안 감사 기록(#567)은 뺀다. 감사 기록은 다른 테스트가 따로 커밋해 넣으므로
     * 이 테스트 도중에도 는다. 데모는 감사 기록을 쓰지 않는다.
     */
    private Map<String, Integer> rowCounts() {
        entityManager.flush();
        return jdbc.queryForList("""
                        select table_name from information_schema.tables
                        where table_schema = current_schema() and table_type = 'BASE TABLE'
                          and table_name <> 'flyway_schema_history' and table_name <> 'security_audit_event'
                        """, String.class).stream()
                .collect(Collectors.toMap(table -> table, table -> count("select count(*) from \"" + table + "\"")));
    }
}
