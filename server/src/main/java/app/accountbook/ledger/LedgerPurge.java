package app.accountbook.ledger;

import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 장부 한 개를 그 안의 모든 행과 함께 지운다(#506). 변경 이력 → 거래 → 이벤트 → 계좌 → 카테고리 → 초대(#616, 끝난 것까지)
 * → 구성원 → 지난 구성원 기록(#612) → 장부 순이고 FK cascade에 기대지 않는다(라인만 거래와 같이 지워진다). 권한을 확인하지 않는다. 부른 쪽이 같은
 * 트랜잭션에서 장부 행을 잠그고 지워도 되는 장부(탈퇴한 사용자 혼자 쓰는 장부)인지 확인한 뒤에 부른다.
 */
@Component
public class LedgerPurge {

    private final List<LedgerContentPurge> contents;
    private final LedgerInviteRepository inviteRepository;
    private final LedgerMemberRepository memberRepository;
    private final LedgerRepository ledgerRepository;

    /** 스프링이 {@code contents}를 구현의 {@code @Order} 순으로 넣는다. */
    LedgerPurge(List<LedgerContentPurge> contents, LedgerInviteRepository inviteRepository,
                LedgerMemberRepository memberRepository, LedgerRepository ledgerRepository) {
        this.contents = List.copyOf(contents);
        this.inviteRepository = inviteRepository;
        this.memberRepository = memberRepository;
        this.ledgerRepository = ledgerRepository;
    }

    /** 장부가 없으면(이미 지워졌으면) 예외를 던져 부른 쪽의 트랜잭션을 되돌린다. */
    public void purge(UUID ledgerId) {
        contents.forEach(content -> content.purge(ledgerId));
        inviteRepository.deleteAllOfLedger(ledgerId);
        memberRepository.deleteAllOfLedger(ledgerId);
        memberRepository.deletePastOfLedger(ledgerId);
        if (ledgerRepository.deleteLedger(ledgerId) != 1) {
            throw new IllegalStateException("ledger not found: " + ledgerId);
        }
    }
}
