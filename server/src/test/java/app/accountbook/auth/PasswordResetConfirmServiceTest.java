package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.PasswordCheck;
import app.accountbook.user.UserService;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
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
 * 비밀번호 재설정 링크의 확인과 새 비밀번호 저장(#507, F-013). 토큰은 만든 시각부터 30분 동안 한 번만 쓴다(P-107). 저장은
 * 사용자 행 잠금, 토큰의 조건부 사용, 해시 저장, 모든 계열 폐기, 남은 토큰 무효화를 한 트랜잭션에서 한다(ADR 001).
 *
 * <p>동시에 도는 트랜잭션을 보므로 테스트를 트랜잭션으로 감싸지 않고 커밋한 행을 끝날 때 지운다. 토큰은 서비스가 만든 것과 같은
 * 모양(SHA-256만 저장)으로 표에 직접 넣는다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class PasswordResetConfirmServiceTest {

    /** 서울 23:45. 다른 테스트가 커밋하는 행과 겹치지 않는 시각이다. */
    private static final Instant NOW = Instant.parse("2030-04-01T14:45:00Z");
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private static final String NEW_PASSWORD = "password2";
    private static final String UNUSABLE = "비밀번호 재설정 링크를 쓸 수 없습니다.";

    @Autowired PasswordResetConfirmService service;
    @Autowired PasswordResetService resetRequests;
    @Autowired RefreshTokenService refreshTokens;
    @Autowired UserService userService;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired StoppedClock clock;

    private final List<UUID> users = new ArrayList<>();

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
    }

    @AfterEach
    void tearDown() {
        users.forEach(id -> {
            jdbc.update("delete from password_reset_token where user_id = ?", id);
            RefreshTokenRows.deleteUser(jdbc, id);
        });
    }

    /** 경계는 만든 시각부터 30분이다(P-107). 29분 59초는 쓸 수 있고 30분 0초부터 쓸 수 없다. */
    @Test
    void 만든_뒤_29분_59초에는_확인도_저장도_되고_30분_0초에는_둘_다_409다() {
        UUID early = user();
        String earlyToken = token(early, NOW);
        UUID late = user();
        String lateToken = token(late, NOW);

        clock.stopAt(NOW.plus(LIFETIME).minusSeconds(1));
        assertThatNoException().isThrownBy(() -> service.check(earlyToken));
        service.confirm(earlyToken, NEW_PASSWORD);

        clock.stopAt(NOW.plus(LIFETIME));
        assertUnusable(() -> service.check(lateToken));
        assertUnusable(() -> service.confirm(lateToken, NEW_PASSWORD));

        assertThat(passwordMatches(early, NEW_PASSWORD)).isTrue();
        assertThat(usedAt(earlyToken)).isEqualTo(NOW.plus(LIFETIME).minusSeconds(1));
        assertThat(passwordHash(late)).as("바꾸지 않았다").isEqualTo("h");
        assertThat(usedAt(lateToken)).isNull();
    }

    @Test
    void 확인은_토큰을_쓰지_않는다() {
        UUID userId = user();
        String token = token(userId, NOW);

        service.check(token);
        service.check(token);

        assertThat(usedAt(token)).isNull();
        assertThat(passwordHash(userId)).isEqualTo("h");
        service.confirm(token, NEW_PASSWORD);
        assertThat(passwordMatches(userId, NEW_PASSWORD)).isTrue();
    }

    /** 모르는, 만료된, 쓴, 새 요청 때문에 무효가 된 토큰은 확인과 저장 모두 같은 예외, 같은 문구다(모호한 곳 13). */
    @Test
    void 쓸_수_없는_토큰은_모두_같은_예외와_문구다() {
        UUID userId = user();
        String expired = token(userId, NOW.minus(LIFETIME));
        String used = token(userId, NOW.minusSeconds(120));
        jdbc.update("update password_reset_token set used_at = ? where token_hash = ?",
                Timestamp.from(NOW.minusSeconds(60)), RefreshTokenRows.sha256(used));
        UUID other = user();
        String replaced = token(other, NOW.minusSeconds(60));
        resetRequests.request(emailOf(other));
        assertThat(tokenRows(other)).as("새 요청이 이전 토큰을 지웠다").singleElement()
                .satisfies(row -> assertThat((byte[]) row.get("token_hash")).isNotEqualTo(RefreshTokenRows.sha256(replaced)));

        for (String token : List.of("marker-unknown-" + "a".repeat(28), expired, used, replaced, " ", "토큰")) {
            assertUnusable(() -> service.check(token));
            assertUnusable(() -> service.confirm(token, NEW_PASSWORD));
        }
        assertThat(passwordHash(userId)).isEqualTo("h");
        assertThat(passwordHash(other)).isEqualTo("h");
    }

    /** 입력 오류는 토큰을 보기 전에 낸다(ADR 002 5절). 토큰을 쓰지 않는다. */
    @Test
    void 새_비밀번호가_규칙에_맞지_않으면_입력_오류이고_토큰을_쓰지_않는다() {
        UUID userId = user();
        String token = token(userId, NOW);

        Throwable thrown = catchThrowable(() -> service.confirm(token, "short"));
        Throwable unknown = catchThrowable(() -> service.confirm("marker-unknown", "short"));
        Throwable missing = catchThrowable(() -> service.confirm(null, null));

        assertThat(fieldErrors(thrown)).containsExactly("newPassword:INVALID_FORMAT");
        assertThat(fieldErrors(unknown)).as("모르는 토큰이어도 409보다 400이 먼저다").containsExactly("newPassword:INVALID_FORMAT");
        assertThat(fieldErrors(missing)).containsExactly("token:REQUIRED", "newPassword:REQUIRED");
        assertThatThrownBy(() -> service.check("")).isInstanceOf(InvalidRequestException.class);
        assertThat(usedAt(token)).isNull();
        assertThat(passwordHash(userId)).isEqualTo("h");
    }

    /** 성공하면 해시를 저장하고, 그 사용자의 모든 계열을 폐기하고, 쓰지 않은 남은 토큰을 지운다. 다른 사용자는 그대로다. */
    @Test
    void 저장하면_모든_계열을_폐기하고_남은_토큰을_무효로_한다() {
        UUID userId = user();
        UUID other = user();
        refreshTokens.issue(userId);
        refreshTokens.issue(userId);
        refreshTokens.issue(other);
        String oldUsed = token(userId, NOW.minusSeconds(600));
        jdbc.update("update password_reset_token set used_at = ? where token_hash = ?",
                Timestamp.from(NOW.minusSeconds(540)), RefreshTokenRows.sha256(oldUsed));
        String token = token(userId, NOW.minusSeconds(120));
        String newer = token(userId, NOW.minusSeconds(60));
        String others = token(other, NOW);

        service.confirm(token, NEW_PASSWORD);

        assertThat(passwordMatches(userId, NEW_PASSWORD)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from refresh_token_family where user_id = ? and revoked_at is null",
                Integer.class, userId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from refresh_token_family where user_id = ? and revoked_at is null",
                Integer.class, other)).isOne();
        assertThat(usedAt(token)).isEqualTo(NOW);
        assertThat(tokenRows(userId)).as("쓴 토큰은 정리에 맡기고, 쓰지 않은 토큰은 지운다")
                .extracting(row -> (byte[]) row.get("token_hash"))
                .containsExactlyInAnyOrder(RefreshTokenRows.sha256(oldUsed), RefreshTokenRows.sha256(token));
        assertUnusable(() -> service.check(newer));
        assertThat(usedAt(others)).isNull();
        assertThat(passwordHash(other)).isEqualTo("h");
    }

    /** 유예 중인 계정도 재설정할 수 있고, 재설정만으로 탈퇴가 취소되지 않는다(W2, 모호한 곳 7, PR #519 security). */
    @Test
    void 탈퇴_유예_중인_계정도_재설정하고_탈퇴_신청은_그대로다() {
        UUID userId = user();
        Timestamp requestedAt = Timestamp.from(NOW.minusSeconds(86_400));
        LocalDate lastDay = LocalDate.of(2030, 4, 30);
        jdbc.update("update users set withdrawal_requested_at = ?, withdrawal_last_day = ? where id = ?",
                requestedAt, lastDay, userId);
        assertThat(userService.isActive(userId)).isFalse();
        String token = token(userId, NOW);

        service.check(token);
        service.confirm(token, NEW_PASSWORD);

        assertThat(passwordMatches(userId, NEW_PASSWORD)).isTrue();
        Map<String, Object> row = jdbc.queryForMap(
                "select withdrawal_requested_at, withdrawal_last_day from users where id = ?", userId);
        assertThat(row.get("withdrawal_requested_at")).isEqualTo(requestedAt);
        assertThat(((java.sql.Date) row.get("withdrawal_last_day")).toLocalDate()).isEqualTo(lastDay);
        assertThat(userService.isActive(userId)).as("여전히 유예 중이다").isFalse();
    }

    /** 같은 토큰으로 동시에 와도 하나만 성공한다. 나머지는 쓸 수 없는 토큰과 같은 예외다. */
    @Test
    void 같은_토큰의_동시_저장은_하나만_성공한다() throws Exception {
        for (int round = 0; round < 3; round++) {
            UUID userId = user();
            String token = token(userId, NOW);
            refreshTokens.issue(userId);

            List<Throwable> outcomes = concurrently(2, () -> service.confirm(token, NEW_PASSWORD + "x"));

            assertThat(outcomes).as("하나만 성공").filteredOn(outcome -> outcome == null).hasSize(1);
            assertThat(outcomes).filteredOn(outcome -> outcome != null).singleElement()
                    .satisfies(failed -> assertThat(failed).isExactlyInstanceOf(InvalidStateException.class)
                            .hasMessage(UNUSABLE));
            assertThat(usedAt(token)).isEqualTo(NOW);
            assertThat(passwordMatches(userId, NEW_PASSWORD + "x")).isTrue();
            assertThat(jdbc.queryForObject("select count(*) from refresh_token_family where user_id = ? and revoked_at is null",
                    Integer.class, userId)).isZero();
        }
    }

    /**
     * 재설정 요청(#503)은 사용자 행을 잠근 뒤 쓰지 않은 토큰을 지운다. 저장도 사용자 행을 먼저 잠그고 토큰을 쓰므로 둘이 서로를
     * 기다리지 않는다(교착이 없다). 요청이 먼저 잠갔으면 저장은 기다렸다가, 요청이 지운 토큰이라 쓸 수 없다고 끝난다.
     */
    @Test
    void 사용자_행을_먼저_잠가_같은_사용자의_재설정_요청과_교착하지_않는다() throws Exception {
        UUID userId = user();
        String token = token(userId, NOW);
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService threads = Executors.newFixedThreadPool(2);
        try {
            Future<?> request = threads.submit(() -> {
                transactionTemplate.executeWithoutResult(status -> {
                    jdbc.queryForObject("select id from users where id = ? for no key update", UUID.class, userId);
                    locked.countDown();
                    await(go);
                    jdbc.update("delete from password_reset_token where user_id = ? and used_at is null", userId);
                });
                return null;
            });
            locked.await(10, TimeUnit.SECONDS);
            Future<?> confirm = threads.submit(() -> {
                service.confirm(token, NEW_PASSWORD);
                return null;
            });
            awaitLockWait();
            go.countDown();

            request.get(10, TimeUnit.SECONDS);
            Throwable thrown = catchThrowable(() -> confirm.get(10, TimeUnit.SECONDS));
            assertThat(thrown).cause().isExactlyInstanceOf(InvalidStateException.class).hasMessage(UNUSABLE);
        } finally {
            go.countDown();
            threads.shutdownNow();
        }
        assertThat(passwordHash(userId)).isEqualTo("h");
        assertThat(tokenRows(userId)).isEmpty();
    }

    @Test
    void 로그에는_토큰과_그_해시와_비밀번호가_없다() {
        UUID userId = user();
        String token = token(userId, NOW);
        String unknown = "marker-unknown-" + "b".repeat(28);

        try (CapturedLogs logs = CapturedLogs.start()) {
            service.check(token);
            service.confirm(token, NEW_PASSWORD);
            catchThrowable(() -> service.check(token));
            catchThrowable(() -> service.confirm(token, NEW_PASSWORD));
            catchThrowable(() -> service.confirm(unknown, NEW_PASSWORD));

            assertThat(serviceEvents(logs)).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                    "비밀번호 재설정: 사용자 " + userId,
                    "비밀번호 재설정 실패: 쓸 수 없는 링크",
                    "비밀번호 재설정 실패: 쓸 수 없는 링크");
            byte[] hash = RefreshTokenRows.sha256(token);
            assertThat(logs.text()).doesNotContain(token, unknown, NEW_PASSWORD, HexFormat.of().formatHex(hash),
                    Base64.getEncoder().encodeToString(hash), Base64.getUrlEncoder().withoutPadding().encodeToString(hash));
        }
    }

    // ---------------------------------------------------------------- 도우미

    private UUID user() {
        UUID id = RefreshTokenRows.insertUser(jdbc);
        users.add(id);
        return id;
    }

    /** 서비스가 만드는 것과 같은 모양의 토큰 행을 넣고 원문을 준다. */
    private String token(UUID userId, Instant createdAt) {
        String token = "marker-" + UUID.randomUUID().toString().replace("-", "").substring(0, 32) + "-test";
        jdbc.update("""
                insert into password_reset_token (id, user_id, token_hash, created_at, expires_at)
                values (?, ?, ?, ?, ?)
                """, UUID.randomUUID(), userId, RefreshTokenRows.sha256(token), Timestamp.from(createdAt),
                Timestamp.from(createdAt.plus(LIFETIME)));
        return token;
    }

    private Instant usedAt(String token) {
        Timestamp usedAt = jdbc.queryForObject("select used_at from password_reset_token where token_hash = ?",
                Timestamp.class, RefreshTokenRows.sha256(token));
        return usedAt == null ? null : usedAt.toInstant();
    }

    private List<Map<String, Object>> tokenRows(UUID userId) {
        return jdbc.queryForList("select * from password_reset_token where user_id = ?", userId);
    }

    private String emailOf(UUID userId) {
        return jdbc.queryForObject("select email from users where id = ?", String.class, userId);
    }

    private String passwordHash(UUID userId) {
        return jdbc.queryForObject("select password_hash from users where id = ?", String.class, userId);
    }

    private boolean passwordMatches(UUID userId, String password) {
        PasswordCheck check = userService.checkLogin(emailOf(userId), password).passed();
        return check != null && check.userId().equals(userId);
    }

    private static void assertUnusable(Runnable call) {
        assertThatThrownBy(call::run).isExactlyInstanceOf(InvalidStateException.class).hasMessage(UNUSABLE);
    }

    private static List<String> fieldErrors(Throwable thrown) {
        assertThat(thrown).isInstanceOf(InvalidRequestException.class);
        return ((InvalidRequestException) thrown).errors().stream()
                .map(error -> error.field() + ":" + error.code())
                .toList();
    }

    /** 같은 일을 {@code count}개 스레드에서 한꺼번에 시작한다. 결과는 성공이면 null, 실패면 그 예외다. */
    private static List<Throwable> concurrently(int count, Runnable call) throws Exception {
        CountDownLatch ready = new CountDownLatch(count);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService callers = Executors.newFixedThreadPool(count);
        try {
            List<Future<Throwable>> calls = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                calls.add(callers.submit(() -> {
                    ready.countDown();
                    go.await();
                    return catchThrowable(call::run);
                }));
            }
            ready.await();
            go.countDown();
            List<Throwable> outcomes = new ArrayList<>();
            for (Future<Throwable> outcome : calls) {
                outcomes.add(outcome.get(30, TimeUnit.SECONDS));
            }
            return outcomes;
        } finally {
            callers.shutdownNow();
        }
    }

    /** 다른 트랜잭션이 잡은 잠금을 기다리는 세션이 생길 때까지 기다린다. */
    private void awaitLockWait() throws InterruptedException {
        Instant deadline = Instant.now().plusSeconds(10);
        while (jdbc.queryForObject("select count(*) from pg_locks where not granted", Integer.class) == 0) {
            assertThat(Instant.now()).as("저장이 사용자 행 잠금을 기다리지 않았다").isBefore(deadline);
            Thread.sleep(20);
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private static List<ILoggingEvent> serviceEvents(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(PasswordResetConfirmService.class.getName()))
                .toList();
    }
}
