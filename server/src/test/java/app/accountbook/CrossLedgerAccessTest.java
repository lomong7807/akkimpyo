package app.accountbook;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import app.accountbook.account.Account;
import app.accountbook.account.AccountCommand;
import app.accountbook.account.AccountService;
import app.accountbook.account.AccountType;
import app.accountbook.category.Category;
import app.accountbook.category.CategoryCommand;
import app.accountbook.auth.PasswordChangeService;
import app.accountbook.auth.WithdrawalService;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.common.AccountHasTransactionsException;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.LastLedgerException;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.common.OwnerMustTransferException;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventTransactionList;
import app.accountbook.event.EventQuery;
import app.accountbook.event.EventService;
import app.accountbook.event.EventTotal;
import app.accountbook.ledger.LedgerAccess;
import app.accountbook.ledger.LedgerMembership;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerInvite;
import app.accountbook.ledger.LedgerInviteService;
import app.accountbook.ledger.LedgerService;
import app.accountbook.ledger.LedgerStanding;
import app.accountbook.ledger.LedgerSummary;
import app.accountbook.stats.BalanceQuery;
import app.accountbook.stats.DailyStatsQuery;
import app.accountbook.stats.MonthlyStatsQuery;
import app.accountbook.stats.MonthlySummary;
import app.accountbook.stats.YearlyStatsQuery;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.TableRows;
import app.accountbook.transaction.CategorySuggestionQuery;
import app.accountbook.transaction.EventMode;
import app.accountbook.transaction.ExportSink;
import app.accountbook.transaction.ExportedTransaction;
import app.accountbook.transaction.IdConflictException;
import app.accountbook.transaction.StaleVersionException;
import app.accountbook.transaction.TransactionCommand;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.transaction.TransactionCommand.Transfer;
import app.accountbook.transaction.TransactionExportQuery;
import app.accountbook.transaction.TransactionFilter;
import app.accountbook.transaction.TransactionHistoryQuery;
import app.accountbook.transaction.TransactionListQuery;
import app.accountbook.transaction.TransactionPage.DayTotals;
import app.accountbook.transaction.TransactionScope.Day;
import app.accountbook.transaction.TransactionScope.Month;
import app.accountbook.transaction.TransactionScope.WholeLedger;
import app.accountbook.transaction.TransactionSearch;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionTrashQuery;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import app.accountbook.user.UserProfile;
import app.accountbook.user.UserService;
import app.accountbook.user.WithdrawalLedger;
import app.accountbook.user.WithdrawalPreview;
import jakarta.persistence.EntityManager;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.aopalliance.intercept.MethodInterceptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 이슈 #19(서비스 계층): 사용자 A가 B의 장부에 닿을 수 없음을 표로 고정한다.
 *
 * <p>표의 한 줄({@link Row})마다 네 가지를 확인한다.
 * <ol>
 *   <li>A가 B의 대상으로 요청하면 정해진 예외로 거부되고, 메시지에 B의 값이 없다.</li>
 *   <li>같은 요청을 실제로 없는 id로 하면 예외의 종류와 메시지가 같다(P-903).</li>
 *   <li>거부한 뒤 DB의 모든 테이블이 그대로다(행 수, 값, version, 변경 이력).</li>
 *   <li>대조: 권한이 있는 쪽이 같은 요청을 하면 통과한다(또는 권한이 있어야만 보이는 다른 오류가 난다).
 *       요청 자체가 틀려서 거부된 것이 아님을 보인다. 대조 요청은 SAVEPOINT로 되돌린다.</li>
 * </ol>
 *
 * <p>준비 데이터는 한 번만 만들고, 표 전체가 테스트 트랜잭션 하나 안에서 돈다. 그래서 어느 줄이 실제로 뚫려
 * DB가 바뀌면 뒤의 줄들도 "DB가 달라졌다"로 함께 실패한다. 원인은 처음 실패한 줄이다.
 *
 * <p>표의 마지막 줄은 서비스와 조회 클래스의 공개 메서드 가운데 호출자(actorId)를 받는 것이 모두 이 표에서
 * A의 요청으로 불렸는지 확인한다({@link ServiceMethodInventoryTest}). 새 공개 메서드를 더하면 이 표에 줄을
 * 더해야 통과한다. 불렸는지는 손으로 적지 않고, 서비스를 감싼 프록시가 실제 호출을 기록한다.
 */
@IntegrationTest
class CrossLedgerAccessTest {

    static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    static final LocalDate OPENING = LocalDate.of(2026, 11, 1);
    static final YearMonth NOVEMBER = YearMonth.of(2026, 11);
    static final String DEVICE = "a-phone";
    static final String MALFORMED_DEVICE = "a phone";

    @Autowired AccountService accountService;
    @Autowired CategoryService categoryService;
    @Autowired EventService eventService;
    @Autowired EventQuery eventQuery;
    @Autowired TransactionService transactionService;
    @Autowired TransactionListQuery transactionListQuery;
    @Autowired TransactionTrashQuery transactionTrashQuery;
    @Autowired TransactionHistoryQuery transactionHistoryQuery;
    @Autowired CategorySuggestionQuery categorySuggestionQuery;
    @Autowired TransactionExportQuery transactionExportQuery;
    @Autowired BalanceQuery balanceQuery;
    @Autowired DailyStatsQuery dailyStatsQuery;
    @Autowired MonthlyStatsQuery monthlyStatsQuery;
    @Autowired YearlyStatsQuery yearlyStatsQuery;
    @Autowired LedgerAccess ledgerAccess;
    @Autowired LedgerService ledgerService;
    @Autowired LedgerInviteService inviteService;
    @Autowired UserService userService;
    @Autowired PasswordChangeService passwordChangeService;
    @Autowired WithdrawalService withdrawalService;
    @Autowired Fixtures fixtures;
    @Autowired EntityManager entityManager;
    @Autowired JdbcTemplate jdbc;

    UUID a;
    UUID ledgerA;
    UUID aBank;
    UUID aCash;
    UUID aFood;
    UUID aUncategorized;
    TransactionView aExpense;
    TransactionView aTransfer;
    TransactionView aDeleted;
    UUID aEvent;
    UUID aInvite;

    UUID b;
    UUID ledgerB;
    UUID bBank;          // 거래가 있는 계좌
    UUID bCash;
    UUID bEmptyAccount;  // 거래가 없어 B는 지울 수 있는 계좌
    UUID bFood;          // 하위 분류와 거래가 있는 지출 분류
    UUID bLunch;         // bFood의 하위 분류
    UUID bSpare;         // 거래가 없어 B는 지울 수 있는 분류
    UUID bUncategorized; // 기본 카테고리(미분류)
    TransactionView bExpense;
    TransactionView bTransfer;
    TransactionView bDeleted;
    TransactionView bCanceled;
    UUID bEvent;
    LedgerInvite bInvite;

    /** 실제로 없는 id. 장부, 계좌, 카테고리, 거래, 사용자 어느 자리에 넣어도 없다. */
    final UUID missing = UUID.randomUUID();

    /** 거부 메시지에 나오면 안 되는 B의 값. */
    List<String> secretsOfB;
    Map<String, List<Map<String, Object>>> baseline;

    /** 표의 거부 단계(A가 B의 대상으로 요청)에서 실제로 불린 "클래스.메서드". */
    final Set<String> calledByA = new HashSet<>();
    boolean recording;

