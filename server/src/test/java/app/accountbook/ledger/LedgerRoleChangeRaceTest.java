package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 권한 바꾸기는 장부 행을 잠근 뒤 소유자와 대상을 다시 본다(#613, 계약 3절). 장부 행을 잠근 다른 트랜잭션(소유권 넘기기·구성원
 * 내보내기가 같은 잠금을 쓴다)이 커밋하기를 기다렸다가 바뀐 구성원으로 판단해야, 소유자가 없는 장부나 지운 행 쓰기(500)가 생기지
 * 않는다. 두 트랜잭션이 실제로 겹쳐야 하므로 테스트 트랜잭션 없이 돌고, 커밋한 데이터는 끝날 때 지운다(CategoryDeleteRaceTest와
 * 같다).
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class LedgerRoleChangeRaceTest {

    static final Duration TIMEOUT = Duration.ofSeconds(10);

    @Autowired LedgerService ledgerService;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    User owner;
    User member;
    UUID ledgerId;

    @BeforeEach
    void setUp() {
        owner = fixtures.user("role-race-owner@example.com");
        member = fixtures.user("role-race-member@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
    }

    /** 참조하는 쪽부터 지운다. 사용자마다 가입 때 만든 장부가 하나씩 있다. */
    @AfterEach
    void removeCommittedData() {
        List<UUID> users = List.of(owner.getId(), member.getId());
        List<UUID> ledgers = jdbc.queryForList(
                "select distinct ledger_id from ledger_member where user_id in (?, ?)", UUID.class,
                owner.getId(), member.getId());
        for (UUID ledger : ledgers) {
            jdbc.update("delete from category where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger where id = ?", ledger);
        }
        for (UUID user : users) {
            jdbc.update("delete from user_consent where user_id = ?", user);
            jdbc.update("delete from users where id = ?", user);
        }
    }

    @Test
    void 소유권이_넘어가는_사이_바꾸면_커밋을_기다렸다가_소유자가_아니라고_거부된다() {
        CompletableFuture<LedgerMember> changing = whileUncommitted(() -> {
            lockLedger();
            // 대상에게 소유권을 넘긴다. 소유자는 장부에 하나라서(uq_ledger_member_owner) 내 쪽을 먼저 내린다.
            setRole(owner, LedgerRole.MEMBER);
            setRole(member, LedgerRole.OWNER);
        }, () -> ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.VIEWER));

        assertThat(outcome(changing)).isExactlyInstanceOf(NotLedgerOwnerException.class);
        assertThat(role(member)).as("새 소유자를 내리지 않는다").isEqualTo("OWNER");
        assertThat(role(owner)).isEqualTo("MEMBER");
    }

    @Test
    void 대상이_내보내지는_사이_바꾸면_커밋을_기다렸다가_없는_대상으로_거부된다() {
        CompletableFuture<LedgerMember> changing = whileUncommitted(() -> {
            lockLedger();
            jdbc.update("delete from ledger_member where ledger_id = ? and user_id = ?", ledgerId, member.getId());
        }, () -> ledgerService.changeRole(owner.getId(), ledgerId, member.getId(), LedgerRole.VIEWER));

        assertThat(outcome(changing)).isExactlyInstanceOf(NotFoundException.class);
        assertThat(jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ? and user_id = ?",
                Long.class, ledgerId, member.getId())).isZero();
    }

    // ---------------------------------------------------------------- 도우미

    private void lockLedger() {
        jdbc.queryForObject("select id from ledger where id = ? for update", UUID.class, ledgerId);
    }

    private void setRole(User user, LedgerRole role) {
        jdbc.update("update ledger_member set role = ? where ledger_id = ? and user_id = ?",
                role.name(), ledgerId, user.getId());
    }

    private String role(User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, user.getId());
    }

    /**
     * 한 트랜잭션에서 change를 하고, 커밋하기 전에 다른 스레드에서 other를 시작한다. other가 그 트랜잭션의 잠금을 기다리게 된
     * 것을 본 뒤 커밋한다.
     */
    private <T> CompletableFuture<T> whileUncommitted(Runnable change, Supplier<T> other) {
        return transactionTemplate.execute(status -> {
            change.run();
            CompletableFuture<T> waiting = CompletableFuture.supplyAsync(other)
                    .orTimeout(2 * TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            // 같은 스레드에서 물어야 이 트랜잭션의 연결(pg_backend_pid)을 기준으로 본다.
            await().pollInSameThread().atMost(TIMEOUT).until(() -> jdbc.queryForObject("""
                    select exists (select 1 from pg_locks
                                    where not granted and pg_backend_pid() = any (pg_blocking_pids(pid)))
                    """, Boolean.class));
            return waiting;
        });
    }

    /** 끝난 결과. 실패했으면 그 예외다. */
    private static Object outcome(CompletableFuture<?> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            return e.getCause();
        }
    }
}
