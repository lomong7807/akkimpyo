package app.accountbook.user;

import app.accountbook.ledger.LedgerRole;
import java.util.UUID;

/**
 * 탈퇴하려는 사용자가 속한 장부 하나(#502). 구성원 수는 그 사용자를 포함한다.
 *
 * @param role 그 사용자의 역할
 */
public record WithdrawalLedger(UUID id, String name, LedgerRole role, Long memberCount) {

    /** 다른 구성원이 있는 내 장부. 소유권을 넘기거나 장부를 지워야 탈퇴할 수 있다(F-018, P-110). */
    public boolean blocks() {
        return role == LedgerRole.OWNER && memberCount > 1;
    }

    /** 나만 있는 장부. 영구 삭제(#506) 때 함께 지워진다. */
    public boolean solo() {
        return memberCount == 1;
    }
}
