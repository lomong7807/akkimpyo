package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.accountbook.common.InviteNotUsableException;
import app.accountbook.common.MemberLimitReachedException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Duration;
import java.time.Instant;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 초대 참여가 다른 구성원 변경과 겹칠 때(#617, ADR 009 결정 6·7). 참여는 장부 행을 {@code FOR UPDATE}로 잠근 뒤 구성원, 지난 구성원
 * 기록, 초대 상태, 정원을 따로 다시 읽는다. 그래서 뒤에 온 쪽은 앞의 커밋을 기다렸다가 바뀐 구성원으로 판단한다. 두 트랜잭션이
 * 실제로 겹쳐야 하므로 테스트 트랜잭션 없이 돌고 커밋한 데이터는 끝날 때 지운다(LedgerMemberExitRaceTest와 같다). 시계는 멈춘
 * 시계이고 마이크로초 아래 자리가 있는 시각에 세워 두 시각을 같은 정밀도로 견주는지 본다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class InviteAcceptRaceTest {

    static final Duration TIMEOUT = Duration.ofSeconds(10);
    static final Instant NOW = Instant.parse("2026-12-02T05:00:00.123456789Z");

    @Autowired LedgerInviteService inviteService;
    @Autowired LedgerService ledgerService;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private final List<User> users = new ArrayList<>();
    private final Set<UUID> ledgers = new HashSet<>();

    @BeforeEach
    void stopClock() {
        clock.stopAt(NOW);
    }

    /** 참조하는 쪽부터 지운다. 가입 때 만든 장부, 지금 속한 장부, 지난 장부를 모두 지운다. */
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
            jdbc.update("delete from ledger_invite where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_past_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger_member where ledger_id = ?", ledger);
            jdbc.update("delete from ledger where id = ?", ledger);
        }
        for (User user : users) {
            jdbc.update("delete from user_consent where user_id = ?", user.getId());
            jdbc.update("delete from users where id = ?", user.getId());
        }
    }

    /** 19명인 장부에 둘이 동시에 참여하면 한 명만 들어가고 뒤에 온 쪽은 잠금을 기다렸다가 정원에 막힌다. */
    @Test
    void 남은_한_자리에_둘이_동시에_참여하면_한_명만_들어가고_다른_쪽은_정원에_막힌다() {
        User owner = user();
        UUID ledgerId = fixtures.personalLedgerId(owner);
        for (int i = 0; i < 18; i++) {
            fixtures.addMember(ledgerId, user(), LedgerRole.VIEWER);
        }
        InviteKey key = InviteKey.ofToken(inviteService.create(owner.getId(), ledgerId, LedgerRole.MEMBER, 7).getToken());
        User first = user();
        User second = user();

        CompletableFuture<InviteAcceptance> late = whileUncommitted(
                () -> inviteService.accept(first.getId(), key),
                () -> inviteService.accept(second.getId(), key));

        assertThat(outcome(late)).isExactlyInstanceOf(MemberLimitReachedException.class);
        assertThat(memberCount(ledgerId)).isEqualTo(LedgerMember.LIMIT);
        assertThat(role(ledgerId, first)).isEqualTo("MEMBER");
        assertThat(role(ledgerId, second)).isNull();
        assertThat(joinedCount(key)).isEqualTo(1);
    }

    /** 같은 사람이 같은 초대로 두 번 동시에 참여하면 뒤에 온 쪽은 이미 구성원이고 참여 수는 한 번만 오른다. */
    @Test
    void 같은_사람이_동시에_두_번_참여하면_뒤의_것은_이미_구성원이다() {
        User owner = user();
        UUID ledgerId = fixtures.personalLedgerId(owner);
        InviteKey key = InviteKey.ofCode(inviteService.create(owner.getId(), ledgerId, LedgerRole.VIEWER, 1).getCode());
        User joiner = user();

        CompletableFuture<InviteAcceptance> late = whileUncommitted(
                () -> inviteService.accept(joiner.getId(), key),
                () -> inviteService.accept(joiner.getId(), key));

        assertThat(outcome(late)).isEqualTo(new InviteAcceptance(ledgerId, LedgerRole.VIEWER, true));
        assertThat(memberCount(ledgerId)).isEqualTo(2);
        assertThat(joinedCount(key)).isEqualTo(1);
    }

    /**
     * 내보내는 트랜잭션이 커밋하기 전에 그 사람이 같은 시각에 만든 초대로 참여하면, 참여는 장부 잠금을 기다렸다가 커밋된 지난 구성원
     * 기록(내보낸 시각 = 초대를 만든 시각)을 읽고 INVITE_UNUSABLE이다. 잠금을 기다리지 않고 먼저 읽었다면 아직 구성원이라
     * alreadyMember였을 것이다.
     */
    @Test
    void 내보내는_사이_같은_시각에_만든_초대로_참여하면_잠금을_기다렸다가_쓸_수_없다() {
        User owner = user();
        User target = user();
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, target, LedgerRole.MEMBER);
        InviteKey key = InviteKey.ofToken(inviteService.create(owner.getId(), ledgerId, LedgerRole.MEMBER, 7).getToken());

        CompletableFuture<InviteAcceptance> accepting = whileUncommitted(
                () -> ledgerService.remove(owner.getId(), ledgerId, target.getId()),
                () -> inviteService.accept(target.getId(), key));

        assertThat(outcome(accepting)).isInstanceOfSatisfying(InviteNotUsableException.class,
                e -> assertThat(e.reason()).isEqualTo(InviteNotUsableException.Reason.UNUSABLE));
        assertThat(role(ledgerId, target)).isNull();
        assertThat(jdbc.queryForObject("""
                select p.ended_at = i.created_at from ledger_past_member p, ledger_invite i
                 where p.ledger_id = ? and p.user_id = ? and i.token = ?
                """, Boolean.class, ledgerId, target.getId(), key.token())).as("두 시각이 같다").isTrue();
        assertThat(joinedCount(key)).isZero();
    }

    /** 내보낸 1마이크로초 뒤에 만든 초대는 내보내는 커밋을 기다렸다가 들어간다. */
    @Test
    void 내보내는_사이_그_뒤에_만든_초대로_참여하면_기다렸다가_들어간다() {
        User owner = user();
        User target = user();
        UUID ledgerId = fixtures.personalLedgerId(owner);
        fixtures.addMember(ledgerId, target, LedgerRole.MEMBER);
        clock.stopAt(NOW.plusNanos(1_000));
        InviteKey key = InviteKey.ofCode(inviteService.create(owner.getId(), ledgerId, LedgerRole.VIEWER, 7).getCode());
        clock.stopAt(NOW);

        CompletableFuture<InviteAcceptance> accepting = whileUncommitted(
                () -> ledgerService.remove(owner.getId(), ledgerId, target.getId()),
                () -> inviteService.accept(target.getId(), key));

        assertThat(outcome(accepting)).isEqualTo(new InviteAcceptance(ledgerId, LedgerRole.VIEWER, false));
        assertThat(role(ledgerId, target)).isEqualTo("VIEWER");
        assertThat(joinedCount(key)).isEqualTo(1);
    }

    private User user() {
        User user = fixtures.user("invite-race-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com");
        users.add(user);
        return user;
    }

    private String role(UUID ledgerId, User user) {
        List<String> roles = jdbc.queryForList("select role from ledger_member where ledger_id = ? and user_id = ?",
                String.class, ledgerId, user.getId());
        return roles.isEmpty() ? null : roles.getFirst();
    }

    private int memberCount(UUID ledgerId) {
        return jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ?", Integer.class, ledgerId);
    }

    private int joinedCount(InviteKey key) {
        return jdbc.queryForObject("select joined_count from ledger_invite where token = ? or code = ?", Integer.class,
                key.token(), key.code());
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

    /** 끝난 결과. 실패했으면 그 예외이고 성공했으면 결과다. */
    private static Object outcome(CompletableFuture<?> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            return e.getCause();
        }
    }
}
