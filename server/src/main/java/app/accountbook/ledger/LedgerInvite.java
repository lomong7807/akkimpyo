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

    /**
     * 사람에 딸리지 않은 판정(ADR 009 결정 7의 4~6번). 멈춤이나 취소 아닌 끝남(소유권 이전, 장부 삭제)은
     * {@link InviteStatus#UNUSABLE}, 취소는 {@link InviteStatus#CANCELED}, 만료 시각 그 순간부터 {@link InviteStatus#EXPIRED}다.
     * 모두 아니면 {@link InviteStatus#USABLE}이다(정원은 보지 않는다).
     */
    InviteStatus statusAt(Instant now) {
        if (suspendedAt != null || endReason != null && endReason != InviteEndReason.CANCELED) {
            return InviteStatus.UNUSABLE;
        }
        if (endReason == InviteEndReason.CANCELED) {
            return InviteStatus.CANCELED;
        }
        return now.isBefore(expiresAt) ? InviteStatus.USABLE : InviteStatus.EXPIRED;
    }

    UUID getCreatedBy() {
        return createdBy;
    }

    /** 이 초대로 한 사람이 들어왔다(#617). */
    void joined() {
        joinedCount++;
    }

    /** 소유자의 취소(#616). 쓸 수 있는지의 판단은 {@link LedgerInviteService#cancel}이 한다. */
    void cancel(Instant now) {
        this.endedAt = now;
        this.endReason = InviteEndReason.CANCELED;
    }
}
