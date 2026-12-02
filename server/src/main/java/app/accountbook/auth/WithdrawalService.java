package app.accountbook.auth;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.user.PasswordCheck;
import app.accountbook.user.UserService;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 회원 탈퇴 신청(#502, F-018, P-110). 비밀번호 확인은 user가 트랜잭션 밖에서 하고(ADR 001 결정 7), 탈퇴 기록과 모든 계열의
 * 폐기는 여기서 여는 한 트랜잭션에서 한다(ADR 004 결정 6). 그래서 신청이 끝나면 어느 기기도 갱신하지 못하고, 이미 받은
 * access token도 다음 요청부터 통하지 않는다({@link AccessTokenVerifier}가 유예 중인 사용자를 거절한다).
 */
@Service
public class WithdrawalService {

    private final UserService userService;
    private final RefreshTokenService refreshTokens;
    private final TransactionTemplate transactionTemplate;
    private final SecurityAudit audit;

    WithdrawalService(UserService userService, RefreshTokenService refreshTokens,
                      TransactionTemplate transactionTemplate, SecurityAudit audit) {
        this.userService = userService;
        this.refreshTokens = refreshTokens;
        this.transactionTemplate = transactionTemplate;
        this.audit = audit;
    }

    /**
     * 비밀번호가 맞으면 호출자를 30일 유예에 넣고 모든 계열을 폐기한 뒤 마지막 취소 가능일을 준다. 오류는
     * {@link UserService#checkWithdrawal}과 {@link UserService#recordWithdrawal}의 것이고, 오류면 아무것도 바꾸지 않는다.
     * 트랜잭션 안에서 부르지 않는다. 보안 감사 기록(#567)에는 성공, 틀린 비밀번호, 막는 상태를 한 줄씩 남긴다. 빠진
     * 비밀번호(REQUIRED)는 남기지 않는다.
     */
    public LocalDate withdraw(UUID actorId, String password) {
        LocalDate lastDay;
        try {
            PasswordCheck check = userService.checkWithdrawal(actorId, password);
            lastDay = transactionTemplate.execute(status -> {
                LocalDate recorded = userService.recordWithdrawal(check);
                refreshTokens.revokeOthers(actorId, null);
                return recorded;
            });
        } catch (InvalidRequestException e) {
            if (e.code() == FieldErrorCode.INCORRECT) {
                audit.recordForUser(SecurityAuditKind.WITHDRAWAL_REQUEST, SecurityAuditOutcome.WRONG_PASSWORD, actorId);
            }
            throw e;
        } catch (InvalidStateException e) {
            audit.recordForUser(SecurityAuditKind.WITHDRAWAL_REQUEST, SecurityAuditOutcome.REJECTED, actorId);
            throw e;
        }
        audit.recordForUser(SecurityAuditKind.WITHDRAWAL_REQUEST, SecurityAuditOutcome.SUCCEEDED, actorId);
        return lastDay;
    }
}
