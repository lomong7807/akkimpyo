package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.account.Account;
import app.accountbook.account.AccountType;
import app.accountbook.category.Category;
import app.accountbook.category.CategoryCommand;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryService;
import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionLog;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.TestDeletionLog;
import app.accountbook.event.EventCommand;
import app.accountbook.event.EventService;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerService;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.ChangeAction;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
import app.accountbook.user.WithdrawnUsers;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 탈퇴 영구 삭제(#506, F-020, P-110, ADR 001·007). 계정마다 실제로 커밋해야 하므로 테스트 트랜잭션 없이 돌고, 남은 행은 끝에
 * 지운다. 작업은 고정 시계로 직접 만들어 부른다(예약 실행은 테스트 설정이 끈다). 공유 장부는 2단계 전이라 ledger_member 행을 직접
 * 넣는다.
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Timeout(60)
class WithdrawalPurgeTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    /** 마지막 취소 가능일. 서울 2027-01-01 00:00(2026-12-31T15:00:00Z)부터 지운다. */
    private static final LocalDate LAST_DAY = LocalDate.of(2026, 12, 31);
    private static final Instant NEXT_DAY = Instant.parse("2026-12-31T15:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    private static final String PASSWORD = "password1";
    private static final String NAME = "탈퇴표식";
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** 이 트랜잭션을 기다리는 연결이 있다. */
    private static final String BLOCKED_BY_THIS = """
            select exists (select 1 from pg_locks where not granted and pg_backend_pid() = any (pg_blocking_pids(pid)))
            """;
    /** 이 트랜잭션을 기다리는 연결을 또 다른 연결이 기다린다. */
    private static final String BLOCKED_BEHIND_WAITER = """
            select exists (select 1 from pg_locks waiter
                             join pg_locks first on first.pid = any (pg_blocking_pids(waiter.pid))
                            where not waiter.granted and not first.granted
                              and pg_backend_pid() = any (pg_blocking_pids(first.pid)))
            """;
    /** 이 표의 이 칸을 가리키는 FK 칸(복합 FK면 그 칸에 대응하는 칸). */
    private static final String REFERENCES = """
            select fk.table_name, fk.column_name
              from information_schema.referential_constraints rc
              join information_schema.key_column_usage fk
                on fk.constraint_schema = rc.constraint_schema and fk.constraint_name = rc.constraint_name
              join information_schema.key_column_usage pk
                on pk.constraint_schema = rc.unique_constraint_schema and pk.constraint_name = rc.unique_constraint_name
               and pk.ordinal_position = fk.position_in_unique_constraint
             where rc.constraint_schema = current_schema() and pk.table_name = ? and pk.column_name = 'id'
             order by fk.table_name, fk.column_name
            """;

    @Autowired WithdrawnUsers withdrawnUsers;
    @Autowired UserService userService;
    @Autowired SecurityAudit audit;
    @Autowired CategoryService categoryService;
    @Autowired EventService eventService;
    @Autowired RefreshTokenService refreshTokens;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient jdbcClient;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired DeletionLog deletionLog;
    @Autowired LedgerService ledgerService;

    private final List<UUID> userIds = new ArrayList<>();
    private final List<String> emails = new ArrayList<>();
    private final List<UUID> ledgerIds = new ArrayList<>();
    private CompletableFuture<WithdrawalPurge.Result> purge;
    private CompletableFuture<Void> exit;

    /**
     * 다른 스레드가 끝난 뒤 지운다. 장부의 내용, 초대, 구성원, 지난 구성원 기록, 장부, 그다음 재설정 토큰, 동의 기록, 지난 구성원
     * 기록, 만든 초대, 계열과 사용자 순이다.
     */
    @AfterEach
    void deleteCommittedRows() {
        for (CompletableFuture<?> other : new CompletableFuture<?>[] {purge, exit}) {
            if (other != null) {
                other.handle((result, error) -> null).orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join();
            }
        }
        for (UUID ledgerId : ledgerIds) {
            jdbc.update("delete from change_log where ledger_id = ?", ledgerId);
            jdbc.update("delete from transaction where ledger_id = ?", ledgerId);
            jdbc.update("delete from event where ledger_id = ?", ledgerId);
            jdbc.update("delete from account where ledger_id = ?", ledgerId);
            jdbc.update("delete from category where ledger_id = ? and parent_id is not null", ledgerId);
            jdbc.update("delete from category where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger_invite where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger_past_member where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger where id = ?", ledgerId);
        }
        emails.forEach(email -> jdbc.update("delete from security_audit_event"
                + " where kind = 'WITHDRAWAL_PURGE' and email_hash = ?", sha256Hex(email)));
        userIds.forEach(userId -> {
            jdbc.update("delete from password_reset_token where user_id = ?", userId);
            jdbc.update("delete from user_consent where user_id = ?", userId);
            jdbc.update("delete from ledger_past_member where user_id = ?", userId);
            jdbc.update("delete from ledger_invite where created_by = ?", userId);
            RefreshTokenRows.deleteUser(jdbc, userId);
        });
    }

    /** 서울 날짜로 마지막 취소 가능일 당일(23:59:59)까지는 아직 취소할 수 있어 두고, 다음 날 0시부터 지운다(P-110). */
    @ParameterizedTest
    @CsvSource({"2026-12-31T14:59:59Z, false", "2026-12-31T15:00:00Z, true"})
    void 마지막_취소_가능일이_서울_날짜로_오늘보다_앞인_계정만_지운다(Instant now, boolean purged) {
        User withdrawn = signUp("boundary");
        UUID ledgerId = fixtures.personalLedgerId(withdrawn);
        User active = signUp("active");
        withdraw(withdrawn, LAST_DAY);

        WithdrawalPurge.Result result = purgeAt(now).purgeDue();

        assertThat(result).isEqualTo(new WithdrawalPurge.Result(purged ? 1 : 0, 0, List.of()));
        assertThat(exists("users", withdrawn.getId())).isEqualTo(!purged);
        assertThat(exists("ledger", ledgerId)).isEqualTo(!purged);
        assertThat(exists("users", active.getId())).as("탈퇴하지 않은 사용자").isTrue();
        assertThat(TestDeletionLog.writtenFor(withdrawn.getId())).as("지운 계정만 커밋 뒤에 기록한다(#140)")
                .isEqualTo(purged ? List.of(new DeletionRecord(DeletionKind.WITHDRAWAL_PURGE, withdrawn.getId(), now))
                        : List.of());
    }

    /**
     * 변경 이력 → 거래(라인은 FK cascade) → 계좌 → 카테고리(하위 먼저) → 구성원 → 장부, 그다음 refresh 토큰과 계열, 비밀번호
     * 재설정 토큰, 가입 때 넣은 약관 동의 기록(FK cascade 없음), 마지막으로 사용자다. 처리방침상 동의 기록은 탈퇴 때 지운다.
     * 지운 뒤 information_schema의 FK 목록을 돌며 사용자와 장부를 가리키는 행이 어느 표에도 없는지 본다.
     */
    @Test
    void 혼자_쓰던_장부의_모든_행과_계열과_사용자를_지우고_가리키는_행이_남지_않는다() {
        User user = signUp("solo");
        UUID ledgerId = fixtures.personalLedgerId(user);
        UUID second = soloLedger(user, "두 번째 장부");
        Account cash = fixtures.account(user, ledgerId, "현금", AccountType.CASH, 10_000, DAY);
        Account bank = fixtures.account(user, ledgerId, "통장", AccountType.BANK, 0, DAY);
        Category food = categoryService.create(user.getId(), ledgerId,
                new CategoryCommand("모임비", CategoryKind.EXPENSE, null));
        Category lunch = categoryService.create(user.getId(), ledgerId,
                new CategoryCommand("점심", CategoryKind.EXPENSE, food.getId()));
        fixtures.expense(user, ledgerId, cash.getId(), lunch.getId(), DAY, 9_000);
        fixtures.transfer(user, ledgerId, cash.getId(), bank.getId(), DAY, 1_000);
        fixtures.delete(user, fixtures.expense(user, ledgerId, cash.getId(), lunch.getId(), DAY, 500));
        fixtures.purgeRecord(UUID.randomUUID(), ledgerId, ChangeAction.PURGE, user.getId());
        eventService.create(user.getId(), ledgerId, new EventCommand("여행", DAY, LocalTime.of(9, 0),
                DAY.plusDays(1), LocalTime.of(18, 0), true));
        refreshTokens.issue(user.getId());
        refreshTokens.issue(user.getId());
        resetToken(user);
        invite(ledgerId, user, null);
        invite(second, user, "CANCELED");
        withdraw(user, LAST_DAY);
        List<UUID> families = jdbc.queryForList("select id from refresh_token_family where user_id = ?", UUID.class,
                user.getId());
        assertThat(count("transaction_line", "ledger_id", ledgerId)).as("지우기 전").isEqualTo(4);
        assertThat(count("change_log", "ledger_id", ledgerId)).as("지우기 전").isEqualTo(5);
        assertThat(count("event", "ledger_id", ledgerId)).as("지우기 전").isEqualTo(1);
        assertThat(count("ledger_invite", "created_by", user.getId())).as("지우기 전").isEqualTo(2);
        assertThat(families).as("지우기 전").hasSize(2);
        assertThat(count("password_reset_token", "user_id", user.getId())).as("지우기 전").isEqualTo(1);
        assertThat(count("user_consent", "user_id", user.getId())).as("지우기 전: 이용약관과 개인정보 처리방침").isEqualTo(2);

        try (CapturedLogs logs = CapturedLogs.start()) {
            purgeAt(NEXT_DAY).run();

            assertThat(logs.text()).contains("withdrawal purge: 1 purged, 0 skipped, failed users []")
                    .doesNotContain(user.getEmail(), NAME);
        }

        List<Reference> toUser = references("users");
        assertThat(toUser).extracting(Reference::table)
                .contains("ledger_member", "ledger_past_member", "transaction", "refresh_token_family",
                        "password_reset_token", "user_consent", "ledger_invite");
        toUser.forEach(ref -> assertThat(count(ref.table(), ref.column(), user.getId())).as(ref.toString()).isZero());
        assertThat(count("user_consent", "user_id", user.getId())).as("동의 기록").isZero();
        List<Reference> toLedger = references("ledger");
        assertThat(toLedger).extracting(Reference::table)
                .contains("ledger_member", "ledger_past_member", "account", "category", "transaction", "change_log",
                        "event", "ledger_invite");
        for (UUID deleted : List.of(ledgerId, second)) {
            toLedger.forEach(ref -> assertThat(count(ref.table(), ref.column(), deleted)).as(ref.toString()).isZero());
            tablesWithLedgerId().forEach(table -> assertThat(count(table, "ledger_id", deleted)).as(table).isZero());
            assertThat(exists("ledger", deleted)).isFalse();
        }
        families.forEach(family -> assertThat(count("refresh_token", "family_id", family)).isZero());
        assertThat(count("change_log", "actor_id", user.getId())).isZero();
        assertThat(exists("users", user.getId())).isFalse();
    }

    /**
     * 지난 구성원 기록(#612, 계약 6절 2번)도 외래 키가 막지 않게 지운다. 사용자 둘이 서로의 장부(서로 다른 장부)에 지난 기록을
     * 남겼다: 지울 사람의 장부에 남은 남의 기록은 장부와 함께, 남의 장부에 남은 지울 사람의 기록은 사용자와 함께 지운다. 남의
     * 장부에 남은 남의 기록은 그대로다. 지난 기록은 구성원이 아니라 혼자 쓰는 장부의 판정(#109)을 바꾸지 않는다.
     */
    @Test
    void 지난_구성원_기록을_장부_쪽과_사용자_쪽에서_지우고_남의_기록은_남긴다() {
        User user = signUp("past");
        UUID ledgerId = fixtures.personalLedgerId(user);
        User other = signUp("other");
        UUID othersLedger = fixtures.personalLedgerId(other);
        UUID thirdsLedger = fixtures.personalLedgerId(signUp("third"));
        fixtures.addMember(othersLedger, user, LedgerRole.MEMBER);
        fixtures.endMembership(othersLedger, user, "LEFT");
        fixtures.addMember(ledgerId, other, LedgerRole.VIEWER);
        fixtures.endMembership(ledgerId, other, "REMOVED");
        fixtures.endMembership(thirdsLedger, other, "LEFT");
        withdraw(user, LAST_DAY);

        assertThat(purgeAt(NEXT_DAY).purgeDue()).isEqualTo(new WithdrawalPurge.Result(1, 0, List.of()));

        assertThat(exists("users", user.getId())).isFalse();
        assertThat(exists("ledger", ledgerId)).isFalse();
        assertThat(count("ledger_past_member", "user_id", user.getId())).as("지울 사람의 기록").isZero();
        assertThat(count("ledger_past_member", "ledger_id", ledgerId)).as("지운 장부의 기록").isZero();
        assertThat(jdbc.queryForList("select user_id from ledger_past_member where ledger_id in (?, ?)", UUID.class,
                othersLedger, thirdsLedger)).as("남의 장부에 남은 남의 기록").containsExactly(other.getId());
        assertThat(exists("ledger", othersLedger)).isTrue();
    }

    /**
     * 나간 사람의 이름(#696)은 탈퇴가 확정되면 거래 응답에 나오지 않는다(#696 정한 것 2). 그 사람이 승인취소한 남의 장부 거래의
     * 변경 이력(actor_id)에는 FK가 없어 지금도 계정을 지울 수 있고, 그 값을 비우는 것은 #109의 몫이다. 비우기 전이어도 지난 구성원
     * 기록과 사용자 행이 지워져 이름이 없으므로 응답의 사람 값(updatedBy, 이력의 actor)은 null이다.
     */
    @Test
    void 나간_사람의_이름은_탈퇴가_확정되면_주지_않는다() {
        User user = signUp("leaver");
        User other = signUp("other");
        UUID othersLedger = fixtures.personalLedgerId(other);
        UUID cash = fixtures.account(other, othersLedger, "현금", AccountType.CASH, 0, DAY).getId();
        fixtures.addMember(othersLedger, user, LedgerRole.MEMBER);
        TransactionView canceled = fixtures.cancel(user, fixtures.expense(other, othersLedger, cash, null, DAY, 5_000));
        fixtures.endMembership(othersLedger, user, "LEFT");
        assertThat(userService.memberDisplayNames(other.getId(), othersLedger)).as("나간 뒤")
                .containsEntry(user.getId(), NAME);
        withdraw(user, LAST_DAY);

        assertThat(purgeAt(NEXT_DAY).purgeDue()).isEqualTo(new WithdrawalPurge.Result(1, 0, List.of()));

        assertThat(exists("users", user.getId())).isFalse();
        assertThat(canceled.updatedBy()).as("#109 전이라 고친 사람 값은 남는다").isEqualTo(user.getId());
        assertThat(count("change_log", "actor_id", user.getId())).isEqualTo(1);
        assertThat(userService.memberDisplayNames(other.getId(), othersLedger)).as("탈퇴 확정 뒤")
                .isEqualTo(Map.of(other.getId(), NAME));
    }

    /**
     * 지울 사람이 만든 초대(#616)는 그 사람이 소유자였다가 넘긴 남의 장부에 남아 있어도(소유권 이전으로 끝남) 사용자와 함께 지운다.
     * 지울 사람의 장부의 초대는 장부와 함께 지운다. 남이 만든 남의 장부 초대는 그대로다.
     */
    @Test
    void 만든_초대를_남의_장부에서도_지우고_남이_만든_초대는_남긴다() {
        User user = signUp("inviter");
        UUID ledgerId = fixtures.personalLedgerId(user);
        User other = signUp("other");
        UUID othersLedger = fixtures.personalLedgerId(other);
        UUID open = invite(ledgerId, user, null);
        UUID canceled = invite(ledgerId, user, "CANCELED");
        UUID transferred = invite(othersLedger, user, "OWNERSHIP_TRANSFERRED");
        UUID othersOpen = invite(othersLedger, other, null);
        UUID othersEnded = invite(othersLedger, other, "CANCELED");
        withdraw(user, LAST_DAY);

        assertThat(purgeAt(NEXT_DAY).purgeDue()).isEqualTo(new WithdrawalPurge.Result(1, 0, List.of()));

        assertThat(exists("users", user.getId())).isFalse();
        for (UUID gone : List.of(open, canceled, transferred)) {
            assertThat(exists("ledger_invite", gone)).as("지울 사람이 만든 초대").isFalse();
        }
        assertThat(jdbc.queryForList("select id from ledger_invite where ledger_id = ?", UUID.class, othersLedger))
                .as("남이 만든 남의 장부 초대").containsExactlyInAnyOrder(othersOpen, othersEnded);
        assertThat(exists("ledger", othersLedger)).isTrue();
    }

    /** 지운 뒤에는 이메일이 비어 같은 이메일로 다시 가입할 수 있다(F-020). 새 사용자는 새 id와 새 개인 장부를 받는다. */
    @Test
    void 지운_뒤에는_같은_이메일로_다시_가입할_수_있다() {
        User user = signUp("again");
        withdraw(user, LAST_DAY);
        purgeAt(NEXT_DAY).purgeDue();

        User again = userService.createUser(user.getEmail(), PASSWORD, NAME, Fixtures.AGREED);
        userIds.add(again.getId());
        ledgerIds.add(fixtures.personalLedgerId(again));

        assertThat(again.getId()).isNotEqualTo(user.getId());
        assertThat(exists("users", user.getId())).isFalse();
    }

    /**
     * 지운 계정마다 보안 감사 기록에 WITHDRAWAL_PURGE 한 줄을 남긴다(#599, P-118). 이메일 해시는 지우기 전에 읽은 그 계정의
     * 것이고, 요청 밖이라 IP는 비어 있다. 사용자 id와 이메일 원문은 없다. 건너뛴 계정(다른 구성원이 있는 장부의 소유자)과 실패한
     * 계정은 지우지 않았으므로 남기지 않는다.
     */
    @Test
    void 지운_계정마다_보안_감사_기록에_그_계정의_이메일_해시로_한_줄을_남긴다() {
        User first = signUp("audit-first");
        User second = signUp("audit-second");
        User shared = signUp("audit-shared");
        User failing = signUp("audit-failing");
        User other = signUp("audit-other");
        fixtures.addMember(fixtures.personalLedgerId(shared), other, LedgerRole.MEMBER);
        UUID othersLedger = fixtures.personalLedgerId(other);
        Account cash = fixtures.account(other, othersLedger, "현금", AccountType.CASH, 0, DAY);
        TransactionView paid = fixtures.expense(other, othersLedger, cash.getId(), null, DAY, 1_000);
        jdbc.update("update transaction set created_by = ? where id = ?", failing.getId(), paid.id());
        List.of(first, second, shared, failing).forEach(user -> withdraw(user, LAST_DAY));

        WithdrawalPurge.Result result = purgeAt(NEXT_DAY).purgeDue();

        assertThat(result).isEqualTo(new WithdrawalPurge.Result(2, 1, List.of(failing.getId())));
        assertThat(purgeEvents()).containsExactlyInAnyOrder(
                new PurgeEvent("SUCCEEDED", sha256Hex(first.getEmail()), null, 1),
                new PurgeEvent("SUCCEEDED", sha256Hex(second.getEmail()), null, 1));
        String rows = String.join("\n", jdbc.queryForList("""
                select row_to_json(e)::text from security_audit_event e
                 where kind = 'WITHDRAWAL_PURGE' and email_hash in (?, ?)
                """, String.class, sha256Hex(first.getEmail()), sha256Hex(second.getEmail())));
        assertThat(rows).doesNotContain(first.getId().toString(), second.getId().toString())
                .doesNotContainIgnoringCase("marker").doesNotContainIgnoringCase("example.com");
    }

    /** 다른 구성원이 있는 장부(내가 OWNER든 MEMBER든)에 속한 계정은 공유 장부 처리(#109) 전까지 지우지 않는다. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void 다른_구성원이_있는_장부에_속하면_지우지_않고_사용자_id만_WARN으로_남긴다(boolean ownsShared) {
        User user = signUp("shared");
        User other = signUp("other");
        UUID shared = fixtures.personalLedgerId(ownsShared ? user : other);
        fixtures.addMember(shared, ownsShared ? other : user, LedgerRole.MEMBER);
        withdraw(user, LAST_DAY);

        WithdrawalPurge.Result result;
        try (CapturedLogs logs = CapturedLogs.start()) {
            result = purgeAt(NEXT_DAY).purgeDue();

            assertThat(logs.events())
                    .filteredOn(event -> event.getLevel() == Level.WARN && from(event, WithdrawnUsers.class))
                    .extracting(ILoggingEvent::getFormattedMessage)
                    .containsExactly("탈퇴 영구 삭제 건너뜀: 사용자 " + user.getId() + ", 다른 구성원이 있는 장부가 있음");
            assertThat(logs.text()).doesNotContain(user.getEmail(), other.getEmail(), NAME);
        }

        assertThat(result).isEqualTo(new WithdrawalPurge.Result(0, 1, List.of()));
        assertThat(exists("users", user.getId())).isTrue();
        assertThat(exists("ledger", fixtures.personalLedgerId(user))).isTrue();
        assertThat(jdbc.queryForObject("select withdrawal_last_day from users where id = ?", LocalDate.class,
                user.getId())).as("유예는 그대로다").isEqualTo(LAST_DAY);
    }

    /**
     * 삭제된 장부(#614)는 탈퇴를 막지 않고, 탈퇴가 확정되면 내가 소유한 삭제된 장부는 다른 구성원이 있어도 30일을 기다리지
     * 않고 같이 지운다(ADR 009 결정 4, 복구할 사람이 없다). 그 구성원은 자기 장부가 남는다.
     */
    @Test
    void 소유한_삭제된_장부는_다른_구성원이_있어도_막지_않고_같이_지운다() {
        User user = signUp("deleted-owner");
        User other = signUp("deleted-member");
        UUID deleted = soloLedger(user, "삭제됨");
        fixtures.addMember(deleted, other, LedgerRole.MEMBER);
        jdbc.update("update ledger set deleted_at = now() where id = ?", deleted);
        assertThat(userService.withdrawalPreview(user.getId()).blockingLedgers()).as("막지 않는다").isEmpty();
        withdraw(user, LAST_DAY);

        WithdrawalPurge.Result result = purgeAt(NEXT_DAY).purgeDue();

        assertThat(result).isEqualTo(new WithdrawalPurge.Result(1, 0, List.of()));
        assertThat(exists("users", user.getId())).isFalse();
        assertThat(exists("ledger", deleted)).isFalse();
        assertThat(count("ledger_member", "ledger_id", deleted)).isZero();
        assertThat(exists("users", other.getId())).isTrue();
        assertThat(exists("ledger", fixtures.personalLedgerId(other))).as("구성원의 장부는 남는다").isTrue();
    }

    /** 남이 소유한 삭제된 장부는 지울 수 없으니 그 장부가 영구 삭제되거나 공유 장부 처리(#109) 전까지 건너뛴다. */
    @Test
    void 남이_소유한_삭제된_장부에_속하면_지우지_않고_건너뛴다() {
        User user = signUp("deleted-guest");
        User other = signUp("deleted-host");
        UUID deleted = soloLedger(other, "삭제됨");
        fixtures.addMember(deleted, user, LedgerRole.MEMBER);
        jdbc.update("update ledger set deleted_at = now() where id = ?", deleted);
        withdraw(user, LAST_DAY);

        WithdrawalPurge.Result result = purgeAt(NEXT_DAY).purgeDue();

        assertThat(result).isEqualTo(new WithdrawalPurge.Result(0, 1, List.of()));
        assertThat(exists("users", user.getId())).isTrue();
        assertThat(exists("ledger", deleted)).isTrue();
    }

    /**
     * 계정마다 트랜잭션 하나라 한 계정이 실패하면 그 계정만 통째로 되돌아가고 다음 계정은 지운다. 실패는 다른 장부의 거래가 지울
     * 사용자를 가리키게 해 만든다(2단계 전에는 생기지 않는 행). 로그에는 실패한 사용자 id만 남는다.
     */
    @Test
    void 한_계정이_실패해도_나머지는_지우고_실패한_사용자_id를_남긴다() {
        User failing = signUp("failing");
        User next = signUp("next");
        User other = signUp("other");
        UUID othersLedger = fixtures.personalLedgerId(other);
        Account cash = fixtures.account(other, othersLedger, "현금", AccountType.CASH, 0, DAY);
        TransactionView paid = fixtures.expense(other, othersLedger, cash.getId(), null, DAY, 1_000);
        jdbc.update("update transaction set created_by = ? where id = ?", failing.getId(), paid.id());
        withdraw(failing, LAST_DAY.minusDays(1));
        withdraw(next, LAST_DAY);

        try (CapturedLogs logs = CapturedLogs.start()) {
            purgeAt(NEXT_DAY).run();

            assertThat(logs.events())
                    .filteredOn(event -> event.getLevel() == Level.ERROR && from(event, WithdrawalPurge.class))
                    .extracting(ILoggingEvent::getFormattedMessage)
                    .containsExactly("withdrawal purge failed: user " + failing.getId());
            assertThat(logs.text())
                    .contains("withdrawal purge: 1 purged, 0 skipped, failed users [" + failing.getId() + "]")
                    .doesNotContain(failing.getEmail(), next.getEmail(), NAME);
        }

        assertThat(exists("users", next.getId())).isFalse();
        assertThat(exists("users", failing.getId())).isTrue();
        assertThat(exists("ledger", fixtures.personalLedgerId(failing))).as("실패한 계정은 장부까지 되돌아간다").isTrue();
        assertThat(TestDeletionLog.writtenFor(failing.getId())).as("되돌아간 계정은 기록하지 않는다(#140)").isEmpty();
        assertThat(TestDeletionLog.writtenFor(next.getId()))
                .containsExactly(new DeletionRecord(DeletionKind.WITHDRAWAL_PURGE, next.getId(), NEXT_DAY));
    }

    /**
     * 대상을 읽은 뒤 다른 트랜잭션이 사용자 행을 바꾸면, 삭제는 그 커밋을 기다린 뒤 잠근 행에서 아직 유예 중인지와 마지막 취소
     * 가능일이 오늘(서울 날짜)보다 앞인지를 다시 보고, 하나라도 아니면 건너뛴다. 첫째는 취소다: 마지막 취소 가능일이 지났어도 영구
     * 삭제 전 로그인(#505)은 탈퇴를 취소하고 유예를 비운다. 둘째는 유예 중이지만 마지막 취소 가능일이 오늘인 경우다(다시 신청한
     * 모양). 테스트가 그 트랜잭션을 쥔 채 삭제가 사용자 행 잠금에서 기다리는 것을 확인하고 커밋한다.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void 사용자_행을_잠근_뒤_유예_중인지와_마지막_취소_가능일을_다시_보고_아니면_건너뛴다(boolean cancelled) {
        User user = signUp("cancel");
        withdraw(user, LAST_DAY);
        LocalDate today = LocalDate.ofInstant(NEXT_DAY, SEOUL);

        transactionTemplate.executeWithoutResult(status -> {
            if (cancelled) {
                jdbc.update("update users set withdrawal_requested_at = null, withdrawal_last_day = null where id = ?",
                        user.getId());
            } else {
                withdraw(user, today);
            }
            purge = CompletableFuture.supplyAsync(() -> purgeAt(NEXT_DAY).purgeDue());
            awaitTrue(BLOCKED_BY_THIS);
        });

        assertThat(purge.orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join())
                .isEqualTo(new WithdrawalPurge.Result(0, 1, List.of()));
        assertThat(exists("users", user.getId())).isTrue();
        assertThat(exists("ledger", fixtures.personalLedgerId(user))).isTrue();
        assertThat(jdbc.queryForObject("select withdrawal_last_day from users where id = ?", LocalDate.class,
                user.getId())).as("다른 트랜잭션이 남긴 값 그대로다").isEqualTo(cancelled ? null : today);
    }

    /**
     * 나가기·내보내기와 영구 삭제가 같은 사람·장부에서 겹칠 때(#751). 둘 다 그 사람의 사용자 행 → 장부 행 순서로 잠가 교착하지
     * 않고 하나씩 끝난다(ADR 009 결정 6). 테스트가 다른 구성원 변경처럼 장부 행을 쥔 채, 나가기(또는 내보내기)가 그 장부 행에서
     * 기다리고 영구 삭제가 다시 그 뒤에서 기다리는 것을 확인한 뒤 커밋한다. 나가기·내보내기가 사용자 행을 장부 행 뒤에(지난 구성원
     * 기록의 외래 키 확인으로) 잡던 때는 영구 삭제가 사용자 행을 먼저 쥐고 장부 행에서 기다려, 둘 중 하나가 교착(40P01)으로
     * 실패했다. 나가거나 내보내진 뒤 남은 장부가 혼자 쓰던 장부뿐이라 영구 삭제는 그 사람을 지운다.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void 나가기나_내보내기와_영구_삭제가_겹쳐도_교착_없이_하나씩_끝난다(boolean leaves) {
        User owner = signUp("exit-owner");
        User member = signUp("exit-member");
        UUID shared = fixtures.personalLedgerId(owner);
        fixtures.addMember(shared, member, LedgerRole.MEMBER);
        withdraw(member, LAST_DAY);

        transactionTemplate.executeWithoutResult(status -> {
            jdbc.queryForObject("select id from ledger where id = ? for update", UUID.class, shared);
            exit = CompletableFuture.runAsync(() -> {
                if (leaves) {
                    ledgerService.leave(member.getId(), shared);
                } else {
                    ledgerService.remove(owner.getId(), shared, member.getId());
                }
            });
            awaitTrue(BLOCKED_BY_THIS);
            purge = CompletableFuture.supplyAsync(() -> purgeAt(NEXT_DAY).purgeDue());
            awaitTrue(BLOCKED_BEHIND_WAITER);
        });

        assertThat(outcome(exit)).as("나가기·내보내기는 성공한다").isNull();
        assertThat(purge.orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join()).as("영구 삭제는 그 뒤에 지운다")
                .isEqualTo(new WithdrawalPurge.Result(1, 0, List.of()));
        assertThat(exists("users", member.getId())).isFalse();
        assertThat(jdbc.queryForList("select user_id from ledger_member where ledger_id = ?", UUID.class, shared))
                .containsExactly(owner.getId());
        assertThat(count("ledger_past_member", "user_id", member.getId())).as("나간 기록도 영구 삭제가 지운다").isZero();
    }

    /**
     * 장부 삭제와 영구 삭제가 같은 사람·장부에서 겹칠 때(#614). 삭제는 다른 살아 있는 장부가 없는 구성원에게 내 가계부를
     * 만들고(F-831) 그 구성원 행의 외래 키 확인이 그 사람의 사용자 행을 잠그므로, 나가기·내보내기(#751)처럼 구성원들의 사용자
     * 행을 장부 행보다 먼저 잠가 교착하지 않는다(ADR 009 결정 6). 테스트가 장부 행을 쥔 채, 삭제가 그 장부 행에서 기다리고
     * 영구 삭제가 다시 그 뒤에서 기다리는 것을 확인한 뒤 커밋한다. 사용자 행을 장부 행 뒤에 잡으면 영구 삭제가 사용자 행을 먼저
     * 쥐고 장부 행에서 기다려 둘 중 하나가 교착(40P01)으로 실패한다. 삭제된 남의 장부에 구성원으로 남으므로 영구 삭제는 그
     * 사람을 건너뛴다.
     */
    @Test
    void 장부_삭제와_영구_삭제가_겹쳐도_교착_없이_하나씩_끝난다() {
        User owner = signUp("delete-owner");
        User member = signUp("delete-member");
        UUID shared = soloLedger(owner, "함께");
        fixtures.addMember(shared, member, LedgerRole.MEMBER);
        jdbc.update("update ledger set deleted_at = now() where id = ?", fixtures.personalLedgerId(member));
        withdraw(member, LAST_DAY);

        transactionTemplate.executeWithoutResult(status -> {
            jdbc.queryForObject("select id from ledger where id = ? for update", UUID.class, shared);
            exit = CompletableFuture.runAsync(() -> ledgerService.delete(owner.getId(), shared));
            awaitTrue(BLOCKED_BY_THIS);
            purge = CompletableFuture.supplyAsync(() -> purgeAt(NEXT_DAY).purgeDue());
            awaitTrue(BLOCKED_BEHIND_WAITER);
        });

        Object deleted = outcome(exit);
        Object purged = outcome(purge);
        ledgerIds.addAll(jdbc.queryForList("select ledger_id from ledger_member where user_id = ?", UUID.class,
                member.getId()));
        assertThat(deleted).as("삭제는 성공한다").isNull();
        assertThat(purged).as("영구 삭제는 그 뒤에 보고 건너뛴다").isEqualTo(new WithdrawalPurge.Result(0, 1, List.of()));
        assertThat(exists("users", member.getId())).isTrue();
        assertThat(jdbc.queryForObject("select deleted_at is not null from ledger where id = ?", Boolean.class, shared))
                .isTrue();
        assertThat(jdbc.queryForList("""
                select l.name from ledger l join ledger_member m on m.ledger_id = l.id
                 where m.user_id = ? and l.deleted_at is null
                """, String.class, member.getId())).as("F-831로 만든 장부").containsExactly("내 가계부");
    }

    /** 끝난 결과. 실패했으면 그 예외이고 성공했으면 null이다. */
    private static Object outcome(CompletableFuture<?> future) {
        try {
            return future.orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join();
        } catch (CompletionException e) {
            return e.getCause();
        }
    }

    private static boolean from(ILoggingEvent event, Class<?> type) {
        return event.getLoggerName().equals(type.getName());
    }

    private WithdrawalPurge purgeAt(Instant now) {
        return new WithdrawalPurge(withdrawnUsers, userService, audit, jdbcClient, transactionTemplate,
                Clock.fixed(now, ZoneOffset.UTC), deletionLog);
    }

    /** 가입한 사용자: 사용자, 개인 장부, OWNER 구성원, 기본 카테고리가 커밋된다. */
    private User signUp(String label) {
        User user = userService.createUser("marker-purge-" + label + "-" + UUID.randomUUID() + "@example.com",
                PASSWORD, NAME, Fixtures.AGREED);
        userIds.add(user.getId());
        emails.add(user.getEmail());
        ledgerIds.add(fixtures.personalLedgerId(user));
        return user;
    }

    /** 장부 만들기 기능 전이라 그 사용자만 있는 장부를 직접 넣는다. */
    private UUID soloLedger(User owner, String name) {
        UUID ledgerId = UUID.randomUUID();
        jdbc.update("insert into ledger (id, name, created_at) values (?, ?, now())", ledgerId, name);
        ledgerIds.add(ledgerId);
        jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) values (?, ?, ?, 'OWNER', now())",
                UUID.randomUUID(), ledgerId, owner.getId());
        return ledgerId;
    }

    /**
     * 초대 한 행(#616). 끝난 초대도 만들려고 직접 넣는다. 토큰과 코드는 매번 새 무작위 16진수라 형식 CHECK를 지나고 겹치지 않는다.
     *
     * @param endReason null이면 쓸 수 있는 초대다
     */
    private UUID invite(UUID ledgerId, User creator, String endReason) {
        UUID id = UUID.randomUUID();
        String token = (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "").substring(0, 43);
        String code = UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);
        jdbc.update("""
                insert into ledger_invite (id, ledger_id, role, token, code, created_by, created_at, expires_at,
                                           ended_at, end_reason)
                values (?, ?, 'MEMBER', ?, ?, ?, now(), now() + interval '168 hours', ?, ?)
                """, id, ledgerId, token, code, creator.getId(),
                endReason == null ? null : Timestamp.from(Instant.now()), endReason);
        return id;
    }

    /** 재설정 요청(#503)이 남긴 쓰지 않은 토큰 한 행. 값은 아무 32바이트다. */
    private void resetToken(User user) {
        jdbc.update("""
                insert into password_reset_token (id, user_id, token_hash, created_at, expires_at)
                values (?, ?, ?, now(), now() + interval '30 minutes')
                """, UUID.randomUUID(), user.getId(), RefreshTokenRows.sha256(UUID.randomUUID().toString()));
    }

    /** 탈퇴 신청(#502)과 같은 모양으로 접수 시각과 마지막 취소 가능일을 적는다. */
    private void withdraw(User user, LocalDate lastDay) {
        jdbc.update("update users set withdrawal_requested_at = ?, withdrawal_last_day = ? where id = ?",
                Timestamp.from(lastDay.minusDays(30).atStartOfDay(SEOUL).toInstant()), lastDay, user.getId());
    }

    private boolean exists(String table, UUID id) {
        return id != null && count(table, "id", id) > 0;
    }

    private long count(String table, String column, Object value) {
        return jdbc.queryForObject("select count(*) from \"" + table + "\" where \"" + column + "\" = ?", Long.class,
                value);
    }

    private List<Reference> references(String table) {
        return jdbc.query(REFERENCES, (rs, row) -> new Reference(rs.getString(1), rs.getString(2)), table);
    }

    /** ledger_id 칸이 있는 모든 표. FK가 장부가 아니라 거래·계좌·카테고리를 가리키는 칸(라인)도 본다. */
    private List<String> tablesWithLedgerId() {
        return jdbc.queryForList("""
                select table_name from information_schema.columns
                 where table_schema = current_schema() and column_name = 'ledger_id'
                """, String.class);
    }

    /** 같은 스레드에서 물어야 이 트랜잭션의 연결을 기준으로 본다. */
    private void awaitTrue(String sql) {
        await().pollInSameThread().pollInterval(Duration.ofMillis(20)).atMost(TIMEOUT)
                .until(() -> jdbc.queryForObject(sql, Boolean.class));
    }

    /** 이 테스트의 사용자들의 WITHDRAWAL_PURGE 줄. */
    private List<PurgeEvent> purgeEvents() {
        List<String> hashes = emails.stream().map(WithdrawalPurgeTest::sha256Hex).toList();
        return jdbc.query("""
                        select outcome, email_hash, host(ip) as ip, occurrences from security_audit_event
                         where kind = 'WITHDRAWAL_PURGE'
                        """,
                (rs, row) -> new PurgeEvent(rs.getString("outcome"), rs.getString("email_hash"), rs.getString("ip"),
                        rs.getLong("occurrences")))
                .stream().filter(event -> hashes.contains(event.emailHash())).toList();
    }

    /** 가입 때 맞춘 이메일(소문자)의 SHA-256 16진수. 보안 감사 기록의 이메일 칸과 같은 값이다. */
    private static String sha256Hex(String email) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(email.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private record Reference(String table, String column) {
    }

    private record PurgeEvent(String outcome, String emailHash, String ip, long occurrences) {
    }
}
