package app.accountbook.auth;

import app.accountbook.common.NotFoundException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 초대 보기·참여의 추측 방어(P-304, F-820, ADR 009 결정 7, #617). 찾지 못한 요청({@link NotFoundException})만 실패로 센다.
 * 계정별로 1시간에 {@value #ACCOUNT_LIMIT}회, 출처 IP별로 1시간에 {@value #IP_LIMIT}회 틀리면 그때부터 1시간 막는다. IPv4는
 * 주소 하나, IPv6는 /64 단위다. 보기와 참여가 같은 횟수를 센다. 코드별 횟수는 없다(owner 결정, 2026-12-02).
 *
 * <p>1시간 창은 그 창의 첫 실패부터이고, 창이 끝난 뒤의 실패는 새 창을 연다. 시각은 주입한 {@link Clock}의 {@link Instant}로
 * 재고 시간대와 무관하다. 횟수는 PostgreSQL의 {@code invite_guess_account}·{@code invite_guess_ip}에 둔다. 행을 잠그고 고치므로
 * 동시에 틀려도 빠지지 않는다.
 *
 * <p>감사 기록({@link SecurityAudit}): 실패마다 {@link SecurityAuditKind#INVITE_FAILURE} 한 줄, 막기 시작할 때마다
 * {@link SecurityAuditKind#INVITE_BLOCK} 한 줄이다. 막힌 동안의 요청은 남기지 않는다. 이메일은 로그인한 요청만 그 계정의 해시이고
 * 사용자 id, 토큰, 코드, 입력한 값은 담지 않는다. 로그에도 토큰과 코드를 싣지 않는다.
 */
@Component
public class InviteGuessGuard {

    static final int ACCOUNT_LIMIT = 10;
    static final int IP_LIMIT = 30;
    static final Duration WINDOW = Duration.ofHours(1);
    static final Duration BLOCK = Duration.ofHours(1);
    /** IPv6를 세는 단위(앞 64비트). */
    static final int IPV6_PREFIX_BYTES = 8;

    private static final String OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
    /** 점 넷인 10진 IPv4(0~255, 앞 0 없음). 이 모양이 아니면 InetAddress가 이름으로 찾으므로 먼저 거른다. */
    private static final Pattern IPV4 = Pattern.compile(OCTET + "(\\." + OCTET + "){3}");
    private static final Logger log = LoggerFactory.getLogger(InviteGuessGuard.class);

    private final JdbcClient jdbc;
    private final TransactionTemplate newTransaction;
    private final Clock clock;
    private final ClientAddress clientAddress;
    private final SecurityAudit audit;

    InviteGuessGuard(JdbcClient jdbc, PlatformTransactionManager transactionManager, Clock clock,
                     ClientAddress clientAddress, SecurityAudit audit) {
        this.jdbc = jdbc;
        this.newTransaction = new TransactionTemplate(transactionManager);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.clock = clock;
        this.clientAddress = clientAddress;
        this.audit = audit;
    }

    /**
     * 막혔는지 먼저 보고, 막혔으면 {@code find}를 부르지 않고 {@link InviteGuessBlockedException}(429)이다. 아니면 {@code find}를
     * 부르고, 그것이 {@link NotFoundException}이면 계정(로그인했으면)과 IP의 실패를 하나씩 더한 뒤 같은 예외를 다시 던진다. 그 밖의
     * 결과와 예외(찾았지만 쓸 수 없는 초대 등)는 세지 않는다. 트랜잭션 밖에서 부른다(횟수는 {@code find}가 롤백해도 남는다).
     *
     * @param userId  로그인한 요청의 사용자. 로그인 없는 토큰 보기는 null이고 IP로만 센다
     * @param byToken 링크 토큰으로 찾는가(아니면 8자리 코드). 감사 기록의 결과만 가른다
     */
    public <T> T attempt(@Nullable UUID userId, boolean byToken, Supplier<T> find) {
        String ip = ipKey(clientAddress.current());
        Instant blockedUntil = blockedUntil(userId, ip, now());
        if (blockedUntil != null) {
            throw new InviteGuessBlockedException(retryAfterSeconds(now(), blockedUntil));
        }
        try {
            return find.get();
        } catch (NotFoundException e) {
            recordFailure(userId, ip, byToken);
            throw e;
        }
    }

    /** 계정이나 IP가 {@code now}에 막혀 있으면 늦은 쪽의 막힘 끝 시각. 그 시각 그 순간부터 다시 받는다. */
    private @Nullable Instant blockedUntil(@Nullable UUID userId, @Nullable String ip, Instant now) {
        @Nullable OffsetDateTime until = jdbc.sql("""
                        select max(blocked_until) from (
                            select blocked_until from invite_guess_account where user_id = cast(:userId as uuid)
                            union all
                            select blocked_until from invite_guess_ip where ip = cast(:ip as cidr)
                        ) b where blocked_until > :now
                        """)
                .param("userId", userId).param("ip", ip).param("now", at(now))
                .query((rs, row) -> rs.getObject(1, OffsetDateTime.class)).list().getFirst();
        return instant(until);
    }

    private void recordFailure(@Nullable UUID userId, @Nullable String ip, boolean byToken) {
        Instant now = now();
        List<SecurityAuditOutcome> blocks = new ArrayList<>();
        try {
            newTransaction.executeWithoutResult(status -> {
                if (userId != null && fail(Scope.ACCOUNT, userId, now)) {
                    blocks.add(SecurityAuditOutcome.ACCOUNT_LIMIT);
                }
                if (ip != null && fail(Scope.IP, ip, now)) {
                    blocks.add(SecurityAuditOutcome.IP_LIMIT);
                }
            });
        } catch (RuntimeException e) {
            // 세지 못해도 404는 그대로 준다. 값(토큰, 코드, IP)은 로그에 싣지 않는다.
            log.warn("초대 추측 실패를 세지 못함 ({})", e.getClass().getSimpleName());
        }
        record(userId, SecurityAuditKind.INVITE_FAILURE,
                byToken ? SecurityAuditOutcome.TOKEN_NOT_FOUND : SecurityAuditOutcome.CODE_NOT_FOUND);
        for (SecurityAuditOutcome block : blocks) {
            log.info("초대 추측 막음: {}", block);
            record(userId, SecurityAuditKind.INVITE_BLOCK, block);
        }
    }

    /**
     * 한 행의 실패를 하나 더하고, 이번 실패로 막기 시작했으면 참이다. 행이 없으면 만들고 FOR UPDATE로 잠근 뒤 고친다. 창의 첫 실패부터
     * {@link #WINDOW}가 지났으면(같은 시각 포함) 새 창을 연다. 한도에 닿았고 지금 막혀 있지 않으면 {@link #BLOCK} 동안 막는다.
     */
    private boolean fail(Scope scope, Object key, Instant now) {
        jdbc.sql(scope.insert).param("key", key).param("now", at(now)).update();
        Counter counter = jdbc.sql(scope.select).param("key", key)
                .query((rs, row) -> new Counter(rs.getObject("window_started_at", OffsetDateTime.class).toInstant(),
                        rs.getInt("failures"), instant(rs.getObject("blocked_until", OffsetDateTime.class))))
                .single();
        boolean newWindow = !now.isBefore(counter.windowStartedAt().plus(WINDOW));
        Instant windowStartedAt = newWindow ? now : counter.windowStartedAt();
        int failures = (newWindow ? 0 : counter.failures()) + 1;
        boolean blocking = counter.blockedUntil() != null && now.isBefore(counter.blockedUntil());
        boolean block = failures >= scope.limit && !blocking;
        Instant blockedUntil = block ? now.plus(BLOCK) : counter.blockedUntil();
        jdbc.sql(scope.update).param("key", key).param("windowStartedAt", at(windowStartedAt))
                .param("failures", failures).param("blockedUntil", blockedUntil == null ? null : at(blockedUntil))
                .update();
        return block;
    }

    private void record(@Nullable UUID userId, SecurityAuditKind kind, SecurityAuditOutcome outcome) {
        if (userId == null) {
            audit.record(kind, outcome, null);
        } else {
            audit.recordForUser(kind, outcome, userId);
        }
    }

    /** DB(TIMESTAMPTZ)의 정밀도로 자른 지금. */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    /** 막힘이 끝날 때까지의 초. 올림이고 적어도 1이다. */
    static long retryAfterSeconds(Instant now, Instant blockedUntil) {
        long millis = Duration.between(now, blockedUntil).toMillis();
        return Math.max(1, (millis + 999) / 1000);
    }

    /**
     * IP를 세는 단위: IPv4는 {@code a.b.c.d/32}, IPv6는 앞 64비트만 남긴 {@code /64}. IPv4를 담은 IPv6({@code ::ffff:a.b.c.d})는
     * IPv4다. IP 글자가 아니면(요청 밖 등) null이고 IP로 세지 않는다. 이름을 찾지 않도록 IP 글자만 받는다.
     */
    static @Nullable String ipKey(@Nullable String address) {
        if (address == null) {
            return null;
        }
        int scope = address.indexOf('%');
        String literal = scope < 0 ? address : address.substring(0, scope);
        if (literal.isEmpty() || !literal.chars().allMatch(c -> Character.digit(c, 16) >= 0 || c == '.' || c == ':')) {
            return null;
        }
        if (literal.indexOf(':') < 0 && !IPV4.matcher(literal).matches()) {
            return null;
        }
        InetAddress inet;
        try {
            inet = InetAddress.getByName(literal);
        } catch (UnknownHostException e) {
            return null;
        }
        if (inet instanceof Inet4Address) {
            return inet.getHostAddress() + "/32";
        }
        byte[] prefix = Arrays.copyOf(inet.getAddress(), 16);
        Arrays.fill(prefix, IPV6_PREFIX_BYTES, prefix.length, (byte) 0);
        try {
            return InetAddress.getByAddress(prefix).getHostAddress() + "/64";
        } catch (UnknownHostException e) {
            return null;
        }
    }

    private static OffsetDateTime at(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    private static @Nullable Instant instant(@Nullable OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }

    private record Counter(Instant windowStartedAt, int failures, @Nullable Instant blockedUntil) {
    }

    /** 세는 단위마다의 문장. 값은 모두 바인드한다. */
    private enum Scope {
        ACCOUNT(ACCOUNT_LIMIT, """
                insert into invite_guess_account (user_id, window_started_at, failures, created_at)
                values (:key, :now, 0, :now) on conflict (user_id) do nothing
                """, """
                select window_started_at, failures, blocked_until from invite_guess_account
                 where user_id = :key for update
                """, """
                update invite_guess_account
                   set window_started_at = :windowStartedAt, failures = :failures, blocked_until = :blockedUntil
                 where user_id = :key
                """),
        IP(IP_LIMIT, """
                insert into invite_guess_ip (ip, window_started_at, failures, created_at)
                values (cast(:key as cidr), :now, 0, :now) on conflict (ip) do nothing
                """, """
                select window_started_at, failures, blocked_until from invite_guess_ip
                 where ip = cast(:key as cidr) for update
                """, """
                update invite_guess_ip
                   set window_started_at = :windowStartedAt, failures = :failures, blocked_until = :blockedUntil
                 where ip = cast(:key as cidr)
                """);

        private final int limit;
        private final String insert;
        private final String select;
        private final String update;

        Scope(int limit, String insert, String select, String update) {
            this.limit = limit;
            this.insert = insert;
            this.select = select;
            this.update = update;
        }
    }
}
