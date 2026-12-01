package app.accountbook.transaction;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.user.User;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.transaction.AfterTransaction;

/**
 * 거래의 고친 사람({@code updatedBy})과 휴지통 시각({@code deletedAt}). 거래 테이블에는 고친 사람이 없어 이력의 마지막 행을
 * 남긴 사람이다(ADR 002 2절). 만들기의 응답과 재전송, 409의 {@code current}가 이 값을 쓴다(#14).
 */
@IntegrationTest
class TransactionUpdatedByTest {

    static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    static final String DEVICE = "iphone.safari";

    @Autowired TransactionService transactionService;
    @Autowired TransactionTrashQuery transactionTrashQuery;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;

    User owner;
    User member;
    UUID ledgerId;
    UUID cash;

    @BeforeEach
    void setUp() {
        owner = fixtures.user("owner@example.com");
        member = fixtures.user("member@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        cash = fixtures.account(owner, ledgerId, "현금", AccountType.CASH, 0, DAY).getId();
    }

    @Test
    void 만든_거래는_만든_사람이_고친_사람이고_휴지통_시각이_없다() {
        TransactionView created = transactionService.createOrReplay(owner.getId(), ledgerId, expense(1_000), DEVICE)
                .transaction();

        assertThat(created.updatedBy()).isEqualTo(owner.getId());
        assertThat(created.deletedAt()).isNull();
        assertThat(created.deleted()).isFalse();
        assertThat(transactionService.get(owner.getId(), created.id())).isEqualTo(created);
    }

    @Test
    void 다른_구성원이_고치고_지운_거래의_재전송은_마지막에_고친_사람과_지운_시각을_담는다() {
        Entry cmd = expense(1_000);
        TransactionView created = transactionService.createOrReplay(owner.getId(), ledgerId, cmd, DEVICE)
                .transaction();
        TransactionView updated = transactionService.update(member.getId(), created.id(), created.version(),
                expense(cmd.id(), 2_000), DEVICE);
        assertThat(updated.updatedBy()).isEqualTo(member.getId());

        TransactionView deleted = transactionService.delete(member.getId(), created.id(), updated.version(), DEVICE);
        CreateResult resent = transactionService.createOrReplay(owner.getId(), ledgerId, cmd, DEVICE);

        assertThat(resent.created()).isFalse();
        assertThat(resent.transaction()).isEqualTo(deleted);
        assertThat(resent.transaction().updatedBy()).isEqualTo(member.getId());
        assertThat(resent.transaction().deletedAt()).isNotNull().isEqualTo(deleted.updatedAt());
        assertThat(transactionTrashQuery.page(owner.getId(), ledgerId, null).items()).containsExactly(deleted);
    }

    /**
     * 뒤 판의 앱이 남긴, 이 앱의 {@link ChangeAction}에 없는 action 값이 마지막 이력에 있어도 상세의 고친 사람을 읽는다(#385).
     * 앱 이미지를 되돌린 상황이다. action의 CHECK가 그 값을 막으므로 테스트 트랜잭션 안에서만 제약을 지운다. PostgreSQL의
     * DDL은 트랜잭션을 따르므로 롤백되면 제약과 행이 돌아온다({@link #actionConstraintIsBack()}).
     */
    @Test
    void 모르는_action_값이_든_이력이_있어도_상세의_고친_사람을_읽는다() {
        Entry cmd = expense(1_000);
        TransactionView created = transactionService.createOrReplay(owner.getId(), ledgerId, cmd, DEVICE)
                .transaction();
        TransactionView updated = transactionService.update(member.getId(), created.id(), created.version(),
                expense(cmd.id(), 2_000), DEVICE);
        entityManager.flush();

        jdbc.execute("ALTER TABLE change_log DROP CONSTRAINT ck_change_log_action_values");
        int changed = jdbc.update("UPDATE change_log SET action = 'FROM_A_NEWER_APP' WHERE transaction_id = ? AND version = ?",
                updated.id(), updated.version());
        assertThat(changed).isEqualTo(1);
        entityManager.clear();

        TransactionView detail = transactionService.get(owner.getId(), created.id());

        assertThat(detail.updatedBy()).isEqualTo(member.getId());
        assertThat(detail).isEqualTo(updated);
    }

    /**
     * 마지막 이력의 action이 이 앱이 모르는 값이어도 그 거래를 고치고 지울 수 있다(#474). 다음 이력의 시각을 정할 때
     * 앞 이력의 시각만 읽는다. 제약을 지우는 방식은 {@link #모르는_action_값이_든_이력이_있어도_상세의_고친_사람을_읽는다()}와 같다.
     */
    @Test
    void 모르는_action_값이_든_이력이_있어도_그_거래를_고치고_지운다() {
        Entry cmd = expense(1_000);
        TransactionView created = transactionService.createOrReplay(owner.getId(), ledgerId, cmd, DEVICE)
                .transaction();
        markLastLogUnknown(created);

        TransactionView updated = transactionService.update(member.getId(), created.id(), created.version(),
                expense(cmd.id(), 2_000), DEVICE);
        assertThat(updated.version()).isEqualTo(created.version() + 1);
        assertThat(updated.updatedBy()).isEqualTo(member.getId());
        markLastLogUnknown(updated);

        TransactionView deleted = transactionService.delete(owner.getId(), created.id(), updated.version(), DEVICE);

        assertThat(deleted.deleted()).isTrue();
        assertThat(deleted.updatedBy()).isEqualTo(owner.getId());
    }

    private void markLastLogUnknown(TransactionView tx) {
        entityManager.flush();
        jdbc.execute("ALTER TABLE change_log DROP CONSTRAINT IF EXISTS ck_change_log_action_values");
        int changed = jdbc.update("UPDATE change_log SET action = 'FROM_A_NEWER_APP' WHERE transaction_id = ? AND version = ?",
                tx.id(), tx.version());
        assertThat(changed).isEqualTo(1);
        entityManager.clear();
    }

    /** 컨테이너를 모든 테스트가 함께 쓰므로, 지운 제약이 롤백으로 돌아왔는지 테스트마다 확인한다. */
    @AfterTransaction
    void actionConstraintIsBack() {
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM pg_constraint WHERE conname = 'ck_change_log_action_values'", Long.class))
                .isEqualTo(1);
    }

    private Entry expense(long amount) {
        return expense(UUID.randomUUID(), amount);
    }

    private Entry expense(UUID id, long amount) {
        return new Entry(id, TransactionType.EXPENSE, DAY, null, cash, null, amount, null, null, null, null);
    }
}
