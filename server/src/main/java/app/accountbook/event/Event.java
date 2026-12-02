package app.accountbook.event;

import app.accountbook.common.BaseEntity;
import app.accountbook.common.Times;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.UUID;

/**
 * 장부의 이벤트(P-401, P-402, ADR 010 결정 1). 시작과 종료는 시간대 없는 일시(장부 시간대의 벽시계 시각)이고 분 단위다.
 * 기간은 시작 포함·종료 제외다. 같은 장부에서 기간이 겹치지 않는 것은 {@link EventService}가 지킨다.
 * version이 없고 마지막에 쓴 값이 이긴다.
 */
@Entity
@Table(name = "event")
public class Event extends BaseEntity {

    @Column(name = "ledger_id", nullable = false, updatable = false)
    private UUID ledgerId;

    @Column(name = "name", nullable = false)
    private String name;

    @Column(name = "starts_at", nullable = false)
    private LocalDateTime startsAt;

    @Column(name = "ends_at", nullable = false)
    private LocalDateTime endsAt;

    /** 반복 거래 제외(P-402). 지금은 저장만 한다(ADR 010 결정 1). */
    @Column(name = "exclude_recurring", nullable = false)
    private boolean excludeRecurring;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Event() {
    }

    private Event(UUID ledgerId, EventValues values) {
        super(UUID.randomUUID());
        this.ledgerId = ledgerId;
        apply(values);
        this.updatedAt = getCreatedAt();
    }

    static Event of(UUID ledgerId, EventValues values) {
        return new Event(ledgerId, values);
    }

    void update(EventValues values) {
        apply(values);
        this.updatedAt = Times.now();
    }

    private void apply(EventValues values) {
        this.name = values.name();
        this.startsAt = values.startsAt();
        this.endsAt = values.endsAt();
        this.excludeRecurring = values.excludeRecurring();
    }

    public UUID getLedgerId() {
        return ledgerId;
    }

    public String getName() {
        return name;
    }

    public LocalDateTime getStartsAt() {
        return startsAt;
    }

    public LocalDateTime getEndsAt() {
        return endsAt;
    }

    public boolean isExcludeRecurring() {
        return excludeRecurring;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    /** 이름이 로그에 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "Event[" + getId() + "]";
    }

    /** 검증을 지난 값. 이름은 맞춘 것이고 시작은 종료보다 앞이다. */
    record EventValues(String name, LocalDateTime startsAt, LocalDateTime endsAt, boolean excludeRecurring) {
    }
}
