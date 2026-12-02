package app.accountbook.ledger;

import app.accountbook.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 장부 초대 하나(ADR 009 결정 7, #616). 링크 토큰과 8자리 코드가 같이 있고 만료 전까지 여러 명이 쓴다. 토큰과 코드는 평문이라
 * 로그와 오류에 싣지 않는다. 그래서 {@link #toString()}은 {@link Object}의 것을 그대로 둔다(값을 넣지 않는다).
 */
@Entity
@Table(name = "ledger_invite")
public class LedgerInvite extends BaseEntity {

    @Column(name = "ledger_id", nullable = false, updatable = false)
    private UUID ledgerId;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", nullable = false, updatable = false)
    private LedgerRole role;

    @Column(name = "token", nullable = false, updatable = false)
    private String token;

    @Column(name = "code", nullable = false, updatable = false)
    private String code;

    @Column(name = "created_by", nullable = false, updatable = false)
    private UUID createdBy;

    @Column(name = "expires_at", nullable = false, updatable = false)
    private Instant expiresAt;

    @Column(name = "ended_at")
    private @Nullable Instant endedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "end_reason")
    private @Nullable InviteEndReason endReason;

    @Column(name = "suspended_at")
    private @Nullable Instant suspendedAt;

    @Column(name = "joined_count", nullable = false)
    private int joinedCount;

    protected LedgerInvite() {
    }

    LedgerInvite(UUID ledgerId, LedgerRole role, String token, String code, UUID createdBy, Instant createdAt,
                 Instant expiresAt) {
        super(UUID.randomUUID(), createdAt);
        this.ledgerId = ledgerId;
        this.role = role;
        this.token = token;
        this.code = code;
        this.createdBy = createdBy;
        this.expiresAt = expiresAt;
    }

    public UUID getLedgerId() {
        return ledgerId;
    }

    public LedgerRole getRole() {
        return role;
    }

    public String getToken() {
        return token;
    }

    public String getCode() {
        return code;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public int getJoinedCount() {
        return joinedCount;
    }

    /** 끝나지 않았고 멈추지 않았고 {@code now}가 만료 시각보다 앞이다. 만료 시각 그 순간부터 쓸 수 없다. */
    boolean usableAt(Instant now) {
        return endedAt == null && suspendedAt == null && now.isBefore(expiresAt);
    }

    /** 소유자의 취소(#616). 쓸 수 있는지의 판단은 {@link LedgerInviteService#cancel}이 한다. */
    void cancel(Instant now) {
        this.endedAt = now;
        this.endReason = InviteEndReason.CANCELED;
    }
}