    @BeforeEach
    void setUp() {
        User userA = fixtures.user("a@example.com");
        a = userA.getId();
        ledgerA = fixtures.personalLedgerId(userA);
        aBank = fixtures.account(userA, ledgerA, "A은행", AccountType.BANK, 100_000, OPENING).getId();
        aCash = fixtures.account(userA, ledgerA, "A현금", AccountType.CASH, 0, OPENING).getId();
        aFood = category(a, ledgerA, "A식비", CategoryKind.EXPENSE, null);
        aUncategorized = categoryService.uncategorized(ledgerA, CategoryKind.EXPENSE).getId();
        aExpense = fixtures.expense(userA, ledgerA, aBank, aFood, DAY, 1_100);
        aTransfer = fixtures.transfer(userA, ledgerA, aBank, aCash, DAY, 2_200);
        aDeleted = fixtures.delete(userA, fixtures.expense(userA, ledgerA, aBank, aFood, DAY, 3_300));
        aEvent = eventService.create(a, ledgerA, eventCommand("A여행", DAY)).getId();
        aInvite = inviteService.create(a, ledgerA, LedgerRole.MEMBER, 7).getId();

        User userB = fixtures.user("b@example.com");
        b = userB.getId();
        ledgerB = fixtures.personalLedgerId(userB);
        bBank = fixtures.account(userB, ledgerB, "B월급통장", AccountType.BANK, 5_432_100, OPENING).getId();
        bCash = fixtures.account(userB, ledgerB, "B비상금", AccountType.CASH, 0, OPENING).getId();
        bEmptyAccount = fixtures.account(userB, ledgerB, "B빈계좌", AccountType.CASH, 0, OPENING).getId();
        bFood = category(b, ledgerB, "B식비", CategoryKind.EXPENSE, null);
        bLunch = category(b, ledgerB, "B점심", CategoryKind.EXPENSE, bFood);
        bSpare = category(b, ledgerB, "B안쓰는분류", CategoryKind.EXPENSE, null);
        bUncategorized = categoryService.uncategorized(ledgerB, CategoryKind.EXPENSE).getId();
        bExpense = transactionService.create(b, ledgerB, new Entry(UUID.randomUUID(), TransactionType.EXPENSE,
                DAY, null, bBank, bLunch, 73_100, null, "B단골식당", "B의메모", null), DEVICE);
        bTransfer = fixtures.transfer(userB, ledgerB, bBank, bCash, DAY, 41_700);
        bDeleted = fixtures.delete(userB, fixtures.expense(userB, ledgerB, bBank, bFood, DAY, 58_300));
        bCanceled = fixtures.cancel(userB, fixtures.expense(userB, ledgerB, bBank, bFood, DAY, 66_900));
        bEvent = eventService.create(b, ledgerB, eventCommand("B제주여행", DAY)).getId();
        bInvite = inviteService.create(b, ledgerB, LedgerRole.VIEWER, 30);

        secretsOfB = List.of("B월급통장", "B비상금", "B빈계좌", "B식비", "B점심", "B안쓰는분류", "B단골식당", "B의메모", "B제주여행",
                "5432100", "5,432,100", "73100", "73,100", "41700", "41,700", "58300", "58,300", "66900", "66,900",
                "b@example.com", ledgerB.toString(), bBank.toString(), bCash.toString(), bEmptyAccount.toString(),
                bFood.toString(), bLunch.toString(), bSpare.toString(), bUncategorized.toString(),
                bExpense.id().toString(), bTransfer.id().toString(), bDeleted.id().toString(),
                bCanceled.id().toString(), bEvent.toString(), bInvite.getId().toString(), bInvite.getToken(),
                bInvite.getCode());
        baseline = snapshot();

        accountService = recorded(accountService);
        categoryService = recorded(categoryService);
        eventService = recorded(eventService);
        eventQuery = recorded(eventQuery);
        transactionService = recorded(transactionService);
        transactionListQuery = recorded(transactionListQuery);
        transactionTrashQuery = recorded(transactionTrashQuery);
        transactionHistoryQuery = recorded(transactionHistoryQuery);
        categorySuggestionQuery = recorded(categorySuggestionQuery);
        transactionExportQuery = recorded(transactionExportQuery);
        balanceQuery = recorded(balanceQuery);
        dailyStatsQuery = recorded(dailyStatsQuery);
        monthlyStatsQuery = recorded(monthlyStatsQuery);
        yearlyStatsQuery = recorded(yearlyStatsQuery);
        ledgerAccess = recorded(ledgerAccess);
        ledgerService = recorded(ledgerService);
        inviteService = recorded(inviteService);
        userService = recorded(userService);
        passwordChangeService = recorded(passwordChangeService);
        withdrawalService = recorded(withdrawalService);
    }

    @TestFactory
    Stream<DynamicTest> A는_B의_장부에_닿을_수_없다() {
        return Stream.concat(
                rows().map(row -> dynamicTest(row.label(), () -> verify(row))),
                Stream.of(
                        dynamicTest("구성원 확인: 예외 없이 답하는 isMember와 standing", this::verifyIsMember),
                        dynamicTest("내 정보: 대상 없이 호출자의 것만 답한다", this::verifyOwnInfo),
                        dynamicTest("표시 이름 바꾸기: 대상 없이 호출자의 것만 바꾼다", this::verifyOwnDisplayName),
                        dynamicTest("장부 만들기: 대상 없이 호출자의 장부만 만든다", this::verifyOwnLedgerCreate),
                        dynamicTest("표가 호출자를 받는 공개 메서드를 모두 다룬다", this::verifyTableCoversInventory)));
    }

    /**
     * {@code isMember}와 {@code standing}(#11, #612)은 거부를 예외가 아니라 false와 빈 값으로 답해 표의 줄 모양에 맞지 않는다.
     * 같은 것을 값으로 본다. A는 B의 장부의 지난 구성원도 아니다.
     */
    void verifyIsMember() {
        assertThat(asA(() -> ledgerAccess.isMember(a, ledgerB))).as("A가 B의 장부").isFalse();
        assertThat(ledgerAccess.isMember(a, missing)).as("A가 없는 장부").isFalse();
        assertThat(ledgerAccess.isMember(b, ledgerB)).as("대조: B가 자기 장부").isTrue();
        assertThat(asA(() -> ledgerAccess.standing(a, ledgerB))).as("A가 B의 장부에서의 처지")
                .isEqualTo(LedgerStanding.NONE);
        assertThat(ledgerAccess.standing(a, missing)).as("A가 없는 장부에서의 처지").isEqualTo(LedgerStanding.NONE);
        assertThat(ledgerAccess.standing(b, ledgerB).role()).as("대조: B가 자기 장부의 역할").contains(LedgerRole.OWNER);
        assertThat(TableRows.differences(baseline, snapshot())).as("DB가 그대로다: 어긋난 표와 행(#481)").isEmpty();
    }

    /**
     * 내 정보와 내 장부 목록(#30)은 대상 id를 받지 않아 표의 줄 모양에 맞지 않는다. 호출자 말고 다른 사람을
     * 가리킬 길이 없으므로, A가 부른 결과가 A의 것뿐이고 B의 값이 없는지를 값으로 본다.
     */
    void verifyOwnInfo() {
        UserProfile profile = asA(() -> userService.profile(a));
        assertThat(profile.email()).isEqualTo("a@example.com");
        assertThat(profile.toString()).doesNotContain(secretsOfB);
        List<LedgerMembership> ledgers = asA(() -> ledgerService.memberships(a));
        assertThat(ledgers).extracting(LedgerMembership::ledgerId).containsExactly(ledgerA);
        assertThat(ledgers.toString()).doesNotContain(secretsOfB);
        assertThat(ledgerService.memberships(b)).as("대조: B는 자기 장부").extracting(LedgerMembership::ledgerId)
                .containsExactly(ledgerB);
        List<LedgerSummary> summaries = asA(() -> ledgerService.list(a, false));
        assertThat(summaries).extracting(LedgerSummary::id).containsExactly(ledgerA);
        assertThat(summaries.toString()).doesNotContain(secretsOfB);
        assertThat(asA(() -> ledgerService.list(a, true))).as("삭제된 장부: A가 소유한 것만이라 B의 것은 없다").isEmpty();
        // 비밀번호 바꾸기(#31)도 대상 없이 호출자의 것만 본다. 틀린 현재 비밀번호로는 아무것도 바꾸지 않는다.
        assertThat(asA(() -> userService.checkPasswordChange(a, "password1", "password2")).userId()).isEqualTo(a);
        assertThat(asA(() -> catchThrowable(() -> passwordChangeService.changePassword(a, "wrong-pass1", "password2",
                null)))).isInstanceOf(InvalidRequestException.class);
        // 탈퇴(#502)도 대상 없이 호출자의 것만 본다. 틀린 비밀번호로는 아무것도 바꾸지 않는다.
        WithdrawalPreview preview = asA(() -> userService.withdrawalPreview(a));
        assertThat(preview.blockingLedgers()).isEmpty();
        assertThat(preview.soloLedgers()).extracting(WithdrawalLedger::id).containsExactly(ledgerA);
        assertThat(preview.toString()).doesNotContain(secretsOfB);
        assertThat(asA(() -> catchThrowable(() -> userService.checkWithdrawal(a, "wrong-pass1"))))
                .isInstanceOf(InvalidRequestException.class);
        assertThat(asA(() -> catchThrowable(() -> withdrawalService.withdraw(a, "wrong-pass1"))))
                .isInstanceOf(InvalidRequestException.class);
        assertThat(TableRows.differences(baseline, snapshot())).as("DB가 그대로다: 어긋난 표와 행(#481)").isEmpty();
    }

