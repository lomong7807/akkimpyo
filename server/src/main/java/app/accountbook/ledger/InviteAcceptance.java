package app.accountbook.ledger;

import java.util.UUID;

/**
 * 초대 참여의 결과(계약 2절 {@code accept}, #617). 새로 들어왔으면 초대의 권한, 이미 구성원이었으면 바꾸지 않은 지금 권한이다.
 */
public record InviteAcceptance(UUID ledgerId, LedgerRole role, boolean alreadyMember) {
}
