package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.common.LedgerLimitReachedException;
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
 * 같은 사용자의 장부 만들기가 겹쳐도 소유한 장부가 20개를 넘지 않는다(#664). 만들기는 요청자의 사용자 행을
 * {@code FOR NO KEY UPDATE}로 잠근 뒤 소유한 장부를 세므로, 19개에서 둘이 겹치면 뒤에 온 쪽이 앞의 커밋을 기다렸다가 20개를
 * 보고 거절된다. 소유권 넘기기(#753)도 받는 사람의 사용자 행을 같은 세기로 잠근 뒤(장부 행보다 먼저) 받는 사람의 장부를 세므로,
 * 같은 사람에게 넘기는 둘과 그 사람의 만들기가 겹쳐도 같다. 두 트랜잭션이 실제로 겹쳐야 하므로 테스트 트랜잭션 없이 돌고,
 * 커밋한 데이터는 끝날 때 지운다(LedgerTransferWithdrawalRaceTest와 같다).
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class LedgerCreateLimitRaceTest {

    static final Duration TIMEOUT = Duration.ofSeconds(10);

    @Autowired LedgerService ledgerService;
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
    void 소유한_장부가_19개일_때_둘이_겹쳐_만들면_뒤의_것은_앞의_커밋을_기다렸다가_거절되고_20개다() {
        User me = user("cl-race@example.com");
        ownLedgers(me, 18);
        assertThat(owned(me)).isEqualTo(19);

        CompletableFuture<LedgerSummary> later = whileUncommitted(
                () -> ledgerService.createWithinLimit(me.getId(), "먼저"),
                () -> ledgerService.createWithinLimit(me.getId(), "나중"));

        assertThat(outcome(later)).isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(me)).isEqualTo(20);
        assertThat(jdbc.queryForList("""
                select l.name from ledger l join ledger_member m on m.ledger_id = l.id
                 where m.user_id = ? and l.name in ('먼저', '나중')
                """, String.class, me.getId())).containsExactly("먼저");
    }

    // ---------------------------------------------------------------- 소유권 넘기기(#753)

    @Test
    void 받는_사람이_19개일_때_같은_사람에게_둘이_겹쳐_넘기면_뒤의_것은_앞의_커밋을_기다렸다가_거절되고_20개다() {
        User heir = user("tl-race-heir@example.com");
        ownLedgers(heir, 18);
        User first = user("tl-race-first@example.com");
        User second = user("tl-race-second@example.com");
        UUID firstLedger = sharedWith(first, heir);
        UUID secondLedger = sharedWith(second, heir);
        assertThat(owned(heir)).isEqualTo(19);

        CompletableFuture<Void> later = whileUncommitted(
                () -> ledgerService.transferOwnership(first.getId(), firstLedger, heir.getId()),
                run(() -> ledgerService.transferOwnership(second.getId(), secondLedger, heir.getId())));

        assertThat(outcome(later)).isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(heir)).isEqualTo(20);
        assertThat(role(firstLedger, heir)).isEqualTo("OWNER");
        assertThat(role(secondLedger, second)).isEqualTo("OWNER");
        assertThat(role(secondLedger, heir)).isEqualTo("MEMBER");
    }

    @Test
    void 받는_사람이_19개일_때_넘기기가_커밋되기_전에_그_사람이_만들면_기다렸다가_거절되고_20개다() {
        User heir = user("tl-race-heir2@example.com");
        ownLedgers(heir, 18);
        User owner = user("tl-race-owner2@example.com");
        UUID ledgerId = sharedWith(owner, heir);

        CompletableFuture<LedgerSummary> creating = whileUncommitted(
                () -> ledgerService.transferOwnership(owner.getId(), ledgerId, heir.getId()),
                () -> ledgerService.createWithinLimit(heir.getId(), "겹친 만들기"));

        assertThat(outcome(creating)).isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(heir)).isEqualTo(20);
        assertThat(role(ledgerId, heir)).isEqualTo("OWNER");
    }

    @Test
    void 받는_사람이_19개일_때_그_사람의_만들기가_커밋되기_전에_넘기면_기다렸다가_거절되고_소유자는_그대로다() {
        User heir = user("tl-race-heir3@example.com");
        ownLedgers(heir, 18);
        User owner = user("tl-race-owner3@example.com");
        UUID ledgerId = sharedWith(owner, heir);

        CompletableFuture<Void> transferring = whileUncommitted(
                () -> ledgerService.createWithinLimit(heir.getId(), "먼저 만들기"),
                run(() -> ledgerService.transferOwnership(owner.getId(), ledgerId, heir.getId())));

        assertThat(outcome(transferring)).isExactlyInstanceOf(LedgerLimitReachedException.class);
        assertThat(owned(heir)).isEqualTo(20);
        assertThat(role(ledgerId, owner)).isEqualTo("OWNER");
        assertThat(role(ledgerId, heir)).isEqualTo("MEMBER");
    }

    // ---------------------------------------------------------------- 도우미

    /** 그 사용자가 소유자인 장부를 카테고리 없이 {@code count}개 더 넣는다. */
    private void ownLedgers(User user, int count) {
        for (int i = 0; i < count; i++) {
            UUID ledgerId = UUID.randomUUID();
            jdbc.update("insert into ledger (id, name, timezone, created_at) values (?, ?, 'Asia/Seoul', now())",
                    ledgerId, "소유" + i);
            jdbc.update("insert into ledger_member (id, ledger_id, user_id, role, created_at) "
                    + "values (?, ?, ?, 'OWNER', now())", UUID.randomUUID(), ledgerId, user.getId());
        }
    }

    /** owner가 가입 때 받은 장부에 member를 편집 가능으로 넣고 그 장부 id를 준다. */
    private UUID sharedWith(User owner, User member) {
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, member, LedgerRole.MEMBER);
        return ledgerId;
    }

    private String role(UUID ledgerId, User user) {
        return jdbc.queryForObject("select role from ledger_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, user.getId());
    }

    private static Supplier<Void> run(Runnable action) {
        return () -> {
            action.run();
            return null;
        };
    }

    private User user(String email) {
        User user = fixtures.user(email);
        users.add(user);
        return user;
    }

    private long owned(User user) {
        return jdbc.queryForObject("select count(*) from ledger_member where user_id = ? and role = 'OWNER'",
                Long.class, user.getId());
    }

    /**
     * 한 트랜잭션에서 change를 하고, 커밋하기 전에 다른 스레드에서 other를 시작한다. other가 그 트랜잭션의 잠금을 기다리게 된
     * 것을 본 뒤 커밋한다. 잠금이 없으면 other가 기다리지 않아 여기서 시간이 다 된다.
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

    /** 끝난 결과. 실패했으면 그 예외이고 성공했으면 그 값이다. */
    private static Object outcome(CompletableFuture<?> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            return e.getCause();
        }
    }
}
