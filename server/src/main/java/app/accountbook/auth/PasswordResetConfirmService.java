package app.accountbook.auth;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.user.PasswordReset;
import app.accountbook.user.UserService;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 비밀번호 재설정 링크의 확인과 새 비밀번호 저장(#507, F-013, P-107). 토큰은 만든 시각부터 30분 동안 한 번만 쓴다.
 * 모르는, 만료된, 쓴, 새 요청 때문에 무효가 된 토큰은 모두 같은 {@link InvalidStateException}이고 문구도 같다.
 *
 * <p>저장은 새 비밀번호를 트랜잭션 밖에서 해시한 뒤, 한 트랜잭션에서 사용자 행을 {@code FOR NO KEY UPDATE}로 잠그고, 토큰을
 * 조건부 UPDATE 한 번({@code used_at IS NULL AND expires_at > now})으로 쓰고, 해시를 저장하고, 그 사용자의 모든 refresh 계열을
 * 폐기하고, 쓰지 않은 남은 토큰을 지운다. 사용자 행을 토큰보다 먼저 잠그는 것은 재설정 요청({@link PasswordResetService})과
 * 순서를 맞춰 교착을 막기 위해서다. 같은 토큰의 동시 저장은 사용자 행에서 차례로 서고, 뒤의 것은 UPDATE가 0행이라 롤백된다.
 * 발급한 access token은 만료(15분)까지 그대로다(ADR 001).
 *
 * <p>탈퇴 유예 중인 계정도 재설정할 수 있고, 재설정은 탈퇴 신청을 바꾸지 않는다. 로그에는 토큰, 그 해시, 비밀번호를 남기지
 * 않는다.
 */
@Service
public class PasswordResetConfirmService {

    private static final String UNUSABLE = "비밀번호 재설정 링크를 쓸 수 없습니다.";

    private static final Logger log = LoggerFactory.getLogger(PasswordResetConfirmService.class);

    private final UserService userService;
    private final RefreshTokenService refreshTokens;
    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final SecurityAudit audit;

    PasswordResetConfirmService(UserService userService, RefreshTokenService refreshTokens, JdbcClient jdbc,
                                TransactionTemplate transactionTemplate, Clock clock, SecurityAudit audit) {
        this.userService = userService;
        this.refreshTokens = refreshTokens;
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.audit = audit;
    }

    /**
     * 링크를 열었을 때 토큰을 쓸 수 있는지 본다. 토큰을 쓰지 않는다.
     *
     * @throws InvalidRequestException 토큰이 없거나 비었을 때
     * @throws InvalidStateException 쓸 수 없는 토큰일 때
     */
    public void check(String token) {
        if (isEmpty(token)) {
            throw missingToken();
        }
        if (!isUsable(PasswordResetService.hash(token), now())) {
            throw unusable();
        }
    }

    /**
     * 토큰을 쓰고 새 비밀번호를 저장한다. 입력 오류는 토큰을 보기 전에 모아서 낸다. 트랜잭션 안에서 부르지 않는다.
     * 보안 감사 기록(#567)에는 쓸 수 없는 토큰(이메일 없이)과 성공(그 사용자의 이메일로)을 한 줄씩 남긴다.
     *
     * @throws InvalidRequestException 토큰이 없거나, 새 비밀번호가 없거나 규칙에 맞지 않을 때
     * @throws InvalidStateException 쓸 수 없는 토큰일 때. 아무것도 바꾸지 않는다
     * @throws app.accountbook.user.PasswordHashBusyException 해시할 자리가 나지 않을 때. 아무것도 바꾸지 않는다
     */
    public void confirm(String token, String newPassword) {
        List<InvalidRequestException> errors = new ArrayList<>();
        if (isEmpty(token)) {
            errors.add(missingToken());
        }
        try {
            userService.checkNewPassword(newPassword);
        } catch (InvalidRequestException e) {
            errors.add(e);
        }
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        byte[] hash = PasswordResetService.hash(token);
        // 모르는 토큰으로 해시할 자리를 쓰지 않게 먼저 본다. 쓸 수 있는지는 트랜잭션 안의 UPDATE가 다시 정한다.
        if (!isUsable(hash, now())) {
            throw failed();
        }
        PasswordReset reset = userService.hashNewPassword(newPassword);
        UUID userId;
        try {
            userId = transactionTemplate.execute(status -> reset(hash, reset));
        } catch (InvalidStateException e) {
            throw failed();
        }
        log.info("비밀번호 재설정: 사용자 {}", userId);
        audit.recordForUser(SecurityAuditKind.PASSWORD_RESET_CONFIRM, SecurityAuditOutcome.SUCCEEDED, userId);
    }

    private UUID reset(byte[] hash, PasswordReset reset) {
        UUID userId = jdbc.sql("select user_id from password_reset_token where token_hash = :hash")
                .param("hash", hash).query((rs, row) -> rs.getObject("user_id", UUID.class)).optional()
                .orElseThrow(PasswordResetConfirmService::unusable);
        if (!userService.lockForPasswordReset(userId)) {
            throw unusable();
        }
        int used = jdbc.sql("""
                        update password_reset_token set used_at = :now
                         where token_hash = :hash and user_id = :userId and used_at is null and expires_at > :now
                        """)
                .param("now", now()).param("hash", hash).param("userId", userId).update();
        if (used != 1) {
            throw unusable();
        }
        userService.resetPassword(userId, reset);
        refreshTokens.revokeOthers(userId, null);
        jdbc.sql("delete from password_reset_token where user_id = :userId and used_at is null")
                .param("userId", userId).update();
        return userId;
    }

    private boolean isUsable(byte[] hash, OffsetDateTime now) {
        return jdbc.sql("""
                        select exists (select 1 from password_reset_token
                                        where token_hash = :hash and used_at is null and expires_at > :now)
                        """)
                .param("hash", hash).param("now", now).query(Boolean.class).single();
    }

    private OffsetDateTime now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }

    private static boolean isEmpty(String token) {
        return token == null || token.isEmpty();
    }

    private static InvalidRequestException missingToken() {
        return new InvalidRequestException("token", FieldErrorCode.REQUIRED, "재설정 토큰이 있어야 합니다.");
    }

    /** 저장의 실패는 로그와 보안 감사 기록을 한 줄씩 남긴다. 어떤 이유로 쓸 수 없는지는 남기지 않는다. */
    private InvalidStateException failed() {
        log.info("비밀번호 재설정 실패: 쓸 수 없는 링크");
        audit.record(SecurityAuditKind.PASSWORD_RESET_CONFIRM, SecurityAuditOutcome.TOKEN_UNUSABLE, null);
        return unusable();
    }

    private static InvalidStateException unusable() {
        return new InvalidStateException(UNUSABLE);
    }
}
