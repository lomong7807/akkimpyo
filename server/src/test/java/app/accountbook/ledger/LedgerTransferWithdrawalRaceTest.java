package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.auth.WithdrawalService;
import app.accountbook.common.InvalidStateException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.PasswordCheck;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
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
 * 소유권 넘기기와 받는 사람의 탈퇴 신청이 겹칠 때(#685). 둘 중 하나만 성공해야 한다. 받는 사람이 다른 구성원이 있는 장부의
 * 소유자가 된 채 탈퇴 유예에 들어가면 영구 삭제가 그 계정을 건너뛰기 때문이다. 넘기기는 받는 사람의 사용자 행을
 * FOR NO KEY UPDATE로(#753) 잠근 뒤 장부 행을 잠그고, 탈퇴 신청은 같은 사용자 행을 FOR NO KEY UPDATE로 잠근 뒤 다른 구성원이
 * 있는 내 장부를 다시 센다.
 * 그래서 뒤에 온 쪽은 앞의 커밋을 기다렸다가 바뀐 상태로 판단한다. 두 트랜잭션이 실제로 겹쳐야 하므로 테스트 트랜잭션 없이
 * 돌고, 커밋한 데이터는 끝날 때 지운다(LedgerMemberExitRaceTest와 같다).
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class LedgerTransferWithdrawalRaceTest {

    static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** {@link Fixtures#user}가 만든 사용자의 비밀번호. */
    static final String PASSWORD = "password1";

    @Autowired LedgerService ledgerService;
    @Autowired WithdrawalService withdrawalService;
    @Autowired UserService userService;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private final List<User> users = new ArrayList<>();

    /** 참조하는 쪽부터 지운다. 가입 때 만든 장부와 지금 속한 장부를 모두 지운다. */
    @AfterEach
    void removeCommittedData() {
        Set<UUID> ledgers = new HashSet<>();
        for (User user : users) {
            ledgers.addAll(jdbc.queryForList("select ledger_id from ledger_member where user_id = ?", UUID.class,
                    user.getId()));
        }
        for (UUID ledger : ledgers) {
            jdbc.update("delete from category where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_invite where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger where id = ?", ledger);
        }
        for (User user : users) {
            jdbc.update("delete from user_consent where user_id = ?", user.getId());
            jdbc.update("delete from users where id = ?", user.getId());
        }
    }

    @Test
    void 탈퇴_신청이_커밋되기_전에_넘기면_커밋을_기다렸다가_409로_거부되고_소유자는_그대로다() {
        User owner = user("tw-race-owner@example.com");
        User heir = user("tw-race-heir@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, heir, LedgerRole.MEMBER);
        // WithdrawalService와 같은 순서: 확인은 트랜잭션 밖, 기록은 트랜잭션 안.
        PasswordCheck check = userService.checkWithdrawal(heir.getId(), PASSWORD);

        CompletableFuture<Void> transferring = whileUncommitted(
                () -> userService.recordWithdrawal(check),
                run(() -> ledgerService.transferOwnership(owner.getId(), ledgerId, heir.getId())));

        assertThat(outcome(transferring)).isExactlyInstanceOf(InvalidStateException.class);
        assertThat(role(ledgerId, owner)).isEqualTo("OWNER");
        assertThat(role(ledgerId, heir)).isEqualTo("MEMBER");
        assertThat(withdrawing(heir)).isTrue();
    }

    @Test
    void 넘기기가_커밋되기_전에_탈퇴를_신청하면_커밋을_기다렸다가_다른_구성원이_있는_내_장부로_거부된다() {
        User owner = user("tw-race-owner2@example.com");
        User heir = user("tw-race-heir2@example.com");
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, heir, LedgerRole.MEMBER);

        CompletableFuture<Void> withdrawing = whileUncommitted(
                () -> ledgerService.transferOwnership(owner.getId(), ledgerId, heir.getId()),
                run(() -> withdrawalService.withdraw(heir.getId(), PASSWORD)));

        assertThat(outcome(withdrawing)).isExactlyInstanceOf(InvalidStateException.class);
        assertThat(role(ledgerId, heir)).isEqualTo("OWNER");
        assertThat(role(ledgerId, owner)).isEqualTo("MEMBER");
        assertThat(withdrawing(heir)).isFalse();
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

    private boolean withdrawing(User user) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "select withdrawal_last_day is not null from users where id = ?", Boolean.class, user.getId()));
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
