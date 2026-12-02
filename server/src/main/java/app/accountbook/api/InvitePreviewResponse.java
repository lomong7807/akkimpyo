package app.accountbook.api;

import app.accountbook.ledger.InvitePreview;
import app.accountbook.ledger.InviteStatus;
import app.accountbook.ledger.LedgerRole;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 초대 보기의 응답(계약 2절 {@code InvitePreview}, #617). {@code ledgerName}·{@code inviterDisplayName}·{@code role}은
 * {@code USABLE}일 때만, {@code ledgerId}는 {@code ALREADY_MEMBER}일 때만 있고 나머지는 null이다. 초대한 사람은 표시 이름만이다.
 */
@Schema(name = "InvitePreview")
record InvitePreviewResponse(InviteStatus status, @Nullable UUID ledgerId, @Nullable String ledgerName,
                             @Nullable String inviterDisplayName,
                             @Schema(allowableValues = {"MEMBER", "VIEWER"}) @Nullable LedgerRole role) {

    static InvitePreviewResponse of(InvitePreview preview) {
        return new InvitePreviewResponse(preview.status(), preview.ledgerId(), preview.ledgerName(),
                preview.inviterDisplayName(), preview.role());
    }
}
