package app.accountbook.user;

import java.util.List;
import java.util.UUID;

/**
 * 영구 삭제할 탈퇴 계정(#506). {@link WithdrawnUsers#lockDue}가 같은 트랜잭션에서 사용자 행과 장부 행을 잠그고 유예가 지났는지,
 * 다른 구성원이 있는 장부의 소유자가 아닌지 확인했을 때만 만든다. 지울 장부(혼자 쓰던 장부)와 나갈 공유 장부(#109)는 user
 * 밖에서 꺼내거나 바꿀 수 없다. 둘 다 장부 id 순이다.
 */
public final class DueWithdrawal {

    private final UUID userId;
    private final List<UUID> ledgerIds;
    private final List<UUID> sharedLedgerIds;

    DueWithdrawal(UUID userId, List<UUID> ledgerIds, List<UUID> sharedLedgerIds) {
        this.userId = userId;
        this.ledgerIds = List.copyOf(ledgerIds);
        this.sharedLedgerIds = List.copyOf(sharedLedgerIds);
    }

    public UUID userId() {
        return userId;
    }

    /** 혼자 쓰던 장부. 함께 지운다. */
    List<UUID> ledgerIds() {
        return ledgerIds;
    }

    /** 구성원으로 속한 공유 장부. 장부는 남고 그 사용자만 나간다. */
    List<UUID> sharedLedgerIds() {
        return sharedLedgerIds;
    }

    @Override
    public String toString() {
        return "DueWithdrawal[userId=" + userId + "]";
    }
}
