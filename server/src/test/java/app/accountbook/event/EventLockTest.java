package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.awaitility.Awaitility.await;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.support.IntegrationTest;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 이벤트 쓰기는 장부 행을 잠근 뒤 겹침을 본다(#611, ADR 010 결정 1). 테스트가 한 트랜잭션에서 이벤트를 만들고 커밋하기 전에
 * 다른 연결이 겹치는 이벤트를 만들면, 그 요청은 장부 행 잠금에서 기다렸다가 커밋된 이벤트를 보고 거부된다. 잠금은
 * {@code FOR NO KEY UPDATE}라 같은 장부의 계좌 저장(FK 확인)은 기다리지 않는다. 커밋하므로 만든 행을 직접 지운다.
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Timeout(60)
class EventLockTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** 이 트랜잭션을 기다리는 연결이 있다. */
    private static final String BLOCKED_BY_THIS = """
            select exists (select 1 from pg_locks where not granted and pg_backend_pid() = any (pg_blocking_pids(pid)))
            """;
    private static final LocalDate DAY = LocalDate.of(2026, 11, 10);

    @Autowired EventService eventService;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactionTemplate;

    private UUID userId;
    private UUID ledgerId;
    private CompletableFuture<?> other;

    @BeforeEach
    void setUp() {
        userId = UUID.randomUUID();
        ledgerId = UUID.randomUUID();
        jdbc.update("""
                insert into users (id, email, password_hash, display_name, created_at)
                values (?, ?, 'hash', '잠금', now())
                """, userId, userId + "@example.com");
        jdbc.update("insert into ledger (id, name, created_at) values (?, '장부', now())", ledgerId);
        jdbc.update("""
                insert into ledger_member (id, ledger_id, user_id, role, created_at)
                values (?, ?, ?, 'OWNER', now())
                """, UUID.randomUUID(), ledgerId, userId);
    }

    @AfterEach
    void cleanUp() {
        if (other != null) {
            other.handle((result, error) -> null).orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join();
        }
        jdbc.update("delete from event where ledger_id = ?", ledgerId);
        jdbc.update("delete from account where ledger_id = ?", ledgerId);
        jdbc.update("delete from ledger_member where ledger_id = ?", ledgerId);
        jdbc.update("delete from ledger where id = ?", ledgerId);
        jdbc.update("delete from users where id = ?", userId);
    }

    @Test
    void 같은_장부의_겹치는_이벤트를_동시에_만들면_뒤의_요청은_기다렸다가_OVERLAP이다() {
        CompletableFuture<Throwable> second = new CompletableFuture<>();
        transactionTemplate.executeWithoutResult(status -> {
            eventService.create(userId, ledgerId, command("여행", DAY, DAY.plusDays(2)));
            other = CompletableFuture.supplyAsync(() -> catchThrowable(() ->
                    eventService.create(userId, ledgerId, command("출장", DAY.plusDays(1), DAY.plusDays(3)))))
                    .whenComplete((error, failure) -> second.complete(failure == null ? error : failure));
            awaitBlocked();
            assertThat(second).as("커밋 전에는 끝나지 않는다").isNotDone();
        });

        Throwable rejected = second.orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join();
        assertThat(rejected).isInstanceOf(InvalidRequestException.class);
        assertThat(((InvalidRequestException) rejected).errors())
                .extracting(error -> error.field() + ":" + error.code())
                .containsExactly("startDate:OVERLAP");
        assertThat(jdbc.queryForObject("select count(*) from event where ledger_id = ?", Long.class, ledgerId))
                .isEqualTo(1);
    }

    @Test
    void 이벤트_쓰기가_쥔_장부_잠금은_같은_장부의_계좌_저장을_막지_않는다() {
        transactionTemplate.executeWithoutResult(status -> {
            eventService.create(userId, ledgerId, command("여행", DAY, DAY.plusDays(2)));
            CompletableFuture<Integer> account = CompletableFuture.supplyAsync(() -> jdbc.update("""
                    insert into account (id, ledger_id, name, type, opening_date, created_at)
                    values (?, ?, '현금', 'CASH', DATE '2026-11-01', now())
                    """, UUID.randomUUID(), ledgerId));
            other = account;
            assertThat(account.orTimeout(TIMEOUT.toSeconds(), TimeUnit.SECONDS).join())
                    .as("이벤트 트랜잭션이 끝나기 전에 저장된다").isEqualTo(1);
        });
    }

    private void awaitBlocked() {
        await().pollInSameThread().pollInterval(Duration.ofMillis(20)).atMost(TIMEOUT)
                .until(() -> jdbc.queryForObject(BLOCKED_BY_THIS, Boolean.class));
    }

    private static EventCommand command(String name, LocalDate start, LocalDate end) {
        return new EventCommand(name, start, LocalTime.of(10, 0), end, LocalTime.of(10, 0), true);
    }
}
