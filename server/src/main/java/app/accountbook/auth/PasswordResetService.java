package app.accountbook.auth;

import app.accountbook.user.PasswordResetRecipient;
import app.accountbook.user.UserService;
import jakarta.annotation.PreDestroy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 비밀번호 재설정 요청(#503, F-012, P-107). 가입된 이메일이면 256비트 난수 토큰을 만들어 SHA-256만 저장하고, 원문은 링크에 담아
 * 메일로만 보낸다. 부르는 쪽에는 가입 여부, 1분 안의 다시 요청과 무관하게 똑같이 끝난다(가입 여부를 숨긴다).
 *
 * <p>이메일로 찾은 사용자 행을 {@code FOR NO KEY UPDATE}로 잠근 한 트랜잭션에서 마지막 토큰을 보고, 쓰지 않은 이전 토큰을
 * 지운 뒤 새 토큰을 넣는다. 그래서 같은 이메일의 동시 요청은 차례로 돌고 1분 안에는 하나만 만든다. 메일은 커밋한 뒤 이 서비스의
 * 메일 스레드 하나에서 차례로 보내므로 응답을 붙잡지 않고, 롤백되면 보내지 않는다. 대기열이 차거나 보내다 실패하면 로그만
 * 남긴다(요청은 이미 끝났다).
 *
 * <p>로그에는 이메일, 토큰, 그 해시를 남기지 않는다. 메일 실패는 예외 객체 대신 그 종류만 남긴다. 실제 메일의 오류 문구는 받는
 * 주소를 담을 수 있기 때문이다. 링크 확인과 새 비밀번호 저장은
 * {@link PasswordResetConfirmService}(#507)다.
 */
@Service
public class PasswordResetService {

    /** 토큰은 만든 시각부터 30분 동안 쓸 수 있다(P-107). */
    static final Duration LIFETIME = Duration.ofMinutes(30);
    /** 같은 사용자의 다시 요청은 마지막 토큰을 만든 시각부터 1분이 지나야 만든다. */
    static final Duration RESEND_INTERVAL = Duration.ofMinutes(1);
    /** 웹의 새 비밀번호 화면(A-06). 토큰은 서버 로그와 Referer에 남지 않게 # 뒤에 둔다. */
    static final String LINK_PATH = "/password-reset/new";
    /** 보내기를 기다리는 메일의 상한. 넘치면 그 메일은 버리고 로그를 남긴다. */
    static final int MAIL_QUEUE_CAPACITY = 100;

    private static final int TOKEN_BYTES = 32;

    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);

    private final UserService userService;
    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final PasswordResetMailer mailer;
    private final SecurityAudit audit;
    private final String linkPrefix;
    private final SecureRandom random = new SecureRandom();
    private final ThreadPoolExecutor mailThread;

    PasswordResetService(UserService userService, JdbcClient jdbc, TransactionTemplate transactionTemplate, Clock clock,
                         PasswordResetMailer mailer, SecurityAudit audit, @Value("${WEB_ORIGIN}") String webOrigin) {
        this.userService = userService;
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.mailer = mailer;
        this.audit = audit;
        this.linkPrefix = webOrigin + LINK_PATH + "#token=";
        this.mailThread = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<>(MAIL_QUEUE_CAPACITY),
                Thread.ofPlatform().name("password-reset-mail-", 0).daemon().factory());
    }

    /**
     * 가입된 이메일이면 토큰을 만들고 커밋한 뒤 그 주소로 링크를 보낸다. 가입되지 않았거나 마지막 토큰을 만든 지 1분이 지나지
     * 않았으면 아무것도 하지 않는다. 어느 쪽이든 똑같이 끝난다. 보안 감사 기록(#567)에만 어느 쪽인지 커밋한 뒤 한 줄 남긴다.
     *
     * @throws app.accountbook.common.InvalidRequestException 이메일이 비었거나(P-101로 맞춘 뒤) 형식이 틀렸을 때
     */
    public void request(String rawEmail) {
        SecurityAuditOutcome outcome = transactionTemplate.execute(status -> userService
                .lockPasswordResetRecipient(rawEmail).map(this::issue).orElseGet(() -> {
                    log.info("비밀번호 재설정 요청: 가입되지 않은 이메일");
                    return SecurityAuditOutcome.NO_ACCOUNT;
                }));
        audit.record(SecurityAuditKind.PASSWORD_RESET_REQUEST, outcome, rawEmail);
    }

    /** 잠근 사용자의 토큰을 만들고 커밋한 뒤 보낼 메일을 건다. 만들었으면 ISSUED, 1분이 지나지 않았으면 TOO_SOON이다. */
    private SecurityAuditOutcome issue(PasswordResetRecipient recipient) {
        UUID userId = recipient.userId();
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        Optional<Instant> last = jdbc.sql("""
                        select created_at from password_reset_token where user_id = :userId
                         order by created_at desc limit 1
                        """)
                .param("userId", userId)
                .query((rs, row) -> rs.getObject("created_at", OffsetDateTime.class).toInstant())
                .optional();
        if (last.isPresent() && now.isBefore(last.get().plus(RESEND_INTERVAL))) {
            log.info("비밀번호 재설정 다시 요청, 1분이 지나지 않아 만들지 않는다: 사용자 {}", userId);
            return SecurityAuditOutcome.TOO_SOON;
        }
        jdbc.sql("delete from password_reset_token where user_id = :userId and used_at is null")
                .param("userId", userId).update();
        String token = newToken();
        jdbc.sql("""
                insert into password_reset_token (id, user_id, token_hash, created_at, expires_at)
                values (:id, :userId, :hash, :now, :expiresAt)
                """)
                .param("id", UUID.randomUUID()).param("userId", userId).param("hash", hash(token))
                .param("now", at(now)).param("expiresAt", at(now.plus(LIFETIME))).update();
        log.info("비밀번호 재설정 토큰을 만들었다: 사용자 {}", userId);

        String address = recipient.email();
        String link = linkPrefix + token;
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                sendAfterCommit(userId, address, link);
            }
        });
        return SecurityAuditOutcome.ISSUED;
    }

    private void sendAfterCommit(UUID userId, String address, String link) {
        try {
            mailThread.execute(() -> send(userId, address, link));
        } catch (RejectedExecutionException e) {
            log.warn("비밀번호 재설정 메일을 보내지 못했다(대기열이 찼거나 멈췄다): 사용자 {}", userId);
        }
    }

    private void send(UUID userId, String address, String link) {
        try {
            mailer.send(address, link);
        } catch (RuntimeException e) {
            log.error("비밀번호 재설정 메일을 보내지 못했다: 사용자 {}, {}", userId, e.getClass().getName());
        }
    }

    /** 메일 스레드를 멈춘다. 이미 대기열에 있는 메일은 보낸다. */
    @PreDestroy
    void shutdown() {
        mailThread.shutdown();
    }

    private String newToken() {
        byte[] bytes = new byte[TOKEN_BYTES];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** 토큰 원문의 SHA-256. 표에는 이것만 저장한다. 링크 확인과 저장({@link PasswordResetConfirmService})도 이것으로 찾는다. */
    static byte[] hash(String token) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256을 쓸 수 없습니다.", e);
        }
    }

    private static OffsetDateTime at(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
