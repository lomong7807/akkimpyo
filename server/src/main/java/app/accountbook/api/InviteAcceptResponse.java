package app.accountbook.api;

import app.accountbook.ledger.InviteAcceptance;
import app.accountbook.ledger.LedgerRole;
import java.util.UUID;

/**
 * 초대 참여의 응답(계약 2절 {@code accept}, #617). 새로 들어왔으면 초대의 권한, 이미 구성원이었으면 바꾸지 않은 지금 권한이고
 * {@code alreadyMember}가 참이다.
 */
record InviteAcceptResponse(UUID ledgerId, LedgerRole role, boolean alreadyMember) {

    static InviteAcceptResponse of(InviteAcceptance acceptance) {
        return new InviteAcceptResponse(acceptance.ledgerId(), acceptance.role(), acceptance.alreadyMember());
    }
}
