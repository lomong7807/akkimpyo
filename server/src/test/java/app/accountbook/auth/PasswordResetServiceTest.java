package app.accountbook.auth;

import static app.accountbook.auth.RefreshTokenRows.sha256;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import app.accountbook.auth.RecordingPasswordResetMailer.Sent;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.HttpServerTest;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.UserService;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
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
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 비밀번호 재설정 요청(#503, F-012, P-107). 가입된 이메일이면 256비트 토큰을 만들어 SHA-256만 저장하고, 원문은 커밋한 뒤 다른
 * 스레드에서 메일의 링크로만 보낸다. 메일은 커밋한 뒤에 보내므로 이 클래스는 테스트를 트랜잭션으로 감싸지 않고 커밋한 행을
 * 끝날 때 지운다. 메일은 메모리에 모으는 테스트용 메일({@link RecordingPasswordResetMailer})로 받는다.
 *
 * <p>보내지 않았다는 것은 메일 스레드가 하나이고 차례대로 보낸다는 것으로 본다: 뒤에 보낸 메일이 왔을 때 앞의 요청이 보냈다면
 * 그 메일도 이미 와 있다.
 */
@IntegrationTest
@Import(StoppedClockConfig.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class PasswordResetServiceTest {

    /** 서울 23:45. 만료(30분 뒤)는 서울의 다음 날 00:15다. 다른 테스트가 커밋하는 행과 겹치지 않는 시각이다. */
    private static final Instant NOW = Instant.parse("2030-03-01T14:45:00Z");
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final String LINK = HttpServerTest.ORIGIN + "/password-reset/new#token=";
    private static final String TOKEN_FORMAT = "[A-Za-z0-9_-]{43}";

    @Autowired UserService userService;
    @Autowired JdbcClient jdbcClient;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired StoppedClock clock;
    @Autowired SecurityAudit audit;
    @Autowired ApplicationContext context;

    private final RecordingPasswordResetMailer mailer = new RecordingPasswordResetMailer();
    private final List<UUID> users = new ArrayList<>();
    private PasswordResetService service;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        service = new PasswordResetService(userService, jdbcClient, transactionTemplate, clock, mailer, audit,
                HttpServerTest.ORIGIN);
    }

    @AfterEach
    void tearDown() {
        service.shutdown();
        users.forEach(id -> {
            jdbc.update("delete from password_reset_token where user_id = ?", id);
            jdbc.update("delete from users where id = ?", id);
        });
    }

    @Test
    void 가입된_이메일이면_토큰의_해시만_저장하고_원문은_커밋한_뒤_다른_스레드에서_링크로_보낸다() throws Exception {
        UUID userId = user();
        String email = emailOf(userId);

        service.request(" \t" + email.toUpperCase(Locale.ROOT) + "\r\n\f");

        Sent mail = mailer.awaitCount(1).getFirst();
        assertThat(mail.address()).as("가입할 때 맞춘 주소(P-101)").isEqualTo(email);
        assertThat(mail.link()).startsWith(LINK).matches(".*#token=" + TOKEN_FORMAT);
        assertThat(mail.thread()).startsWith("password-reset-mail").isNotEqualTo(Thread.currentThread().getName());
        Map<String, Object> row = tokens(userId).getFirst();
        assertThat(row.keySet()).as("원문을 둘 칸이 없다")
                .containsExactlyInAnyOrder("id", "user_id", "token_hash", "created_at", "expires_at", "used_at");
        assertThat((byte[]) row.get("token_hash")).isEqualTo(sha256(mail.token()));
        assertThat(instant(row, "created_at")).isEqualTo(NOW);
        assertThat(instant(row, "expires_at")).as("만든 시각부터 30분(P-107)").isEqualTo(NOW.plus(Duration.ofMinutes(30)));
        assertThat(LocalDateTime.ofInstant(instant(row, "expires_at"), SEOUL))
                .as("서울의 날짜가 바뀌어도 30분이다").isEqualTo(LocalDateTime.of(2030, 3, 2, 0, 15));
        assertThat(row.get("used_at")).isNull();
    }

    @Test
    void 토큰은_요청마다_다르다() throws Exception {
        UUID userId = user();

        service.request(emailOf(userId));
        clock.stopAt(NOW.plusSeconds(60));
        service.request(emailOf(userId));

        List<Sent> mails = mailer.awaitCount(2);
        assertThat(mails.get(0).token()).matches(TOKEN_FORMAT).isNotEqualTo(mails.get(1).token());
    }

    /** 1분 제한은 마지막 토큰을 만든 시각부터 잰다. 59초는 거절하고 60초는 받는다. 거절해도 부르는 쪽에는 똑같이 끝난다. */
    @Test
    void 다시_요청은_59초에는_만들지도_보내지도_않고_60초부터_만들어_보낸다() throws Exception {
        UUID userId = user();
        service.request(emailOf(userId));
        String first = mailer.awaitCount(1).getFirst().token();

        clock.stopAt(NOW.plusSeconds(59));
        assertThatNoException().isThrownBy(() -> service.request(emailOf(userId)));

        assertThat(tokens(userId)).singleElement()
                .satisfies(row -> assertThat((byte[]) row.get("token_hash")).isEqualTo(sha256(first)));

        clock.stopAt(NOW.plusSeconds(60));
        service.request(emailOf(userId));

        List<Sent> mails = mailer.awaitCount(2);
        assertThat(mails).as("59초의 요청은 보내지 않았다").hasSize(2);
        assertThat(tokens(userId)).singleElement().satisfies(row -> {
            assertThat((byte[]) row.get("token_hash")).isEqualTo(sha256(mails.get(1).token()));
            assertThat(instant(row, "created_at")).isEqualTo(NOW.plusSeconds(60));
        });
    }

    @Test
    void 새_토큰을_만들면_쓰지_않은_이전_토큰은_지우고_쓴_토큰은_정리에_맡긴다() throws Exception {
        UUID userId = user();
        service.request(emailOf(userId));
        clock.stopAt(NOW.plusSeconds(60));
        service.request(emailOf(userId));
        List<Sent> mails = mailer.awaitCount(2);
        assertThat(tokens(userId)).singleElement()
                .satisfies(row -> assertThat((byte[]) row.get("token_hash")).isEqualTo(sha256(mails.get(1).token())));

        jdbc.update("update password_reset_token set used_at = ? where user_id = ?",
                Timestamp.from(NOW.plusSeconds(90)), userId);
        clock.stopAt(NOW.plusSeconds(120));
        service.request(emailOf(userId));

        String third = mailer.awaitCount(3).get(2).token();
        assertThat(tokens(userId)).extracting(row -> (byte[]) row.get("token_hash"))
                .containsExactly(sha256(mails.get(1).token()), sha256(third));
    }

    @Test
    void 가입되지_않은_이메일이면_토큰도_메일도_없다() throws Exception {
        UUID userId = user();
        int before = tokenCount();

        service.request("marker-nobody-" + UUID.randomUUID() + "@example.com");

        assertThat(tokenCount()).isEqualTo(before);
        service.request(emailOf(userId));
        assertThat(mailer.awaitCount(1)).as("앞의 요청은 보내지 않았다").singleElement()
                .satisfies(mail -> assertThat(mail.address()).isEqualTo(emailOf(userId)));
    }

    @Test
    void 요청을_부른_트랜잭션이_롤백되면_토큰도_메일도_없다() throws Exception {
        UUID userId = user();

        transactionTemplate.executeWithoutResult(status -> {
            service.request(emailOf(userId));
            status.setRollbackOnly();
        });

        assertThat(tokens(userId)).isEmpty();
        service.request(emailOf(userId));
        assertThat(mailer.awaitCount(1)).as("롤백된 요청은 보내지 않았다").singleElement()
                .satisfies(mail -> assertThat((byte[]) tokens(userId).getFirst().get("token_hash"))
                        .isEqualTo(sha256(mail.token())));
    }

    @Test
    void 메일을_보내는_동안에도_요청은_기다리지_않고_끝난다() throws Exception {
        UUID userId = user();
        mailer.hold();

        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> service.request(emailOf(userId)));
        mailer.awaitStarted();

        assertThat(tokens(userId)).as("커밋했다").hasSize(1);
        mailer.release();
        assertThat(mailer.awaitCount(1)).hasSize(1);
    }

    /** 같은 이메일로 동시에 온 요청은 사용자 행 잠금으로 차례로 돌아 하나만 만든다. */
    @Test
    void 같은_이메일의_동시_요청은_하나만_만들고_보낸다() throws Exception {
        UUID userId = user();
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService callers = Executors.newFixedThreadPool(2);
        try {
            List<Future<?>> calls = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                calls.add(callers.submit(() -> {
                    ready.countDown();
                    go.await();
                    service.request(emailOf(userId));
                    return null;
                }));
            }
            ready.await();
            go.countDown();
            for (Future<?> call : calls) {
                call.get(10, TimeUnit.SECONDS);
            }
        } finally {
            callers.shutdownNow();
        }

        assertThat(tokens(userId)).hasSize(1);
        clock.stopAt(NOW.plusSeconds(60));
        service.request(emailOf(userId));
        List<Sent> mails = mailer.awaitCount(2);
        assertThat(mails).as("동시 요청은 한 통만 보냈다").hasSize(2);
        assertThat((byte[]) tokens(userId).getFirst().get("token_hash")).isEqualTo(sha256(mails.get(1).token()));
    }

    /** 실제 메일은 주소를 오류 문구에 담을 수 있다. 실패는 예외의 종류와 사용자 id만 남기고 요청은 이미 끝났다. */
    @Test
    void 메일을_보내다_실패하면_사용자_id와_예외_종류만_로그에_남긴다() throws Exception {
        UUID userId = user();
        String email = emailOf(userId);
        mailer.failWith(new IllegalStateException("marker-failure " + email));

        try (CapturedLogs logs = CapturedLogs.start()) {
            service.request(email);
            String token = mailer.awaitCount(1).getFirst().token();

            ILoggingEvent failure = awaitEvent(logs, Level.ERROR);
            assertThat(failure.getFormattedMessage())
                    .isEqualTo("비밀번호 재설정 메일을 보내지 못했다: 사용자 " + userId + ", " + IllegalStateException.class.getName());
            assertThat(failure.getThrowableProxy()).isNull();
            assertThat(logs.text()).doesNotContain("marker-failure", token).doesNotContainIgnoringCase(email);
        }
        assertThat(tokens(userId)).as("요청은 커밋했다").hasSize(1);
    }

    @Test
    void 로그에는_이메일과_토큰과_그_해시가_없다() throws Exception {
        UUID userId = user();
        String email = emailOf(userId);
        String unknown = "marker-nobody-" + UUID.randomUUID() + "@example.com";

        try (CapturedLogs logs = CapturedLogs.start()) {
            service.request(email);
            service.request(email.toUpperCase(Locale.ROOT));
            service.request(unknown);
            String token = mailer.awaitCount(1).getFirst().token();

            assertThat(serviceEvents(logs)).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                    "비밀번호 재설정 토큰을 만들었다: 사용자 " + userId,
                    "비밀번호 재설정 다시 요청, 1분이 지나지 않아 만들지 않는다: 사용자 " + userId,
                    "비밀번호 재설정 요청: 가입되지 않은 이메일");
            assertThat(serviceEvents(logs)).allSatisfy(event -> assertThat(event.getLevel()).isEqualTo(Level.INFO));
            byte[] hash = sha256(token);
            assertThat(logs.text()).doesNotContainIgnoringCase(email).doesNotContainIgnoringCase(unknown)
                    .doesNotContain(token, HexFormat.of().formatHex(hash), Base64.getEncoder().encodeToString(hash),
                            Base64.getUrlEncoder().withoutPadding().encodeToString(hash));
        }
    }

    /** 운영(프로파일 없음)으로 띄운 컨텍스트는 링크를 콘솔에 찍는 메일을 갖지 않는다. 세기만 하고 아무것도 보내지 않는다. */
    @Test
    void 운영_프로파일로_띄운_컨텍스트의_메일은_세기만_하고_링크를_찍지_않는다() {
        assertThat(context.getEnvironment().getActiveProfiles()).isEmpty();
        assertThat(context.getBeanNamesForType(ConsolePasswordResetMailer.class)).isEmpty();
        assertThat(context.getBean(PasswordResetMailer.class)).isExactlyInstanceOf(CountingPasswordResetMailer.class);
    }

    // ---------------------------------------------------------------- 도우미

    private UUID user() {
        UUID id = RefreshTokenRows.insertUser(jdbc);
        users.add(id);
        return id;
    }

    private String emailOf(UUID userId) {
        return jdbc.queryForObject("select email from users where id = ?", String.class, userId);
    }

    private List<Map<String, Object>> tokens(UUID userId) {
        return jdbc.queryForList("select * from password_reset_token where user_id = ? order by created_at", userId);
    }

    private int tokenCount() {
        return jdbc.queryForObject("select count(*) from password_reset_token", Integer.class);
    }

    private static Instant instant(Map<String, Object> row, String column) {
        return ((Timestamp) row.get(column)).toInstant();
    }

    private static List<ILoggingEvent> serviceEvents(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getLoggerName().equals(PasswordResetService.class.getName()))
                .toList();
    }

    /** 메일 스레드가 남기는 로그를 기다린다. */
    private static ILoggingEvent awaitEvent(CapturedLogs logs, Level level) throws InterruptedException {
        Instant deadline = Instant.now().plusSeconds(10);
        while (true) {
            List<ILoggingEvent> found = serviceEvents(logs).stream().filter(event -> event.getLevel() == level).toList();
            if (!found.isEmpty()) {
                return found.getFirst();
            }
            assertThat(Instant.now()).as(level + " 로그가 남지 않았다").isBefore(deadline);
            Thread.sleep(20);
        }
    }
}
