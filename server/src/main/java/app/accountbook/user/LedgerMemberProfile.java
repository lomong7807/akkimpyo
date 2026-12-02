package app.accountbook.user;

import app.accountbook.ledger.LedgerRole;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 장부 구성원 한 사람(계약 3절 {@code Member}, #613). 사용자와 구성원 행을 함께 읽어야 해서 user 모듈에 있다(ledger는
 * 사용자를 모른다).
 *
 * @param id       사용자 id
 * @param email    묻는 사람이 그 장부의 소유자일 때만 있다. 아니면 {@code null}
 * @param joinedAt 그 장부의 구성원이 된 때(구성원 행을 만든 때)
 */
public record LedgerMemberProfile(UUID id, String displayName, LedgerRole role, @Nullable String email,
                                  Instant joinedAt) {

    /** 로그에 이름과 이메일이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "LedgerMemberProfile[id=" + id + ", role=" + role + "]";
    }
}
