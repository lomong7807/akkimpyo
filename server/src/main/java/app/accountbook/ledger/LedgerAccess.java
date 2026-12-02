package app.accountbook.ledger;

import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** 호출자(actorId)가 장부에 접근할 수 있는지 확인한다. 모든 서비스가 장부 데이터를 다루기 전에 부른다. */
@Component
public class LedgerAccess {

    private final LedgerMemberRepository memberRepository;

    LedgerAccess(LedgerMemberRepository memberRepository) {
        this.memberRepository = memberRepository;
    }

    public boolean isMember(UUID actorId, UUID ledgerId) {
        return memberRepository.existsByLedgerIdAndUserId(ledgerId, actorId);
    }

    /** 호출자의 그 장부에서의 역할. 구성원이 아니거나 장부가 없으면 비어 있다. 장부 경로의 인터셉터가 요청마다 부른다(#11). */
    public Optional<LedgerRole> role(UUID actorId, UUID ledgerId) {
        return memberRepository.findRole(ledgerId, actorId);
    }

    /** 구성원이 아니면(장부가 없어도) {@link NotLedgerMemberException}. */
    public void requireMember(UUID actorId, UUID ledgerId) {
        if (!isMember(actorId, ledgerId)) {
            throw new NotLedgerMemberException();
        }
    }

    /**
     * 구성원이면 장부의 시간대({@link Ledger#zoneId()}). 구성원 확인과 시간대 읽기가 한 문장이다(호출당 SQL 수, #331).
     * 구성원이 아니면(장부가 없어도) {@link #requireMember}와 같은 {@link NotLedgerMemberException}.
     */
    public ZoneId requireMemberZone(UUID actorId, UUID ledgerId) {
        return memberRepository.findTimezoneOfMember(ledgerId, actorId).map(ZoneId::of)
                .orElseThrow(NotLedgerMemberException::new);
    }

    /** OWNER가 아니면(구성원이 아니거나 장부가 없어도) {@link NotLedgerOwnerException}. */
    public void requireOwner(UUID actorId, UUID ledgerId) {
        boolean owner = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .map(member -> member.getRole() == LedgerRole.OWNER)
                .orElse(false);
        if (!owner) {
            throw new NotLedgerOwnerException();
        }
    }
}
