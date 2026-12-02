package app.accountbook.auth;

import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.DeletionReplay;
import app.accountbook.user.WithdrawnUsers;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 탈퇴 신청, 취소, 영구 삭제의 다시 적용(#140). 신청은 접수 시각으로 유예를 적고 refresh 계열을 폐기한다. 영구 삭제는 매일 도는
 * {@link WithdrawalPurge}의 계정 하나 처리를 그대로 불러 장부 삭제(와 앞으로의 공유 장부 처리)를 똑같이 되풀이한다(dba).
 */
@Component
class WithdrawalDeletionReplay implements DeletionReplay {

    private final WithdrawnUsers withdrawnUsers;
    private final RefreshTokenService refreshTokens;
    private final WithdrawalPurge withdrawalPurge;

    WithdrawalDeletionReplay(WithdrawnUsers withdrawnUsers, RefreshTokenService refreshTokens,
                             WithdrawalPurge withdrawalPurge) {
        this.withdrawnUsers = withdrawnUsers;
        this.refreshTokens = refreshTokens;
        this.withdrawalPurge = withdrawalPurge;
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
            case WITHDRAWAL_PURGE -> withdrawalPurge.purge(userId, today) ? Outcome.APPLIED : Outcome.REFUSED;
            default -> throw new IllegalArgumentException("다시 적용하지 않는 종류: " + record.kind());
        };
    }
}
