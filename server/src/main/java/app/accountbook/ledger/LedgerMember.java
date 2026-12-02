package app.accountbook.ledger;

import app.accountbook.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "ledger_member")
public class LedgerMember extends BaseEntity {

    /** 장부 하나의 구성원 정원(P-303, ADR 009 결정 6). 소유자를 넣어 센다. 장부 행을 잠근 뒤에 {@code countByLedgerId}와 견준다. */
    static final int LIMIT = 20;

    @Column(name = "ledger_id", nullable = false, updatable = false)
    private UUID ledgerId;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", nullable = false)
    private LedgerRole role;

    protected LedgerMember() {
    }

    private LedgerMember(UUID ledgerId, UUID userId, LedgerRole role) {
        super(UUID.randomUUID());
        this.ledgerId = ledgerId;
        this.userId = userId;
        this.role = role;
    }

    public static LedgerMember of(UUID ledgerId, UUID userId, LedgerRole role) {
        return new LedgerMember(ledgerId, userId, role);
    }

    public UUID getLedgerId() {
        return ledgerId;
    }

    public UUID getUserId() {
        return userId;
    }

    public LedgerRole getRole() {
        return role;
    }

    /** 권한 바꾸기(#613). 소유자 여부의 판단은 {@link LedgerService#changeRole}이 한다. */
    void changeRole(LedgerRole role) {
        this.role = role;
    }
}
