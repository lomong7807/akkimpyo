package app.accountbook.ledger;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 호출자가 구성원인 장부 하나: 이름, 호출자의 역할, 구성원 수, 삭제한 시각(계약 2절 {@code Ledger}). 살아 있는 장부는
 * {@code deletedAt}이 null이다(#614).
 */
public record LedgerSummary(UUID id, String name, LedgerRole role, long memberCount, @Nullable Instant deletedAt) {
}
