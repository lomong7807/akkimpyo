package app.accountbook.ledger;

import java.util.UUID;

/** 호출자가 구성원인 장부 하나: 이름, 호출자의 역할, 구성원 수(계약 2절 {@code Ledger}). */
public record LedgerSummary(UUID id, String name, LedgerRole role, long memberCount) {
}
