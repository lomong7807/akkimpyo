package app.accountbook.ledger;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 초대 보기의 결과(계약 2절 {@code InvitePreview}, #617). 장부 이름, 초대한 사람의 표시 이름, 권한은 {@link InviteStatus#USABLE}일
 * 때만, 장부 id는 {@link InviteStatus#ALREADY_MEMBER}일 때만 있다. 초대한 사람의 id는 담지 않는다.
 */
public record InvitePreview(InviteStatus status, @Nullable UUID ledgerId, @Nullable String ledgerName,
                            @Nullable String inviterDisplayName, @Nullable LedgerRole role) {

    static InvitePreview usable(String ledgerName, String inviterDisplayName, LedgerRole role) {
        return new InvitePreview(InviteStatus.USABLE, null, ledgerName, inviterDisplayName, role);
    }

    static InvitePreview alreadyMember(UUID ledgerId) {
        return new InvitePreview(InviteStatus.ALREADY_MEMBER, ledgerId, null, null, null);
    }

    static InvitePreview only(InviteStatus status) {
        return new InvitePreview(status, null, null, null, null);
    }
}
