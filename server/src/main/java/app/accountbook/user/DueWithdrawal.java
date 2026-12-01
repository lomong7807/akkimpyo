package app.accountbook.user;

import java.util.List;
import java.util.UUID;

/**
 * 영구 삭제할 탈퇴 계정(#506). {@link WithdrawnUsers#lockDue}가 같은 트랜잭션에서 사용자 행과 장부 행을 잠그고 유예가 지났는지,
 * 장부를 혼자 쓰는지 확인했을 때만 만든다. 지울 장부는 user 밖에서 꺼내거나 바꿀 수 없다.
 */
public final class DueWithdrawal {

    private final UUID userId;
    private final List<UUID> ledgerIds;

    DueWithdrawal(UUID userId, List<UUID> ledgerIds) {
        this.userId = userId;
        this.ledgerIds = List.copyOf(ledgerIds);
    }

    public UUID userId() {
        return userId;
    }

    List<UUID> ledgerIds() {
        return ledgerIds;
    }

    @Override
    public String toString() {
        return "DueWithdrawal[userId=" + userId + "]";
    }
}
