package app.accountbook.auth;

import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.DeletionReplay;
import app.accountbook.user.WithdrawnUsers;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 탈퇴 신청, 취소, 영구 삭제의 다시 적용(#140). 신청은 접수 시각으로 유예를 적고 refresh 계열을 폐기한다. 영구 삭제는 매일 도는
 * {@link WithdrawalPurge}의 계정 하나 처리를 그대로 불러 장부 삭제(와 앞으로의 공유 장부 처리)를 똑같이 되풀이한다(dba).
 * 매일 작업처럼 커밋 뒤에 보안 감사 기록(#599)을 남긴다. 시각은 다시 적용한 때다.
 */
@Component
class WithdrawalDeletionReplay implements DeletionReplay {

    private final WithdrawnUsers withdrawnUsers;
    private final RefreshTokenService refreshTokens;
    private final WithdrawalPurge withdrawalPurge;
    private final SecurityAudit audit;

    WithdrawalDeletionReplay(WithdrawnUsers withdrawnUsers, RefreshTokenService refreshTokens,
                             WithdrawalPurge withdrawalPurge, SecurityAudit audit) {
        this.withdrawnUsers = withdrawnUsers;
        this.refreshTokens = refreshTokens;
        this.withdrawalPurge = withdrawalPurge;
        this.audit = audit;
    }

    @Override
    public Set<DeletionKind> kinds() {
        return Set.of(DeletionKind.WITHDRAWAL_REQUEST, DeletionKind.WITHDRAWAL_CANCEL, DeletionKind.WITHDRAWAL_PURGE);
    }

    @Override
    public boolean holds(UUID targetId) {
        return withdrawnUsers.exists(targetId);
    }

    @Override
    public Outcome apply(DeletionRecord record, LocalDate today) {
        UUID userId = record.targetId();
        return switch (record.kind()) {
            case WITHDRAWAL_REQUEST -> {
                if (!withdrawnUsers.replayRequest(userId, record.at())) {
                    yield Outcome.ALREADY;
                }
                refreshTokens.revokeOthers(userId, null);
                yield Outcome.APPLIED;
            }
            case WITHDRAWAL_CANCEL -> withdrawnUsers.replayCancel(userId) ? Outcome.APPLIED : Outcome.ALREADY;
            case WITHDRAWAL_PURGE -> withdrawalPurge.purge(userId, today).map(this::auditAfterCommit)
                    .map(email -> Outcome.APPLIED).orElse(Outcome.REFUSED);
            default -> throw new IllegalArgumentException("다시 적용하지 않는 종류: " + record.kind());
        };
    }

    private String auditAfterCommit(String email) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                audit.withdrawalPurged(email);
            }
        });
        return email;
    }
}
