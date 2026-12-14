package app.accountbook.ledger;

import java.util.Optional;

/**
 * 호출자가 그 장부에 대해 어떤 사람인지(#612, ADR 009 결정 3). 지금 구성원이면 역할이 있고, 아니면 그 장부의 지난 구성원
 * 기록이 있는지를 안다. 지금 구성원이면 지난 기록이 있어도 {@code pastMember}는 거짓이다. {@code deleted}는 장부가 삭제됐는지다
 * (#614). 장부가 없으면 {@link #NONE}이다.
 */
public record LedgerStanding(Optional<LedgerRole> role, boolean pastMember, boolean deleted) {

    /** 구성원도 지난 구성원도 아니거나 장부가 없다. */
    public static final LedgerStanding NONE = new LedgerStanding(Optional.empty(), false, false);
}
