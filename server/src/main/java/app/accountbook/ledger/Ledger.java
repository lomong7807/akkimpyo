package app.accountbook.ledger;

import app.accountbook.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

@Entity
@Table(name = "ledger")
public class Ledger extends BaseEntity {

    public static final String PERSONAL_LEDGER_NAME = "내 가계부";
    public static final String DEFAULT_TIMEZONE = "Asia/Seoul";
    /** 장부 이름의 상한(계약 2절). 앞뒤 공백을 뗀 1~30자이고 겹쳐도 된다. 글자 규칙은 {@code Names}가 본다. */
    public static final int NAME_MAX_LENGTH = 30;
    /**
     * 한 사용자가 소유자인 장부 수의 상한(계약 2절, #664). 설정값이 아니다. {@code POST /api/v1/ledgers}와 소유권 넘기기의
     * 받는 사람(#753)이 이 값과 견주고, 가입과 속한 장부가 없어진 구성원의 장부(F-831)는 견주지 않지만 수에는 든다.
     */
    static final int PER_OWNER_LIMIT = 20;

    @Column(name = "name", nullable = false)
    private String name;

    /** 장부 시간대(IANA 이름). 서버가 "오늘"을 정할 때만 쓴다. 거래의 날짜·시각은 이 값으로 변환하지 않는다(P-202). */
    @Column(name = "timezone", nullable = false)
    private String timezone;

    /** 삭제(휴지통으로 보내기, #614)한 시각. 살아 있으면 null이고 복구하면 null로 돌아간다. */
    @Column(name = "deleted_at")
    private @Nullable Instant deletedAt;

    protected Ledger() {
    }

    private Ledger(String name, String timezone) {
        super(UUID.randomUUID());
        this.name = name;
        this.timezone = timezone;
    }

    public static Ledger of(String name, String timezone) {
        return new Ledger(name, timezone);
    }

    /** 가입 시 자동으로 생기는 개인 장부. */
    public static Ledger personal() {
        return of(PERSONAL_LEDGER_NAME, DEFAULT_TIMEZONE);
    }

    /** 이름은 {@link LedgerService}가 맞춘 값이다. */
    void rename(String name) {
        this.name = name;
    }

    /** 시각은 {@link LedgerService}가 정한 값이다. */
    void delete(Instant at) {
        this.deletedAt = at;
    }

    void restore() {
        this.deletedAt = null;
    }

    public @Nullable Instant getDeletedAt() {
        return deletedAt;
    }

    public String getName() {
        return name;
    }

    public String getTimezone() {
        return timezone;
    }

    /** 서버가 "오늘"을 정할 때 쓰는 장부 시간대. */
    public ZoneId zoneId() {
        return ZoneId.of(timezone);
    }
}
