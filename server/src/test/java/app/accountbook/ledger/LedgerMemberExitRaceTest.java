package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 소유권 넘기기와 내보내기가 겹칠 때(#615, ADR 009 결정 6). 둘 다 장부 행을 잠근 뒤 역할과 대상을 다시 읽으므로, 뒤에 온 쪽은
 * 앞의 커밋을 기다렸다가 바뀐 구성원으로 판단한다. 같은 사람을 두 장부에서 동시에 내보내면 그 사람의 구성원 행을 잠가 마지막
 * 장부 판정(F-831)이 한 번만 맞는다. 두 트랜잭션이 실제로 겹쳐야 하므로 테스트 트랜잭션 없이 돌고, 커밋한 데이터는 끝날 때
 * 지운다(LedgerRoleChangeRaceTest와 같다).
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class LedgerMemberExitRaceTest {

    static final Duration TIMEOUT = Duration.ofSeconds(10);

    @Autowired LedgerService ledgerService;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private final List<User> users = new ArrayList<>();
    private final Set<UUID> ledgers = new HashSet<>();

    /** 참조하는 쪽부터 지운다. 가입 때 만든 장부, 지금 속한 장부, 새로 만든 개인 장부를 모두 지운다. */
    @AfterEach
    void removeCommittedData() {
        for (User user : users) {
            ledgers.addAll(jdbc.queryForList("select ledger_id from ledger_member where user_id = ?", UUID.class,
                    user.getId()));
            ledgers.addAll(jdbc.queryForList("select ledger_id from ledger_past_member where user_id = ?", UUID.class,
                    user.getId()));
        }
        for (UUID ledger : ledgers) {
            jdbc.update("delete from category where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_past_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger where id = ?", ledger);
        }
        for (User user : users) {
            jdbc.update("delete from user_consent where user_id = ?", user.getId());
            jdbc.update("delete from users where id = ?", user.getId());
        }
    }

    @Test
    void 소유권을_넘기는_사이_받는_사람을_내보내면_커밋을_기다렸다가_소유자가_아니라고_거부된다() {
        User owner = user("exit-race-owner@example.com");
        User heir = user("exit-race-heir@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, heir, LedgerRole.MEMBER);

        CompletableFuture<Void> removing = whileUncommitted(
                () -> ledgerService.transferOwnership(owner.getId(), ledgerId, heir.getId()),
                run(() -> ledgerService.remove(owner.getId(), ledgerId, heir.getId())));

        assertThat(outcome(removing)).isExactlyInstanceOf(NotLedgerOwnerException.class);
        assertThat(role(ledgerId, heir)).as("새 소유자를 내보내지 않는다").isEqualTo("OWNER");
        assertThat(role(ledgerId, owner)).isEqualTo("MEMBER");
        assertThat(pastCount(heir)).isZero();
    }

    @Test
    void 내보내는_사이_그_사람에게_소유권을_넘기면_커밋을_기다렸다가_없는_사람으로_거부된다() {
        User owner = user("exit-race-owner2@example.com");
        User target = user("exit-race-target2@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, target, LedgerRole.MEMBER);

        CompletableFuture<Void> transferring = whileUncommitted(
                () -> ledgerService.remove(owner.getId(), ledgerId, target.getId()),
                run(() -> ledgerService.transferOwnership(owner.getId(), ledgerId, target.getId())));

        assertThat(outcome(transferring)).isInstanceOfSatisfying(InvalidRequestException.class, e -> {
            assertThat(e.field()).isEqualTo("userId");
            assertThat(e.code()).isEqualTo(FieldErrorCode.NOT_FOUND);
        });
        assertThat(role(ledgerId, owner)).isEqualTo("OWNER");
        assertThat(pastCount(target)).isEqualTo(1);
    }

    /** 둘 다 상대 장부가 남았다고 보면 그 사람에게 장부가 하나도 없게 된다. 뒤에 온 쪽이 기다렸다가 새 개인 장부를 만든다. */
    @Test
    void 같은_사람을_두_장부에서_동시에_내보내면_뒤에_끝난_쪽이_새_개인_장부를_하나_만든다() {
        User first = user("exit-race-first@example.com");
        User second = user("exit-race-second@example.com");
        User target = user("exit-race-target@example.com");
        UUID firstLedger = fixtures.personalLedgerId(first);
        UUID secondLedger = fixtures.personalLedgerId(second);
        ledgers.add(fixtures.personalLedgerId(target));
        fixtures.addMember(firstLedger, target, LedgerRole.MEMBER);
        fixtures.addMember(secondLedger, target, LedgerRole.VIEWER);
        jdbc.update("delete from ledger_member where user_id = ? and ledger_id not in (?, ?)", target.getId(),
                firstLedger, secondLedger);

        CompletableFuture<Void> removing = whileUncommitted(
                () -> ledgerService.remove(first.getId(), firstLedger, target.getId()),
                run(() -> ledgerService.remove(second.getId(), secondLedger, target.getId())));

        assertThat(outcome(removing)).isNull();
        List<UUID> remaining = jdbc.queryForList("select ledger_id from ledger_member where user_id = ?", UUID.class,
                target.getId());
        assertThat(remaining).hasSize(1).doesNotContain(firstLedger, secondLedger);
        assertThat(role(remaining.getFirst(), target)).isEqualTo("OWNER");
        assertThat(pastCount(target)).isEqualTo(2);
    }

    // ---------------------------------------------------------------- 도우미

    private User user(String email) {
        User user = fixtures.user(email);
        users.add(user);
        return user;
    }

    private String role(UUID ledgerId, User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, user.getId());
    }

    private long pastCount(User user) {
        return jdbc.queryForObject("select count(*) from ledger_past_member where user_id = ?", Long.class,
                user.getId());
    }

    private static Supplier<Void> run(Runnable action) {
        return () -> {
            action.run();
            return null;
        };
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

    /** 끝난 결과. 실패했으면 그 예외이고 성공했으면 null이다. */
    private static Object outcome(CompletableFuture<?> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            return e.getCause();
        }
    }
}