    /**
     * 표시 이름 바꾸기(#68)도 대상 id를 받지 않는다. A가 부르면 A의 이름만 바뀌고 돌려준 값에 B의 것이 없다.
     * 바꾼 것은 SAVEPOINT로 되돌린다.
     */
    void verifyOwnDisplayName() {
        Throwable failure = rolledBack(() -> {
            UserProfile profile = asA(() -> userService.changeDisplayName(a, "A새이름"));
            assertThat(profile).isEqualTo(new UserProfile("a@example.com", "A새이름"));
            assertThat(jdbc.queryForList("select display_name from users where id in (?, ?) order by email",
                    String.class, a, b)).containsExactly("A새이름", "b");
        });
        assertThat(failure).isNull();
        assertThat(TableRows.differences(baseline, snapshot())).as("DB가 그대로다: 어긋난 표와 행(#481)").isEmpty();
    }

    /**
     * 장부 만들기(#610)도 대상 id를 받지 않는다. A가 부르면 A가 소유자인 새 장부만 생기고 B의 장부와 구성원은 그대로다.
     * 상한을 보는 만들기(#664)도 같다. 만든 것은 SAVEPOINT로 되돌린다.
     */
    void verifyOwnLedgerCreate() {
        Throwable failure = rolledBack(() -> {
            LedgerSummary created = asA(() -> ledgerService.create(a, "A새장부"));
            LedgerSummary limited = asA(() -> ledgerService.createWithinLimit(a, "A새장부2"));
            assertThat(created.toString() + limited).doesNotContain(secretsOfB);
            assertThat(jdbc.queryForList("select user_id from ledger_member where ledger_id in (?, ?)", UUID.class,
                    created.id(), limited.id())).containsExactly(a, a);
            assertThat(ledgerService.list(b, false)).as("대조: B의 장부는 그대로").extracting(LedgerSummary::id)
                    .containsExactly(ledgerB);
        });
        assertThat(failure).isNull();
        assertThat(TableRows.differences(baseline, snapshot())).as("DB가 그대로다: 어긋난 표와 행(#481)").isEmpty();
    }

    /**
     * 새 공개 메서드가 표에서 빠지는 것을 막는다. 앞의 줄이 실패해도 호출은 기록되므로 이 줄은 따로 판정된다.
     * 서비스 클래스가 새로 생기면 {@link #setUp()}에서 감싸고 표에 줄을 더한다.
     */
    void verifyTableCoversInventory() {
        assertThat(calledByA)
                .as("호출자(actorId)를 받는 공개 메서드는 모두 이 표에서 A가 B의 대상으로 불러 봐야 한다. "
                        + "빠진 메서드가 있으면 표에 줄을 더한다")
                .containsAll(ServiceMethodInventoryTest.actorMethodNames());
    }

    /**
     * 다른 장부에 이미 있는 거래 id로 내 장부에 만들기는 "없는 id"와 같을 수 없다(없는 id면 만들어진다).
     * ADR 006 결정 3: B의 거래가 어떤 상태든 답이 같은 고정 문구의 {@link IdConflictException}이고 아무것도 담지 않는다.
     * 거래를 담는 것은 내가 만든 거래의 id에 다른 내용을 보낸 충돌뿐이다.
     */
    @Test
    void B의_거래_id로_A의_장부에_만들면_답이_모두_같고_B의_거래를_담지_않는다() {
        List<IdConflictException> answers = Stream.of(bExpense, bTransfer, bDeleted, bCanceled)
                .map(tx -> catchThrowableOfType(IdConflictException.class, () -> transactionService.create(a, ledgerA,
                        entry(tx.id(), aBank, aFood, 9_999), DEVICE)))
                .toList();

        assertThat(answers).allSatisfy(denied -> {
            assertThat(denied).isExactlyInstanceOf(IdConflictException.class);
            assertThat(denied.current()).isEmpty();
            assertNoSecret(denied);
            assertSameAnswer(denied, answers.getFirst());
        });
        IdConflictException ownIdOtherContent = catchThrowableOfType(IdConflictException.class,
                () -> transactionService.create(a, ledgerA, entry(aExpense.id(), aBank, aFood, 9_999), DEVICE));
        assertThat(ownIdOtherContent.current()).contains(aExpense);
        assertThat(TableRows.differences(baseline, snapshot())).as("DB가 그대로다: 어긋난 표와 행(#481)").isEmpty();
    }

    /** 거부와 별개로, A가 자기 장부를 조회한 결과에 B의 것이 섞이지 않는다. */
    @Test
    void A의_장부_조회에_B의_데이터가_섞이지_않는다() {
        assertThat(accountService.list(a, ledgerA)).extracting(Account::getId)
                .containsExactlyInAnyOrder(aBank, aCash);
        assertThat(categoryService.list(a, ledgerA)).extracting(Category::getLedgerId).containsOnly(ledgerA);
        assertThat(transactionTrashQuery.page(a, ledgerA, null).items()).extracting(TransactionView::id)
                .containsExactly(aDeleted.id());
        assertThat(transactionListQuery.page(a, ledgerA, new WholeLedger(), TransactionFilter.NONE, null, 50).items())
                .extracting(TransactionView::id).containsExactlyInAnyOrder(aExpense.id(), aTransfer.id());
        // 100,000 - 지출 1,100 - 이체 2,200. 삭제한 3,300은 빠진다.
        assertThat(balanceQuery.balances(a, ledgerA))
                .containsOnly(Map.entry(aBank, 96_700L), Map.entry(aCash, 2_200L));
        assertThat(transactionListQuery.dailyTotals(a, ledgerA, NOVEMBER)).containsExactly(new DayTotals(DAY, 0, 1_100));
        assertThat(transactionListQuery.views(a, ledgerA, List.of(bExpense.id(), aExpense.id(), bTransfer.id())))
                .as("id로 고르기는 그 장부의 거래만 준다").extracting(TransactionView::id).containsExactly(aExpense.id());
        assertThat(eventQuery.transactions(a, ledgerA, aEvent, EventTransactionList.BOUND, null, 50).items())
                .extracting(TransactionView::id).containsExactly(aExpense.id());
        assertThat(eventQuery.list(a, ledgerA)).extracting(EventTotal::totalAmount).containsExactly(1_100L);
        MonthlySummary summary = monthlyStatsQuery.monthly(a, ledgerA, NOVEMBER, false);
        assertThat(summary.expense()).isEqualTo(1_100);
        assertThat(summary.income()).isZero();
        assertThat(summary.categories()).extracting(total -> total.categoryId()).containsExactly(aFood);
        assertThat(yearlyStatsQuery.yearly(a, ledgerA, Year.of(2026), false).categories())
                .extracting(total -> total.categoryId()).containsExactly(aFood);
    }

    // ---------------------------------------------------------------- 표

