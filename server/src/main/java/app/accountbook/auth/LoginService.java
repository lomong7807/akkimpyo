package app.accountbook.auth;

import app.accountbook.user.LoginCheck;
import app.accountbook.user.LoginLock;
import app.accountbook.user.PasswordCheck;
import app.accountbook.user.SignupConsent;
import app.accountbook.user.User;
import app.accountbook.user.UserService;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 로그인(F-009), 가입 직후의 로그인, 갱신, 로그아웃(F-016). 확인과 가입은 user가 하고 여기서는 그 결과로 토큰을 준다(ADR 004 결정 6).
 * 로그인과 가입은 새 refresh token 계열을 만들고, 요청의 refresh 쿠키가 가리키던 계열은 폐기한다(ADR 001 결정 3).
 * 모두 비밀번호 해시가 DB 연결을 잡지 않도록 트랜잭션 안에서 부르지 않는다.
 */
@Service
public class LoginService {

    private static final Logger log = LoggerFactory.getLogger(LoginService.class);

    private final UserService userService;
    private final AccessTokenIssuer issuer;
    private final RefreshTokenService refreshTokens;
    private final TransactionTemplate transactionTemplate;
    private final SecurityAudit audit;

    LoginService(UserService userService, AccessTokenIssuer issuer, RefreshTokenService refreshTokens,
                 TransactionTemplate transactionTemplate, SecurityAudit audit) {
        this.userService = userService;
        this.issuer = issuer;
        this.refreshTokens = refreshTokens;
        this.transactionTemplate = transactionTemplate;
        this.audit = audit;
    }

    /**
     * 이메일과 비밀번호가 맞으면 그 사용자의 토큰. 아니면 {@link InvalidCredentialsException}이고 이유를 나누지 않으며
     * 아무것도 폐기하지 않는다(P-105). 틀린 비밀번호는 탈퇴 유예 여부를 보기 전에 떨어지므로 유예 중이어도 응답이 같다.
     * 계열은 사용자 행을 잠그고 확인한 저장값이 그대로일 때만 만든다. 확인한 뒤 비밀번호가 바뀌었으면 옛 비밀번호로 새 계열이
     * 생기지 않게 실패한다(ADR 001 결정 7). 탈퇴 유예 중이면 같은 트랜잭션에서 취소하고 결과에 알린다(F-019, #505).
     * 실패와 취소는 사용자를 아는 user가 로그로 남긴다. 보안 감사 기록(#567)에는 실패를 그 이유로, 취소를 한 줄씩 남긴다.
     *
     * @param refreshCookie 요청의 refresh 쿠키 값. 없으면 null
     */
    public LoginResult login(String email, String password, String refreshCookie) {
        LoginCheck checked = userService.checkLogin(email, password);
        PasswordCheck check = checked.passed();
        if (check == null) {
            audit.record(SecurityAuditKind.LOGIN_FAILURE, outcomeOf(checked.failure()), email);
            throw new InvalidCredentialsException();
        }
        LoginResult result;
        try {
            result = transactionTemplate.execute(status -> {
                LoginLock lock = userService.lockForLogin(check);
                if (lock == LoginLock.PASSWORD_CHANGED) {
                    throw new InvalidCredentialsException();
                }
                return new LoginResult(tokens(newFamily(check.userId(), refreshCookie)),
                        lock == LoginLock.WITHDRAWAL_CANCELLED);
            });
        } catch (InvalidCredentialsException e) {
            audit.record(SecurityAuditKind.LOGIN_FAILURE, SecurityAuditOutcome.PASSWORD_CHANGED, email);
            throw e;
        }
        log.info("로그인 성공: 사용자 {}", check.userId());
        if (result.withdrawalCancelled()) {
            audit.record(SecurityAuditKind.WITHDRAWAL_CANCEL, SecurityAuditOutcome.SUCCEEDED, email);
        }
        return result;
    }

    /**
     * 가입(F-002, F-003)하고 그 사용자의 토큰을 준다. 가입과 그 규칙(입력, 약관 동의, 허용 목록, 중복)은 user가 한다. 가입과 계열은
     * 한 트랜잭션이 아니다. 계열 쪽이 실패해도 가입은 남고 사용자는 로그인하면 된다(ADR 004). 응답 전에는 이 사용자의
     * 토큰이 밖에 없어 비밀번호 바꾸기와 겹치지 않으므로 사용자 행을 잠그지 않는다(dba).
     */
    public LoginTokens signup(String email, String password, String displayName, SignupConsent consent,
                              String refreshCookie) {
        User user = userService.createUser(email, password, displayName, consent);
        return tokens(transactionTemplate.execute(status -> newFamily(user.getId(), refreshCookie)));
    }

    /**
     * 갱신: refresh 쿠키의 값을 회전하고 새 access token을 준다. 쓸 수 없는 값이면 {@link RefreshRejectedException}이다.
     * 재사용 감지의 폐기가 되돌려지지 않게 회전은 바깥 트랜잭션 없이 커밋한다.
     */
    public LoginTokens refresh(String refreshCookie) {
        return refreshTokens.rotate(refreshCookie).map(this::tokens).orElseThrow(RefreshRejectedException::new);
    }

    /**
     * 로그아웃(#28): refresh 쿠키 값마다 그 계열을 폐기한다. 지금 토큰이든 이미 회전된 토큰이든 같고, 모르는 값이거나 이미
     * 폐기된 계열이면 그 값은 건너뛴다(ADR 001 결정 3). 받지 않은 계열(다른 기기)은 건드리지 않는다. 같은 이름의 쿠키가
     * 여럿이어도 모두 폐기한다(#320). 값마다 따로 폐기하고, 한 값이 실패해도 나머지를 폐기한 뒤 처음 실패를 던진다.
     *
     * @param refreshCookies 요청의 refresh 쿠키 값 모두. 없으면 빈 목록
     */
    public void logout(List<String> refreshCookies) {
        RuntimeException failure = null;
        for (String refreshCookie : refreshCookies.stream().distinct().toList()) {
            try {
                refreshTokens.revokeFamily(refreshCookie);
            } catch (RuntimeException e) {
                if (failure == null) {
                    failure = e;
                } else {
                    failure.addSuppressed(e);
                }
            }
        }
        if (failure != null) {
            throw failure;
        }
    }

    private static SecurityAuditOutcome outcomeOf(LoginCheck.Failure failure) {
        return switch (failure) {
            case NO_ACCOUNT -> SecurityAuditOutcome.NO_ACCOUNT;
            case WRONG_PASSWORD -> SecurityAuditOutcome.WRONG_PASSWORD;
            case PASSWORD_NOT_COMPARABLE -> SecurityAuditOutcome.PASSWORD_NOT_COMPARABLE;
        };
    }

    private IssuedRefreshToken newFamily(UUID userId, String refreshCookie) {
        refreshTokens.revokeFamily(refreshCookie);
        return refreshTokens.issue(userId);
    }

    private LoginTokens tokens(IssuedRefreshToken refreshToken) {
        return new LoginTokens(issuer.issue(refreshToken.userId()), refreshToken);
    }
}
