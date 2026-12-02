package app.accountbook.auth;

import app.accountbook.user.EmailHash;
import app.accountbook.user.UserService;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 보안 감사 기록(#567): 로그인 실패, 비밀번호 재설정의 요청과 저장, 탈퇴의 신청과 로그인으로 한 취소와 영구 삭제(#599)를
 * security_audit_event에 한 줄씩 남긴다. 한 줄에는 종류, 결과, 시각, 클라이언트 IP({@link ClientAddress}), 이메일의
 * SHA-256({@link EmailHash}), 센 수(늘 1)만 있다. 이메일 원문, 비밀번호, 토큰, 사용자 id는 남기지 않는다. 14일이 지난 줄은
 * {@link SecurityAuditCleanup}이 지운다.
 *
 * <p>인증 경로의 출처 거부는 로그인 없이 싸게 반복할 수 있어 요청마다 넣지 않는다(#598). 메모리에서 1분 단위로 세고, 거부가 있던
 * 1분마다 한 줄을 넣는다. 그 줄의 시각은 그 1분의 시작, IP는 그 1분의 첫 거부의 것, 센 수는 그 1분의 거부 수이고 이메일은 없다.
 * 1분은 다른 줄의 시각과 같이 UTC 시각을 분에서 자른 것이다(서울과 분이 같다). 매분 10초에 끝난 1분들을 넣고, 서버가 내려갈 때
 * 끝나지 않은 1분까지 넣는다. 내려가지 못하고 멈추면(강제 종료, 장애) 넣지 못한 1분들의 수는 잃는다. 메모리에는 끝나지 않은
 * 1분과 아직 넣지 못한 1분만 있어 거부가 아무리 많아도 1분에 한 항목이다.
 *
 * <p>요청의 트랜잭션과 따로 새 트랜잭션에서 넣는다. 그래서 요청이 롤백돼도 기록은 남고, 기록이 실패해도 요청과 응답은 그대로다.
 * 실패는 예외를 내지 않고 경고 한 줄만 남긴다. 경고에는 종류, 결과, 예외의 종류만 있다. 예외 객체와 그 문구는 넣은 값을
 * 담을 수 있어 남기지 않는다. 출처 거부의 1분 묶음은 넣다 실패하면 그 수를 버린다.
 */
@Component
public class SecurityAudit {

    /**
     * 끝난 1분들의 출처 거부를 넣는 때. 매분 10초다. 1분이 끝난 직후에 시계를 읽은 요청이 늦게 세는 몫까지 같은 줄에 담으려고
     * 10초를 기다린다. 설정 {@code accountbook.security-audit.origin-rejection-flush.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String ORIGIN_REJECTION_FLUSH_CRON = "10 * * * * *";

    private static final Logger log = LoggerFactory.getLogger(SecurityAudit.class);

    /** 1분의 시작 → 그 1분의 출처 거부. 넣으면 뺀다. */
    private final ConcurrentMap<Instant, OriginRejections> originRejections = new ConcurrentHashMap<>();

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

    /**
     * 인증 경로의 요청을 출처 검사가 거부했다(ADR 001 결정 5). 이메일은 보지 않는다. 지금의 1분에 하나를 더할 뿐 DB에 닿지 않는다.
     * 같은 1분의 수는 여러 요청 스레드가 함께 더해도 빠지지 않는다.
     */
    public void originRejected() {
        Instant minute = clock.instant().truncatedTo(ChronoUnit.MINUTES);
        originRejections.merge(minute, new OriginRejections(clientAddress.current(), 1), OriginRejections::add);
    }

    /** 끝난 1분들의 출처 거부를 1분마다 한 줄씩 넣는다. 스케줄러가 매분 부른다. */
    @Scheduled(cron = "${accountbook.security-audit.origin-rejection-flush.cron:" + ORIGIN_REJECTION_FLUSH_CRON + "}")
    void flushOriginRejections() {
        flushOriginRejectionsBefore(clock.instant().truncatedTo(ChronoUnit.MINUTES));
    }

    /** 서버가 내려갈 때 끝나지 않은 1분까지 모든 출처 거부를 넣는다. DB 연결은 이 빈보다 늦게 닫힌다. */
    @PreDestroy
    void flushAllOriginRejections() {
        flushOriginRejectionsBefore(Instant.MAX);
    }

    /** 탈퇴 계정을 영구 삭제했다(#599). 지우기 전에 읽은 이메일을 받아 해시만 남긴다. 요청 밖의 일이라 IP는 비운다. */
    void withdrawalPurged(String rawEmail) {
        SecurityAuditKind kind = SecurityAuditKind.WITHDRAWAL_PURGE;
        SecurityAuditOutcome outcome = SecurityAuditOutcome.SUCCEEDED;
        try {
            insert(kind, outcome, clock.instant(), null, EmailHash.of(rawEmail).orElse(null), 1);
        } catch (RuntimeException e) {
            warn(kind, outcome, e);
        }
    }

    /** 한 줄을 남긴다. 이메일은 입력한 그대로 받아 해시만 남긴다. 이메일 모양이 아니거나 null이면 이메일 칸은 비운다. */
    void record(SecurityAuditKind kind, SecurityAuditOutcome outcome, String rawEmail) {
        try {
            insert(kind, outcome, clock.instant(), clientAddress.current(), EmailHash.of(rawEmail).orElse(null), 1);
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

    /**
     * {@code end} 앞에서 시작한 1분들을 오래된 순으로 꺼내 한 줄씩 넣는다. 꺼낸 1분에 늦게 센 거부가 있으면(그 1분에 시계를 읽고
     * 10초 넘게 멈춘 요청) 그 몫은 같은 1분의 다음 줄이 된다.
     */
    private void flushOriginRejectionsBefore(Instant end) {
        List<Instant> ended = originRejections.keySet().stream()
                .filter(minute -> minute.isBefore(end)).sorted().toList();
        for (Instant minute : ended) {
            OriginRejections rejections = originRejections.remove(minute);
            if (rejections == null) {
                continue;
            }
            try {
                insert(SecurityAuditKind.ORIGIN_CHECK, SecurityAuditOutcome.REJECTED, minute, rejections.firstIp(),
                        null, rejections.count());
            } catch (RuntimeException e) {
                warn(SecurityAuditKind.ORIGIN_CHECK, SecurityAuditOutcome.REJECTED, e);
            }
        }
    }

    private void insert(SecurityAuditKind kind, SecurityAuditOutcome outcome, Instant occurredAt, String ip,
                        String emailHash, long occurrences) {
        newTransaction.executeWithoutResult(status -> jdbc.sql("""
                        insert into security_audit_event (id, kind, outcome, occurred_at, ip, email_hash, occurrences)
                        values (:id, :kind, :outcome, :occurredAt, cast(:ip as inet), :emailHash, :occurrences)
                        """)
                .param("id", UUID.randomUUID()).param("kind", kind.name()).param("outcome", outcome.name())
                .param("occurredAt", occurredAt.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC))
                .param("ip", ip).param("emailHash", emailHash).param("occurrences", occurrences).update());
    }

    private static void warn(SecurityAuditKind kind, SecurityAuditOutcome outcome, RuntimeException e) {
        log.warn("보안 감사 기록 실패: {} {} ({})", kind, outcome, e.getClass().getSimpleName());
    }

    /** 1분 동안의 출처 거부: 그 1분의 첫 거부의 IP(요청 밖이거나 읽을 수 없으면 null)와 거부 수. */
    private record OriginRejections(String firstIp, long count) {

        /** 먼저 센 IP를 두고 수만 더한다. */
        OriginRejections add(OriginRejections later) {
            return new OriginRejections(firstIp, count + later.count);
        }
    }
}