    Stream<Row> rows() {
        return Stream.of(readRows(), createRows(), referenceRows(), changeRows(), removeRows(), orderRows())
                .flatMap(Function.identity());
    }

    /** 조회: 계좌, 카테고리, 거래(지출, 이체, 삭제, 취소), 변경 이력, 휴지통, 잔액, 월 통계, 구성원·소유자 확인. */
    Stream<Row> readRows() {
        return Stream.of(
                denied("조회: 계좌 목록", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> accountService.list(actor, ledger)),
                denied("조회: 카테고리 목록", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> categoryService.list(actor, ledger)),
                denied("조회: 이벤트 목록", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> eventQuery.list(actor, ledger)),
                denied("조회: B의 이벤트 상세", NotLedgerMemberException.class, bEvent,
                        (actor, event) -> eventQuery.detail(actor, ledgerB, event)),
                foreign("조회: A의 장부로 B의 이벤트 상세", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventQuery.detail(actor, ledgerA, event)),
                denied("조회: B의 이벤트 소속 거래", NotLedgerMemberException.class, bEvent,
                        (actor, event) -> eventQuery.transactions(actor, ledgerB, event,
                                EventTransactionList.BOUND, null, 50)),
                foreign("조회: A의 장부로 B의 이벤트 소속 거래", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventQuery.transactions(actor, ledgerA, event,
                                EventTransactionList.BOUND, null, 50)),
                foreign("조회: A의 장부로 B의 이벤트 제외 거래", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventQuery.transactions(actor, ledgerA, event, EventTransactionList.EXCLUDED,
                                null, 50)),
                denied("조회: B의 이벤트에 넣을 수 있는 거래", NotLedgerMemberException.class, bEvent,
                        (actor, event) -> eventQuery.candidates(actor, ledgerB, event, null, 50)),
                foreign("조회: A의 장부로 B의 이벤트에 넣을 수 있는 거래", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventQuery.candidates(actor, ledgerA, event, null, 50)),
                denied("조회: id로 고른 거래", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.views(actor, ledger, List.of(bExpense.id()))),
                denied("조회: 거래(지출)", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.get(actor, tx)),
                denied("조회: 거래(이체)", NotFoundException.class, bTransfer.id(),
                        (actor, tx) -> transactionService.get(actor, tx)),
                denied("조회: 거래(삭제한 것)", NotFoundException.class, bDeleted.id(),
                        (actor, tx) -> transactionService.get(actor, tx)),
                denied("조회: 거래(취소한 것)", NotFoundException.class, bCanceled.id(),
                        (actor, tx) -> transactionService.get(actor, tx)),
                denied("조회: 변경 이력", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.history(actor, tx)),
                denied("조회: 변경 이력(삭제한 거래)", NotFoundException.class, bDeleted.id(),
                        (actor, tx) -> transactionService.history(actor, tx)),
                denied("조회: 변경 이력(B의 장부 경로)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionHistoryQuery.history(actor, ledger, bExpense.id())),
                foreign("조회: A의 장부 경로로 B의 거래 변경 이력", NotFoundException.class, bExpense.id(), aExpense.id(),
                        (actor, tx) -> transactionHistoryQuery.history(actor, ledgerA, tx)),
                denied("조회: 휴지통", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionTrashQuery.page(actor, ledger, null)),
                denied("조회: 거래 목록(달)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new Month(NOVEMBER),
                                TransactionFilter.NONE, null, 50)),
                denied("조회: 거래 목록(하루)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new Day(DAY),
                                TransactionFilter.NONE, null, 50)),
                denied("조회: 거래 목록(장부 전체)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new WholeLedger(),
                                TransactionFilter.NONE, null, 50)),
                denied("조회: 거래 목록(필터)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new Month(NOVEMBER),
                                new TransactionFilter(Set.of(bBank), Set.of(bFood), Set.of(TransactionType.EXPENSE),
                                        null), null, 50)),
                denied("조회: 거래 검색", NotLedgerMemberException.class, ledgerB, (actor, ledger) -> transactionListQuery
                        .search(actor, ledger, new TransactionSearch("B단골식당", DAY, DAY), TransactionFilter.NONE, null)),
                denied("조회: 중복 경고", NotLedgerMemberException.class, ledgerB, (actor, ledger) ->
                        transactionListQuery.duplicates(actor, ledger, DAY, 73_100, "B단골식당", null)),
                denied("조회: 가맹점의 최근 카테고리 제안", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> categorySuggestionQuery.suggest(actor, ledger, "B단골식당")),
                denied("조회: 날짜별 합계(달력)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionListQuery.dailyTotals(actor, ledger, NOVEMBER)),
                denied("조회: 내보내기", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> export(actor, ledger, DAY)),
                denied("조회: 내보내기(장부 전체)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> export(actor, ledger, null)),
                denied("조회: 계좌 잔액", NotLedgerMemberException.class, bBank,
                        (actor, account) -> balanceQuery.balance(actor, account)),
                denied("조회: 장부의 모든 잔액", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> balanceQuery.balances(actor, ledger)),
                denied("조회: 날짜별 합계(통계, 이벤트 제외)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> dailyStatsQuery.daily(actor, ledger, NOVEMBER, true)),
                denied("조회: 월 통계(이벤트 제외)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> monthlyStatsQuery.monthly(actor, ledger, NOVEMBER, true)),
                denied("조회: 연 통계(이벤트 제외)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> yearlyStatsQuery.yearly(actor, ledger, Year.of(2026), true)),
                denied("조회: 월 통계", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> monthlyStatsQuery.monthly(actor, ledger, NOVEMBER, false)),
                denied("조회: 연 통계", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> yearlyStatsQuery.yearly(actor, ledger, Year.of(2026), false)),
                denied("구성원 확인: B의 장부", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> ledgerAccess.requireMember(actor, ledger)),
                denied("구성원 확인과 시간대: B의 장부", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> ledgerAccess.requireMemberZone(actor, ledger)),
                denied("소유자 확인: B의 장부", NotLedgerOwnerException.class, ledgerB,
                        (actor, ledger) -> ledgerAccess.requireOwner(actor, ledger)),
                denied("조회: 구성원의 표시 이름", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> userService.memberDisplayNames(actor, ledger)),
                denied("조회: B의 장부 구성원 목록", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> userService.members(actor, ledger)),
                denied("조회: B의 장부 초대 목록", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> inviteService.list(actor, ledger)));
    }

    /** 생성: B의 장부에 만들기. 요청 내용은 B가 보내면 그대로 통과하는 것이다. */
    Stream<Row> createRows() {
        return Stream.of(
                denied("생성: B의 장부에 초대", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> inviteService.create(actor, ledger, LedgerRole.MEMBER, 1)),
                denied("생성: B의 장부에 계좌", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> accountService.create(actor, ledger, accountCommand("새계좌"))),
                denied("생성: B의 장부에 카테고리", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> categoryService.create(actor, ledger,
                                new CategoryCommand("새분류", CategoryKind.EXPENSE, null))),
                denied("생성: B의 장부에 하위 카테고리", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> categoryService.create(actor, ledger,
                                new CategoryCommand("새하위", CategoryKind.EXPENSE, bFood))),
                denied("생성: B의 장부에 이벤트", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> eventService.create(actor, ledger, eventCommand("새이벤트", DAY.plusDays(7)))),
                denied("생성: B의 장부에 지출", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionService.create(actor, ledger,
                                entry(UUID.randomUUID(), bBank, bFood, 1_000), DEVICE)),
                denied("생성: B의 장부에 지출(재전송 구분)", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionService.createOrReplay(actor, ledger,
                                entry(UUID.randomUUID(), bBank, bFood, 1_000), DEVICE)),
                denied("생성: B의 장부에 이체", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> transactionService.create(actor, ledger,
                                transfer(UUID.randomUUID(), bBank, bCash, 1_000), DEVICE)));
    }

    /**
     * A의 장부에 만들거나 A의 거래를 고치면서 B의 것을 끼워 넣기. 대조는 A가 자기 것을 넣는 요청이다.
     * 거부는 "장부에 없다"는 입력 오류이고, 없는 id를 넣었을 때와 같다.
     */
    Stream<Row> referenceRows() {
        Class<InvalidRequestException> invalid = InvalidRequestException.class;
        return Stream.of(
                foreign("생성: A의 지출에 B의 계좌", invalid, bBank, aCash,
                        (actor, account) -> transactionService.create(actor, ledgerA,
                                entry(UUID.randomUUID(), account, aFood, 1_000), DEVICE)),
                foreign("생성: A의 지출에 B의 카테고리", invalid, bFood, aFood,
                        (actor, category) -> transactionService.create(actor, ledgerA,
                                entry(UUID.randomUUID(), aBank, category, 1_000), DEVICE)),
                foreign("생성: A의 이체에서 보내는 계좌가 B의 계좌", invalid, bBank, aCash,
                        (actor, account) -> transactionService.create(actor, ledgerA,
                                transfer(UUID.randomUUID(), account, aBank, 1_000), DEVICE)),
                foreign("생성: A의 이체에서 받는 계좌가 B의 계좌", invalid, bBank, aCash,
                        (actor, account) -> transactionService.create(actor, ledgerA,
                                transfer(UUID.randomUUID(), aBank, account, 1_000), DEVICE)),
                foreign("생성: A의 지출에 결제한 사람으로 B", invalid, b, a,
                        (actor, payer) -> transactionService.create(actor, ledgerA,
                                new Entry(UUID.randomUUID(), TransactionType.EXPENSE, DAY, null, aBank, aFood, 1_000,
                                        null, null, null, payer), DEVICE)),
                foreign("생성: A의 카테고리의 상위로 B의 카테고리", invalid, bFood, aFood,
                        (actor, parent) -> categoryService.create(actor, ledgerA,
                                new CategoryCommand("A하위", CategoryKind.EXPENSE, parent))),
                foreign("수정: A의 지출을 B의 계좌로", invalid, bBank, aCash,
                        (actor, account) -> transactionService.update(actor, aExpense.id(), aExpense.version(),
                                entry(aExpense.id(), account, aFood, 1_100), DEVICE)),
                foreign("수정: A의 지출을 B의 카테고리로", invalid, bFood, aFood,
                        (actor, category) -> transactionService.update(actor, aExpense.id(), aExpense.version(),
                                entry(aExpense.id(), aBank, category, 1_100), DEVICE)),
                foreign("수정: A의 지출의 결제한 사람을 B로", invalid, b, a,
                        (actor, payer) -> transactionService.update(actor, aExpense.id(), aExpense.version(),
                                new Entry(aExpense.id(), TransactionType.EXPENSE, DAY, null, aBank, aFood, 1_100,
                                        null, null, null, payer), DEVICE)),
                foreign("수정: A의 이체에서 보내는 계좌를 B의 계좌로", invalid, bBank, aBank,
                        (actor, account) -> transactionService.update(actor, aTransfer.id(), aTransfer.version(),
                                transfer(aTransfer.id(), account, aCash, 2_200), DEVICE)),
                foreign("수정: A의 이체에서 받는 계좌를 B의 계좌로", invalid, bBank, aCash,
                        (actor, account) -> transactionService.update(actor, aTransfer.id(), aTransfer.version(),
                                transfer(aTransfer.id(), aBank, account, 2_200), DEVICE)),
                foreign("조회: A의 거래 목록을 B의 계좌로 거름", invalid, bBank, aCash,
                        (actor, account) -> transactionListQuery.page(actor, ledgerA, new Month(NOVEMBER),
                                new TransactionFilter(Set.of(account), Set.of(), Set.of(), null), null, 50)),
                foreign("조회: A의 거래 목록을 B의 카테고리(하위가 있는)로 거름", invalid, bFood, aFood,
                        (actor, category) -> transactionListQuery.page(actor, ledgerA, new Month(NOVEMBER),
                                new TransactionFilter(Set.of(), Set.of(category), Set.of(), null), null, 50)),
                foreign("조회: A의 거래 검색을 B의 계좌로 거름", invalid, bBank, aCash,
                        (actor, account) -> transactionListQuery.search(actor, ledgerA, new TransactionSearch(null,
                                null, null), new TransactionFilter(Set.of(account), Set.of(), Set.of(), null), null)));
    }

    /** 수정·취소. version은 지금 값이고 요청 내용은 B가 보내면 통과하는 것이다. */
    Stream<Row> changeRows() {
        return Stream.of(
                denied("수정: B의 장부 이름", NotLedgerMemberException.class, ledgerB,
                        (actor, ledger) -> ledgerService.rename(actor, ledger, "바꾼장부")),
                // 대조: B의 장부에는 B(소유자)뿐이라 B가 자신을 바꾸려는 상태 오류까지 간다.
                denied("권한 바꾸기: B의 장부의 B", NotLedgerMemberException.class, ledgerB,
                        InvalidStateException.class,
                        (actor, ledger) -> ledgerService.changeRole(actor, ledger, b, LedgerRole.VIEWER)),
                denied("권한 바꾸기(응답 포함): B의 장부의 B", NotLedgerMemberException.class, ledgerB,
                        InvalidStateException.class,
                        (actor, ledger) -> userService.changeMemberRole(actor, ledger, b, LedgerRole.VIEWER)),
                // 다른 장부의 사용자 id는 경로의 장부 안에서 찾지 못해 없는 사용자와 같다(ADR 009 결정 2). 대조: A의 장부에는
                // A(소유자)뿐이라 A가 자신을 바꾸려는 상태 오류까지 간다.
                new Row("권한 바꾸기: A의 장부로 B", NotFoundException.class, b,
                        (actor, user) -> ledgerService.changeRole(actor, ledgerA, user, LedgerRole.VIEWER), a, a,
                        InvalidStateException.class),
                new Row("권한 바꾸기(응답 포함): A의 장부로 B", NotFoundException.class, b,
                        (actor, user) -> userService.changeMemberRole(actor, ledgerA, user, LedgerRole.VIEWER), a, a,
                        InvalidStateException.class),
                denied("초대 취소: B의 초대", NotLedgerMemberException.class, bInvite.getId(),
                        (actor, invite) -> inviteService.cancel(actor, ledgerB, invite)),
                // 다른 장부의 초대 id는 경로의 장부 안에서 찾지 못해 없는 초대와 같다(#616). 대조: A는 자기 초대를 취소한다.
                foreign("초대 취소: A의 장부로 B의 초대", NotFoundException.class, bInvite.getId(), aInvite,
                        (actor, invite) -> inviteService.cancel(actor, ledgerA, invite)),
                // 나가기·내보내기·소유권 넘기기(#615). 대조: B의 장부에는 B(소유자)뿐이라 B가 받는 상태 오류까지 간다.
                denied("나가기: B의 장부", NotLedgerMemberException.class, ledgerB, OwnerMustTransferException.class,
                        (actor, ledger) -> ledgerService.leave(actor, ledger)),
                denied("내보내기: B의 장부의 B", NotLedgerMemberException.class, ledgerB, InvalidStateException.class,
                        (actor, ledger) -> ledgerService.remove(actor, ledger, b)),
                denied("소유권 넘기기: B의 장부를 B에게", NotLedgerMemberException.class, ledgerB,
                        InvalidStateException.class,
                        (actor, ledger) -> ledgerService.transferOwnership(actor, ledger, b)),
                // 장부 삭제·복구(#614). 대조: B에게는 이 장부뿐이라 삭제는 마지막 장부, 복구는 삭제되지 않은 장부의 상태 오류까지 간다.
                denied("삭제: B의 장부", NotLedgerMemberException.class, ledgerB, LastLedgerException.class,
                        (actor, ledger) -> ledgerService.delete(actor, ledger)),
                denied("복구: B의 장부", NotLedgerMemberException.class, ledgerB, InvalidStateException.class,
                        (actor, ledger) -> ledgerService.restore(actor, ledger)),
                // 다른 장부의 사용자 id는 경로의 장부 안에서 찾지 못해 없는 사용자와 같다. 경로의 값이면 404, 본문의 값(받는
                // 사람)이면 그 입력란의 NOT_FOUND다(계약 3절). 대조: A가 자신을 고르면 상태 오류까지 간다.
                new Row("내보내기: A의 장부로 B", NotFoundException.class, b,
                        (actor, user) -> ledgerService.remove(actor, ledgerA, user), a, a,
                        InvalidStateException.class),
                new Row("소유권 넘기기: A의 장부를 B에게", InvalidRequestException.class, b,
                        (actor, user) -> ledgerService.transferOwnership(actor, ledgerA, user), a, a,
                        InvalidStateException.class),
                denied("수정: B의 계좌", NotLedgerMemberException.class, bBank,
                        (actor, account) -> accountService.update(actor, ledgerB, account, accountCommand("바꾼이름"))),
                foreign("수정: A의 장부로 B의 계좌", NotLedgerMemberException.class, bBank, aCash,
                        (actor, account) -> accountService.update(actor, ledgerA, account, accountCommand("바꾼이름"))),
                denied("숨기기: B의 계좌", NotLedgerMemberException.class, bBank,
                        (actor, account) -> accountService.setHidden(actor, ledgerB, account, true)),
                foreign("숨기기: A의 장부로 B의 계좌", NotLedgerMemberException.class, bBank, aCash,
                        (actor, account) -> accountService.setHidden(actor, ledgerA, account, true)),
                denied("수정: B의 카테고리 이름", NotLedgerMemberException.class, bFood,
                        (actor, category) -> categoryService.rename(actor, ledgerB, category, "바꾼이름")),
                foreign("수정: A의 장부로 B의 카테고리 이름", NotLedgerMemberException.class, bFood, aFood,
                        (actor, category) -> categoryService.rename(actor, ledgerA, category, "바꾼이름")),
                denied("수정: B의 이벤트", NotLedgerMemberException.class, bEvent,
                        (actor, event) -> eventService.update(actor, ledgerB, event, eventCommand("바꾼이름", DAY))),
                foreign("수정: A의 장부로 B의 이벤트", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventService.update(actor, ledgerA, event, eventCommand("바꾼이름", DAY))),
                denied("수정: B의 지출", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.update(actor, tx, bExpense.version(),
                                entry(tx, bCash, bFood, 1), DEVICE)),
                denied("수정: B의 이체", NotFoundException.class, bTransfer.id(),
                        (actor, tx) -> transactionService.update(actor, tx, bTransfer.version(),
                                transfer(tx, bCash, bBank, 1), DEVICE)),
                denied("수정: B의 지출을 A의 계좌·카테고리로", NotFoundException.class, bExpense.id(),
                        InvalidRequestException.class,
                        (actor, tx) -> transactionService.update(actor, tx, bExpense.version(),
                                entry(tx, aBank, aFood, 1), DEVICE)),
                denied("취소: B의 지출", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.cancel(actor, tx, bExpense.version(), DEVICE)),
                denied("취소: B의 이체", NotFoundException.class, bTransfer.id(),
                        (actor, tx) -> transactionService.cancel(actor, tx, bTransfer.version(), DEVICE)),
                denied("취소 되돌리기: B의 취소한 거래", NotFoundException.class, bCanceled.id(),
                        (actor, tx) -> transactionService.uncancel(actor, tx, bCanceled.version(), DEVICE)),
                denied("이벤트 소속: B의 지출을 B의 이벤트에", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> eventService.changeTransactionEvent(actor, tx, bExpense.version(),
                                EventMode.INCLUDED, bEvent, DEVICE)),
                denied("이벤트 소속: B의 지출을 빼기", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.changeEvent(actor, tx, bExpense.version(),
                                EventMode.EXCLUDED, null, DEVICE, (ledger, event) -> { })),
                // 본문의 하위 id만 B의 것이다(계약 3절: 400 eventId:NOT_FOUND). 대조는 A의 이벤트에 넣는 것이다.
                foreign("이벤트 소속: A의 지출을 B의 이벤트에", InvalidRequestException.class, bEvent, aEvent,
                        (actor, event) -> eventService.changeTransactionEvent(actor, aExpense.id(),
                                aExpense.version(), EventMode.INCLUDED, event, DEVICE)));
    }

    /** 삭제·복원. */
    Stream<Row> removeRows() {
        return Stream.of(
                denied("삭제: B의 계좌(거래 없음)", NotLedgerMemberException.class, bEmptyAccount,
                        (actor, account) -> accountService.delete(actor, ledgerB, account)),
                // 대조: A의 장부로 A의 계좌는 거래가 있다는 데까지 간다.
                new Row("삭제: A의 장부로 B의 계좌(거래 없음)", NotLedgerMemberException.class, bEmptyAccount,
                        (actor, account) -> accountService.delete(actor, ledgerA, account), a, aBank,
                        AccountHasTransactionsException.class),
                denied("삭제: B의 카테고리(거래 없음)", NotLedgerMemberException.class, bSpare,
                        (actor, category) -> categoryService.delete(actor, ledgerB, category, null, DEVICE)),
                foreign("삭제: A의 장부로 B의 카테고리", NotLedgerMemberException.class, bSpare, aFood,
                        (actor, category) -> categoryService.delete(actor, ledgerA, category, null, DEVICE)),
                // 옮길 곳만 B의 것이다. 대조는 A의 미분류로 옮기는 것이다.
                foreign("삭제: A의 카테고리를 B의 카테고리로 옮기며", InvalidRequestException.class, bFood, aUncategorized,
                        (actor, target) -> categoryService.delete(actor, ledgerA, aFood, target, DEVICE)),
                denied("삭제 전 거래 수: B의 카테고리", NotLedgerMemberException.class, bFood,
                        (actor, category) -> categoryService.countAffectedTransactions(actor, ledgerB, category)),
                denied("삭제: B의 이벤트", NotLedgerMemberException.class, bEvent,
                        (actor, event) -> eventService.delete(actor, ledgerB, event)),
                foreign("삭제: A의 장부로 B의 이벤트", NotLedgerMemberException.class, bEvent, aEvent,
                        (actor, event) -> eventService.delete(actor, ledgerA, event)),
                denied("삭제: B의 지출", NotFoundException.class, bExpense.id(),
                        (actor, tx) -> transactionService.delete(actor, tx, bExpense.version(), DEVICE)),
                denied("삭제: B의 이체", NotFoundException.class, bTransfer.id(),
                        (actor, tx) -> transactionService.delete(actor, tx, bTransfer.version(), DEVICE)),
                denied("삭제: B의 취소한 거래", NotFoundException.class, bCanceled.id(),
                        (actor, tx) -> transactionService.delete(actor, tx, bCanceled.version(), DEVICE)),
                denied("복원: B의 삭제한 거래", NotFoundException.class, bDeleted.id(),
                        (actor, tx) -> transactionService.restore(actor, tx, bDeleted.version(), DEVICE)),
                denied("완전 삭제: B의 삭제한 거래", NotFoundException.class, bDeleted.id(),
                        (actor, tx) -> transactionService.purge(actor, tx, bDeleted.version())));
    }

    /**
     * 권한 확인이 다른 검사보다 먼저다. B가 보내면 대상의 상태나 입력 오류를 알려 주는 요청도
     * A에게는 없는 대상과 똑같이 답한다. 대조 칸은 B가 받는 오류다.
     */
    Stream<Row> orderRows() {
        Class<NotLedgerMemberException> notMember = NotLedgerMemberException.class;
        Class<NotFoundException> notFound = NotFoundException.class;
        Class<InvalidRequestException> invalid = InvalidRequestException.class;
        Class<InvalidStateException> state = InvalidStateException.class;
        return Stream.of(
                denied("순서: 거래가 있는 B의 계좌 삭제", notMember, bBank, AccountHasTransactionsException.class,
                        (actor, account) -> accountService.delete(actor, ledgerB, account)),
                denied("순서: B의 계좌를 값 없이 숨기기", notMember, bBank, invalid,
                        (actor, account) -> accountService.setHidden(actor, ledgerB, account, null)),
                denied("순서: B의 카테고리를 그 하위로 옮기며 삭제", notMember, bFood, invalid,
                        (actor, category) -> categoryService.delete(actor, ledgerB, category, bLunch, DEVICE)),
                denied("순서: B의 미분류 이름 바꾸기", notMember, bUncategorized, state,
                        (actor, category) -> categoryService.rename(actor, ledgerB, category, "바꾼이름")),
                denied("순서: B의 미분류 삭제", notMember, bUncategorized, state,
                        (actor, category) -> categoryService.delete(actor, ledgerB, category, null, DEVICE)),
                denied("순서: B의 계좌를 빈 요청으로 수정", notMember, bBank, invalid,
                        (actor, account) -> accountService.update(actor, ledgerB, account, null)),
                denied("순서: B의 이벤트를 빈 요청으로 수정", notMember, bEvent, invalid,
                        (actor, event) -> eventService.update(actor, ledgerB, event, null)),
                // 대조: A의 장부로 A의 이벤트를 빈 요청으로 고치면 입력 오류다. 다른 장부의 이벤트는 검증보다 404가 먼저다.
                new Row("순서: A의 장부로 B의 이벤트를 빈 요청으로 수정", notMember, bEvent,
                        (actor, event) -> eventService.update(actor, ledgerA, event, null), a, aEvent, invalid),
                // B에게는 기간이 겹친다(OVERLAP)고 알리는 요청이다. A에게는 B의 이벤트 기간이 드러나지 않는다.
                denied("순서: B의 장부에 B의 이벤트와 겹치는 이벤트", notMember, ledgerB, invalid,
                        (actor, ledger) -> eventService.create(actor, ledger, eventCommand("겹침", DAY))),
                denied("순서: B의 카테고리를 빈 이름으로", notMember, bFood, invalid,
                        (actor, category) -> categoryService.rename(actor, ledgerB, category, " ")),
                denied("순서: B의 장부에 빈 계좌 요청", notMember, ledgerB, invalid,
                        (actor, ledger) -> accountService.create(actor, ledger, null)),
                denied("순서: B의 장부에 빈 카테고리 요청", notMember, ledgerB, invalid,
                        (actor, ledger) -> categoryService.create(actor, ledger, null)),
                denied("순서: B의 장부에 빈 거래 요청", notMember, ledgerB, invalid,
                        (actor, ledger) -> transactionService.create(actor, ledger, null, DEVICE)),
                denied("순서: B의 장부 월 통계를 달 없이", notMember, ledgerB, invalid,
                        (actor, ledger) -> monthlyStatsQuery.monthly(actor, ledger, null, false)),
                denied("순서: B의 장부 월 통계를 범위 밖 달로", notMember, ledgerB, invalid,
                        (actor, ledger) -> monthlyStatsQuery.monthly(actor, ledger, YearMonth.of(1999, 12), false)),
                denied("순서: B의 장부 연 통계를 해 없이", notMember, ledgerB, invalid,
                        (actor, ledger) -> yearlyStatsQuery.yearly(actor, ledger, null, false)),
                denied("순서: B의 장부 연 통계를 범위 밖 해로", notMember, ledgerB, invalid,
                        (actor, ledger) -> yearlyStatsQuery.yearly(actor, ledger, Year.of(1999), false)),
                denied("순서: B의 장부 거래 목록을 범위 밖 limit으로", notMember, ledgerB, invalid,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new Month(NOVEMBER),
                                TransactionFilter.NONE, null, 0)),
                denied("순서: B의 장부 거래 목록을 없는 계좌로 거름", notMember, ledgerB, invalid,
                        (actor, ledger) -> transactionListQuery.page(actor, ledger, new Month(NOVEMBER),
                                new TransactionFilter(Set.of(missing), Set.of(), Set.of(), null), null, 50)),
                denied("순서: B의 장부를 조건 없이 검색", notMember, ledgerB, invalid, (actor, ledger) -> transactionListQuery
                        .search(actor, ledger, new TransactionSearch(null, null, null), TransactionFilter.NONE, null)),
                denied("순서: B의 장부에 101자 가맹점으로 중복 경고", notMember, ledgerB, invalid, (actor, ledger) ->
                        transactionListQuery.duplicates(actor, ledger, DAY, 73_100, "가".repeat(101), null)),
                denied("순서: B의 장부에 101자 가맹점으로 카테고리 제안", notMember, ledgerB, invalid,
                        (actor, ledger) -> categorySuggestionQuery.suggest(actor, ledger, "가".repeat(101))),
                denied("순서: B의 장부 날짜별 합계를 범위 밖 달로", notMember, ledgerB, invalid,
                        (actor, ledger) -> transactionListQuery.dailyTotals(actor, ledger, YearMonth.of(1999, 12))),
                denied("순서: B의 장부 날짜별 합계(이벤트 제외)를 달 없이", notMember, ledgerB, invalid,
                        (actor, ledger) -> dailyStatsQuery.daily(actor, ledger, null, true)),
                denied("순서: B의 장부 날짜별 합계(이벤트 제외)를 범위 밖 달로", notMember, ledgerB, invalid,
                        (actor, ledger) -> dailyStatsQuery.daily(actor, ledger, YearMonth.of(1999, 12), true)),
                denied("순서: B의 지출을 낡은 version으로 취소", notFound, bExpense.id(), StaleVersionException.class,
                        (actor, tx) -> transactionService.cancel(actor, tx, bExpense.version() + 1, DEVICE)),
                denied("순서: B의 지출을 빈 요청으로 수정", notFound, bExpense.id(), invalid,
                        (actor, tx) -> transactionService.update(actor, tx, bExpense.version(), null, DEVICE)),
                denied("순서: B의 취소한 거래를 다시 취소", notFound, bCanceled.id(), state,
                        (actor, tx) -> transactionService.cancel(actor, tx, bCanceled.version(), DEVICE)),
                denied("순서: B의 삭제한 거래를 수정", notFound, bDeleted.id(), state,
                        (actor, tx) -> transactionService.update(actor, tx, bDeleted.version(),
                                entry(tx, bBank, bFood, 1), DEVICE)),
                denied("순서: B의 삭제한 거래를 다시 삭제", notFound, bDeleted.id(), state,
                        (actor, tx) -> transactionService.delete(actor, tx, bDeleted.version(), DEVICE)),
                denied("순서: B의 삭제하지 않은 거래를 복원", notFound, bExpense.id(), state,
                        (actor, tx) -> transactionService.restore(actor, tx, bExpense.version(), DEVICE)),
                denied("순서: B의 삭제하지 않은 거래를 완전 삭제", notFound, bExpense.id(), state,
                        (actor, tx) -> transactionService.purge(actor, tx, bExpense.version())),
                denied("순서: B의 취소하지 않은 거래를 되돌리기", notFound, bExpense.id(), state,
                        (actor, tx) -> transactionService.uncancel(actor, tx, bExpense.version(), DEVICE)),
                denied("순서: B의 취소한 거래를 낡은 version으로 되돌리기", notFound, bCanceled.id(),
                        StaleVersionException.class,
                        (actor, tx) -> transactionService.uncancel(actor, tx, bCanceled.version() - 1, DEVICE)),
                denied("순서: B의 취소한 거래를 형식이 틀린 기기 값으로 되돌리기", notFound, bCanceled.id(), invalid,
                        (actor, tx) -> transactionService.uncancel(actor, tx, bCanceled.version(), MALFORMED_DEVICE)),
                denied("순서: B의 장부에 형식이 틀린 기기 값으로 지출", notMember, ledgerB, invalid,
                        (actor, ledger) -> transactionService.create(actor, ledger,
                                entry(UUID.randomUUID(), bBank, bFood, 1_000), MALFORMED_DEVICE)),
                denied("순서: B의 지출을 형식이 틀린 기기 값으로 수정", notFound, bExpense.id(), invalid,
                        (actor, tx) -> transactionService.update(actor, tx, bExpense.version(),
                                entry(tx, bCash, bFood, 1), MALFORMED_DEVICE)),
                denied("순서: B의 지출을 형식이 틀린 기기 값으로 취소", notFound, bExpense.id(), invalid,
                        (actor, tx) -> transactionService.cancel(actor, tx, bExpense.version(), MALFORMED_DEVICE)),
                denied("순서: B의 지출을 형식이 틀린 기기 값으로 삭제", notFound, bExpense.id(), invalid,
                        (actor, tx) -> transactionService.delete(actor, tx, bExpense.version(), MALFORMED_DEVICE)),
                denied("순서: B의 삭제한 거래를 형식이 틀린 기기 값으로 복원", notFound, bDeleted.id(), invalid,
                        (actor, tx) -> transactionService.restore(actor, tx, bDeleted.version(), MALFORMED_DEVICE)));
    }

    // ---------------------------------------------------------------- 확인

    void verify(Row row) {
        Throwable denied = asA(() -> catchThrowable(() -> row.call().run(a, row.target())));
        assertThat(denied).as("A가 B의 대상으로 요청").isExactlyInstanceOf(row.expected());
        assertNoSecret(denied);

        Throwable absent = catchThrowable(() -> row.call().run(a, missing));
        assertThat(absent).as("A가 없는 id로 요청").isNotNull();
        assertSameAnswer(denied, absent);

        assertThat(TableRows.differences(baseline, snapshot())).as("거부한 뒤 DB: 어긋난 표와 행(#481)").isEmpty();

        Throwable control = rolledBack(() -> row.call().run(row.controlActor(), row.controlTarget()));
        if (row.controlExpected() == null) {
            assertThat(control).as("대조: 권한이 있는 쪽의 같은 요청").isNull();
        } else {
            assertThat(control).as("대조: 권한이 있는 쪽이 받는 오류").isExactlyInstanceOf(row.controlExpected());
        }
        assertThat(TableRows.differences(baseline, snapshot())).as("대조 요청을 되돌린 뒤 DB: 어긋난 표와 행(#481)").isEmpty();
    }

    /** P-903: 예외의 종류와 메시지가 같아 둘을 구분할 수 없다. */
    static void assertSameAnswer(Throwable denied, Throwable other) {
        assertThat(denied.getClass()).isEqualTo(other.getClass());
        assertThat(denied.getMessage()).isEqualTo(other.getMessage());
    }

    void assertNoSecret(Throwable denied) {
        assertThat(String.valueOf(denied.getMessage())).doesNotContain(secretsOfB);
        assertThat(denied.getCause()).isNull();
    }

    /** 거부 단계의 요청만 기록한다. 없는 id로 한 요청과 대조 요청은 "표가 다뤘다"로 치지 않는다. */
    <T> T asA(Supplier<T> request) {
        recording = true;
        try {
            return request.get();
        } finally {
            recording = false;
        }
    }

    /** 서비스를 감싸, 거부 단계에서 A가 부른 메서드를 "클래스.메서드"로 적어 둔다. 동작은 바꾸지 않는다. */
    @SuppressWarnings("unchecked")
    <T> T recorded(T service) {
        String type = AopUtils.getTargetClass(service).getSimpleName();
        ProxyFactory factory = new ProxyFactory(service);
        factory.setProxyTargetClass(true);
        factory.addAdvice((MethodInterceptor) invocation -> {
            Object[] arguments = invocation.getArguments();
            if (recording && arguments.length > 0 && a.equals(arguments[0])) {
                calledByA.add(type + "." + invocation.getMethod().getName());
            }
            return invocation.proceed();
        });
        return (T) factory.getProxy();
    }

    /** 요청을 실행하고 SAVEPOINT로 되돌린다. 영속성 컨텍스트도 비워 다음 줄이 DB에서 다시 읽게 한다. */
    Throwable rolledBack(Request request) {
        entityManager.flush();
        jdbc.execute("SAVEPOINT cross_ledger_control");
        try {
            return catchThrowable(() -> {
                request.run();
                entityManager.flush();
            });
        } finally {
            jdbc.execute("ROLLBACK TO SAVEPOINT cross_ledger_control");
            entityManager.clear();
        }
    }

    /** flyway 이력을 뺀 모든 테이블의 모든 행. 새 테이블이 생겨도 자동으로 들어간다. */
    Map<String, List<Map<String, Object>>> snapshot() {
        entityManager.flush();
        return TableRows.snapshot(jdbc);
    }

    // ---------------------------------------------------------------- 도우미

    UUID category(UUID actor, UUID ledgerId, String name, CategoryKind kind, UUID parentId) {
        return categoryService.create(actor, ledgerId, new CategoryCommand(name, kind, parentId)).getId();
    }

    /** 그날 10시부터 이틀. 겹치지 않는 날을 골라 부른다. */
    static EventCommand eventCommand(String name, LocalDate start) {
        return new EventCommand(name, start, LocalTime.of(10, 0), start.plusDays(2), LocalTime.of(10, 0), true);
    }

    static AccountCommand accountCommand(String name) {
        return new AccountCommand(name, AccountType.BANK, 0, OPENING);
    }

    static TransactionCommand entry(UUID id, UUID accountId, UUID categoryId, long amount) {
        return new Entry(id, TransactionType.EXPENSE, DAY, null, accountId, categoryId, amount, null, null, null,
                null);
    }

    static TransactionCommand transfer(UUID id, UUID fromAccountId, UUID toAccountId, long amount) {
        return new Transfer(id, DAY, null, fromAccountId, toAccountId, amount, null);
    }

    /** A가 B의 대상에 요청한다. 대조는 B가 같은 요청을 하는 것이고 통과해야 한다. */
    Row denied(String label, Class<? extends Throwable> expected, UUID target, Call call) {
        return new Row(label, expected, target, call, b, target, null);
    }

    /** 대조에서 B도 오류를 받는 요청. 그 오류는 A에게 보이면 안 되는 정보다. */
    Row denied(String label, Class<? extends Throwable> expected, UUID target,
               Class<? extends Throwable> controlExpected, Call call) {
        return new Row(label, expected, target, call, b, target, controlExpected);
    }

    /** 내보내기 조회를 끝까지 돌리고 받은 거래는 버린다(#354). {@code on}이 없으면 장부 전체다. */
    void export(UUID actorId, UUID ledgerId, LocalDate on) {
        ExportSink discard = new ExportSink() {
            @Override
            public void begin(LocalDate first, LocalDate last) {
            }

            @Override
            public void write(ExportedTransaction transaction) {
            }
        };
        try {
            if (on == null) {
                transactionExportQuery.exportAll(actorId, ledgerId, discard);
            } else {
                transactionExportQuery.export(actorId, ledgerId, on, on, discard);
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** A가 자기 장부의 요청에 B의 것을 넣는다. 대조는 A가 자기 것(own)을 넣는 것이다. */
    Row foreign(String label, Class<? extends Throwable> expected, UUID target, UUID own, Call call) {
        return new Row(label, expected, target, call, a, own, null);
    }

    /**
     * 표의 한 줄.
     *
     * @param expected        A가 받아야 하는 예외
     * @param target          B의 대상(장부, 계좌, 카테고리, 거래, 사용자) id
     * @param controlExpected 대조 요청이 받는 예외. null이면 통과한다
     */
    record Row(String label, Class<? extends Throwable> expected, UUID target, Call call,
               UUID controlActor, UUID controlTarget, Class<? extends Throwable> controlExpected) {
    }

    @FunctionalInterface
    interface Call {
        void run(UUID actorId, UUID targetId);
    }

    @FunctionalInterface
    interface Request {
        void run();
    }
}
