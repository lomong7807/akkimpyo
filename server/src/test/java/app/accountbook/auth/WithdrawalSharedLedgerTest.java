package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.Account;
import app.accountbook.account.AccountType;
import app.accountbook.common.deletionlog.DeletionLog;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.ChangeAction;
import app.accountbook.transaction.TransactionCommand;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionType;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.EmailHash;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
import app.accountbook.user.WithdrawnUsers;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 탈퇴 영구 삭제의 공유 장부 처리(#109, F-020 (2), ADR 007 결정 5, ADR 006 결정 3). 탈퇴한 사람 x는 y의 장부에 구성원으로
 * 남아 있고, w의 장부에는 구성원이었다가 나갔다(지난 구성원 기록은 2단계라 구성원 행을 지워 흉내 낸다). 두 장부에 x가 만든
 * 거래, x가 결제한 거래, x가 고친 다른 사람의 거래, x의 이체와 완전 삭제 기록이 있다. 실제로 커밋해야 하므로 테스트
 * 트랜잭션 없이 돌고, 남은 행은 끝에 지운다.
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Timeout(60)
class WithdrawalSharedLedgerTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final LocalDate LAST_DAY = LocalDate.of(2026, 12, 31);
    /** 서울 2027-01-01 00:00. 마지막 취소 가능일 다음 날이다. */
    private static final Instant NEXT_DAY = Instant.parse("2026-12-31T15:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    private static final String NAME = "탈퇴표식";
    private static final String X_DEVICE = "iphone.safari";
    private static final String Y_DEVICE = "mac.chrome";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired WithdrawnUsers withdrawnUsers;
    @Autowired TransactionService transactionService;
    @Autowired UserService userService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient jdbcClient;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired SecurityAudit audit;
    @Autowired DeletionLog deletionLog;

    private final List<UUID> userIds = new ArrayList<>();
    private final List<String> emails = new ArrayList<>();
    private final List<UUID> ledgerIds = new ArrayList<>();

    @AfterEach
    void deleteCommittedRows() {
        for (UUID ledgerId : ledgerIds) {
            jdbc.update("delete from change_log where ledger_id = ?", ledgerId);
            jdbc.update("delete from transaction where ledger_id = ?", ledgerId);
            jdbc.update("delete from account where ledger_id = ?", ledgerId);
            jdbc.update("delete from category where ledger_id = ? and parent_id is not null", ledgerId);
            jdbc.update("delete from category where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledgerId);
            jdbc.update("delete from ledger where id = ?", ledgerId);
        }
        emails.forEach(email -> jdbc.update("delete from security_audit_event"
                + " where kind = 'WITHDRAWAL_PURGE' and email_hash = ?", EmailHash.of(email).orElseThrow()));
        userIds.forEach(userId -> {
            jdbc.update("delete from user_consent where user_id = ?", userId);
            RefreshTokenRows.deleteUser(jdbc, userId);
        });
    }

    @Test
    void 구성원이었던_모든_공유_장부에서_그_사람을_가리키는_값을_비우고_구성원_행을_지운_뒤_사용자를_지운다() {
        User x = signUp("x");
        User y = signUp("y");
        User w = signUp("w");
        UUID own = fixtures.personalLedgerId(x);
        UUID shared = fixtures.personalLedgerId(y);
        UUID left = fixtures.personalLedgerId(w);
        fixtures.addMember(shared, x, LedgerRole.MEMBER);
        fixtures.addMember(left, x, LedgerRole.MEMBER);
        Account cash = fixtures.account(y, shared, "현금", AccountType.CASH, 0, DAY);
        Account bank = fixtures.account(y, shared, "통장", AccountType.BANK, 0, DAY);
        Account leftCash = fixtures.account(w, left, "현금", AccountType.CASH, 0, DAY);

        TransactionView written = transactionService.create(x.getId(), shared,
                entry(UUID.randomUUID(), TransactionType.EXPENSE, cash, 1_000, null), X_DEVICE);
        transactionService.update(y.getId(), written.id(), written.version(),
                entry(written.id(), TransactionType.EXPENSE, cash, 2_000, null), Y_DEVICE);
        TransactionView paid = transactionService.create(y.getId(), shared,
                entry(UUID.randomUUID(), TransactionType.INCOME, bank, 3_000, x.getId()), Y_DEVICE);
        TransactionView cancelled = transactionService.cancel(x.getId(),
                transactionService.create(y.getId(), shared,
                        entry(UUID.randomUUID(), TransactionType.EXPENSE, cash, 4_000, null), Y_DEVICE).id(),
                1, X_DEVICE);
        TransactionView transfer = transactionService.create(x.getId(), shared,
                new TransactionCommand.Transfer(UUID.randomUUID(), DAY, null, cash.getId(), bank.getId(), 5_000,
                        null), X_DEVICE);
        fixtures.purgeRecord(UUID.randomUUID(), shared, ChangeAction.PURGE, x.getId());
        TransactionView beforeLeaving = transactionService.create(x.getId(), left,
                entry(UUID.randomUUID(), TransactionType.EXPENSE, leftCash, 6_000, null), X_DEVICE);
        jdbc.update("delete from ledger_member where ledger_id = ? and user_id = ?", left, x.getId());
        withdraw(x);

        String xId = x.getId().toString();
        Map<UUID, Map<String, Object>> logsBefore = rows("change_log", shared, left);
        Map<UUID, Map<String, Object>> txsBefore = rows("transaction", shared, left);
        List<UUID> xLogs = logsBefore.values().stream().filter(row -> x.getId().equals(row.get("actor_id")))
                .map(row -> (UUID) row.get("id")).toList();
        assertThat(xLogs).as("x가 남긴 이력: 만들기 3, 취소 1, 완전 삭제 기록 1").hasSize(5);
        assertThat(rowsContaining("change_log", xId)).as("지우기 전").isPositive();

        try (CapturedLogs logs = CapturedLogs.start()) {
            purgeAt(NEXT_DAY).run();

            assertThat(logs.events())
                    .filteredOn(event -> event.getLevel() == Level.INFO
                            && event.getLoggerName().equals(WithdrawnUsers.class.getName()))
                    .extracting(ILoggingEvent::getFormattedMessage)
                    .containsExactly("탈퇴 정리: 사용자 " + xId + ", 공유 장부 [" + shared + "], 거래 만든 사람 3건, "
                            + "결제한 사람 3건, 이력 누가·기기 5건, 이력 전후 값 5건");
            assertThat(logs.text()).contains("withdrawal purge: 1 purged, 0 skipped, failed users []")
                    .doesNotContain(x.getEmail(), y.getEmail(), w.getEmail(), NAME, X_DEVICE, Y_DEVICE);
        }

        tables().forEach(table -> assertThat(rowsContaining(table, xId)).as("x의 id가 남은 %s 행", table).isZero());

        Map<UUID, Map<String, Object>> logsAfter = rows("change_log", shared, left);
        assertThat(logsAfter.keySet()).as("이력 행을 더하거나 지우지 않는다").isEqualTo(logsBefore.keySet());
        logsBefore.forEach((id, before) -> {
            Map<String, Object> after = logsAfter.get(id);
            if (xLogs.contains(id)) {
                assertThat(after.get("actor_id")).as("누가").isNull();
                assertThat(after.get("device_id")).as("기기 값").isNull();
            } else {
                assertThat(after.get("actor_id")).isEqualTo(before.get("actor_id"));
                assertThat(after.get("device_id")).isEqualTo(before.get("device_id"));
            }
            for (String column : List.of("before_value", "after_value")) {
                assertThat(json(after.get(column))).as("%s의 %s", id, column)
                        .isEqualTo(withoutPerson(json(before.get(column)), xId));
            }
            for (String column : List.of("transaction_id", "ledger_id", "version", "action", "created_at")) {
                assertThat(after.get(column)).isEqualTo(before.get(column));
            }
        });
        assertThat(logsAfter.values()).filteredOn(row -> y.getId().equals(row.get("actor_id")))
                .as("y가 남긴 이력의 기기 값은 그대로다").extracting(row -> row.get("device_id")).containsOnly(Y_DEVICE);

        Map<UUID, Map<String, Object>> txsAfter = rows("transaction", shared, left);
        assertThat(txsAfter.keySet()).isEqualTo(txsBefore.keySet());
        txsBefore.forEach((id, before) -> {
            for (String column : List.of("version", "updated_at", "status", "deleted_at")) {
                assertThat(txsAfter.get(id).get(column)).as("%s의 %s", id, column).isEqualTo(before.get(column));
            }
        });
        assertThat(people(txsAfter, written.id())).containsExactly(null, null);
        assertThat(people(txsAfter, paid.id())).containsExactly(y.getId(), null);
        assertThat(people(txsAfter, cancelled.id())).containsExactly(y.getId(), y.getId());
        assertThat(people(txsAfter, transfer.id())).containsExactly(null, null);
        assertThat(people(txsAfter, beforeLeaving.id())).as("이미 나간 장부").containsExactly(null, null);

        assertThat(count("select count(*) from ledger_member where user_id = ?", x.getId())).isZero();
        assertThat(count("select count(*) from ledger_member where ledger_id = ?", shared)).as("y만 남는다").isOne();
        assertThat(count("select count(*) from ledger where id in (?, ?)", shared, left)).as("공유 장부는 남는다")
                .isEqualTo(2);
        assertThat(count("select count(*) from ledger where id = ?", own)).as("혼자 쓰던 장부는 지운다").isZero();
        assertThat(count("select count(*) from users where id = ?", x.getId())).isZero();
    }

    /** 비우기는 작업이 직접 한다. 두 FK가 SET NULL이면 비우기가 빠져도 지나가 버리므로 거부(기본값)로 둔다. */
    @Test
    void 거래의_만든_사람과_결제한_사람_FK는_ON_DELETE_SET_NULL이_아니다() {
        assertThat(jdbc.queryForList("""
                select kcu.column_name || ' ' || rc.delete_rule
                  from information_schema.referential_constraints rc
                  join information_schema.key_column_usage kcu
                    on kcu.constraint_schema = rc.constraint_schema and kcu.constraint_name = rc.constraint_name
                 where rc.constraint_schema = current_schema() and kcu.table_name = 'transaction'
                   and kcu.column_name in ('created_by', 'paid_by')
                """, String.class)).containsExactlyInAnyOrder("created_by NO ACTION", "paid_by NO ACTION");
    }

    private static TransactionCommand.Entry entry(UUID id, TransactionType type, Account account, long amount,
                                                  UUID paidBy) {
        return new TransactionCommand.Entry(id, type, DAY, null, account.getId(), null, amount, null, null, null,
                paidBy);
    }

    /** 전후 값에서 x를 가리키는 createdBy, paidBy만 JSON null이 된 모양. 없는 값(NULL)은 그대로다. */
    private static JsonNode withoutPerson(JsonNode value, String xId) {
        if (value == null) {
            return null;
        }
        ObjectNode expected = (ObjectNode) value.deepCopy();
        for (String field : List.of("createdBy", "paidBy")) {
            if (xId.equals(value.path(field).asString())) {
                expected.putNull(field);
            }
        }
        return expected;
    }

    private static JsonNode json(Object text) {
        return text == null ? null : JSON.readTree((String) text);
    }

    private static List<Object> people(Map<UUID, Map<String, Object>> txs, UUID id) {
        return Arrays.asList(txs.get(id).get("created_by"), txs.get(id).get("paid_by"));
    }

    private WithdrawalPurge purgeAt(Instant now) {
        return new WithdrawalPurge(withdrawnUsers, userService, audit, jdbcClient, transactionTemplate,
                Clock.fixed(now, ZoneOffset.UTC), deletionLog);
    }

    private User signUp(String label) {
        User user = userService.createUser("marker-shared-" + label + "-" + UUID.randomUUID() + "@example.com",
                "password1", NAME, Fixtures.AGREED);
        userIds.add(user.getId());
        emails.add(user.getEmail());
        ledgerIds.add(fixtures.personalLedgerId(user));
        return user;
    }

    private void withdraw(User user) {
        jdbc.update("update users set withdrawal_requested_at = ?, withdrawal_last_day = ? where id = ?",
                Timestamp.from(LAST_DAY.minusDays(30).atStartOfDay(SEOUL).toInstant()), LAST_DAY, user.getId());
    }

    /** 두 장부의 행. 전후 값은 글자로 읽는다. */
    private Map<UUID, Map<String, Object>> rows(String table, UUID first, UUID second) {
        String columns = table.equals("change_log")
                ? "id, transaction_id, ledger_id, version, action, actor_id, device_id, created_at, "
                + "cast(before_value as text) as before_value, cast(after_value as text) as after_value"
                : "*";
        return jdbc.queryForList("select " + columns + " from \"" + table + "\" where ledger_id in (?, ?)", first,
                        second).stream()
                .collect(Collectors.toMap(row -> (UUID) row.get("id"), Function.identity()));
    }

    /** 행 전체(모든 칸과 JSON)를 글자로 바꿔 그 값이 들어 있는 행을 센다. */
    private long rowsContaining(String table, String value) {
        return count("select count(*) from \"" + table + "\" r where strpos(cast(r as text), ?) > 0", value);
    }

    private List<String> tables() {
        return jdbc.queryForList("""
                select table_name from information_schema.tables
                 where table_schema = current_schema() and table_type = 'BASE TABLE'
                """, String.class);
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }
}
