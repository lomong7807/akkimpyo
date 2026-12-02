package app.accountbook.auth;

import app.accountbook.user.EmailHash;
import app.accountbook.user.UserService;
import java.time.Clock;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 보안 감사 기록(#567): 로그인 실패, 비밀번호 재설정의 요청과 저장, 탈퇴의 신청과 로그인으로 한 취소, 인증 경로의 출처 거부를
 * security_audit_event에 한 줄씩 남긴다. 한 줄에는 종류, 결과, 시각, 클라이언트 IP({@link ClientAddress}), 이메일의
 * SHA-256({@link EmailHash})만 있다. 이메일 원문, 비밀번호, 토큰, 사용자 id는 남기지 않는다. 14일이 지난 줄은
 * {@link SecurityAuditCleanup}이 지운다.
 *
 * <p>요청의 트랜잭션과 따로 새 트랜잭션에서 넣는다. 그래서 요청이 롤백돼도 기록은 남고, 기록이 실패해도 요청과 응답은 그대로다.
 * 실패는 예외를 내지 않고 경고 한 줄만 남긴다. 경고에는 종류, 결과, 예외의 종류만 있다. 예외 객체와 그 문구는 넣은 값을
 * 담을 수 있어 남기지 않는다.
 */
@Component
public class SecurityAudit {

    private static final Logger log = LoggerFactory.getLogger(SecurityAudit.class);

    private final JdbcClient jdbc;
    private final TransactionTemplate newTransaction;
    private final Clock clock;
    private final ClientAddress clientAddress;
    private final UserService userService;

    SecurityAudit(JdbcClient jdbc, PlatformTransactionManager transactionManager, Clock clock,
                  ClientAddress clientAddress, UserService userService) {
        this.jdbc = jdbc;
        this.newTransaction = new TransactionTemplate(transactionManager);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.clock = clock;
        this.clientAddress = clientAddress;
        this.userService = userService;
    }

    /** 인증 경로의 요청을 출처 검사가 거부했다(ADR 001 결정 5). 이메일은 보지 않는다. */
    public void originRejected() {
        record(SecurityAuditKind.ORIGIN_CHECK, SecurityAuditOutcome.REJECTED, null);
    }

    /** 한 줄을 남긴다. 이메일은 입력한 그대로 받아 해시만 남긴다. 이메일 모양이 아니거나 null이면 이메일 칸은 비운다. */
    void record(SecurityAuditKind kind, SecurityAuditOutcome outcome, String rawEmail) {
        try {
            insert(kind, outcome, EmailHash.of(rawEmail).orElse(null));
        } catch (RuntimeException e) {
            warn(kind, outcome, e);
        }
    }

    /** 그 사용자의 이메일로 한 줄을 남긴다. 사용자를 찾지 못해도 이메일 칸을 비우고 남긴다. */
    void recordForUser(SecurityAuditKind kind, SecurityAuditOutcome outcome, UUID userId) {
        String email;
        try {
            email = userService.profile(userId).email();
        } catch (RuntimeException e) {
            email = null;
        }
        record(kind, outcome, email);
    }

    private void insert(SecurityAuditKind kind, SecurityAuditOutcome outcome, String emailHash) {
        String ip = clientAddress.current();
        newTransaction.executeWithoutResult(status -> jdbc.sql("""
                        insert into security_audit_event (id, kind, outcome, occurred_at, ip, email_hash)
                        values (:id, :kind, :outcome, :occurredAt, cast(:ip as inet), :emailHash)
                        """)
                .param("id", UUID.randomUUID()).param("kind", kind.name()).param("outcome", outcome.name())
                .param("occurredAt", clock.instant().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC))
                .param("ip", ip).param("emailHash", emailHash).update());
    }

    private static void warn(SecurityAuditKind kind, SecurityAuditOutcome outcome, RuntimeException e) {
        log.warn("보안 감사 기록 실패: {} {} ({})", kind, outcome, e.getClass().getSimpleName());
    }
}
