package app.accountbook.ledger;

import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 탈퇴 영구 삭제(#109, F-020 (2))에서 ledger가 맡는 부분. 그 사용자를 가리키는 거래와 이력의 값을 비운 뒤
 * ({@link WithdrawnMemberTraces}) 남은 구성원 행(공유 장부)을 지운다. 비우기가 먼저다: 대상 장부를 구성원 기록(2단계의 지난
 * 구성원 기록)으로 찾게 되면 기록을 먼저 지웠을 때 찾을 수 없다(ADR 007 결정 5).
 * 권한을 확인하지 않는다. 부른 쪽(user의 WithdrawnUsers)이 같은 트랜잭션에서 사용자 행과 장부 행을 잠그고, 다른 구성원이 있는
 * 장부의 소유자가 아닌지 확인하고, 혼자 쓰던 장부를 지운 뒤에 부른다.
 */
@Component
public class WithdrawnMembers {

    private final WithdrawnMemberTraces traces;
    private final LedgerMemberRepository memberRepository;

    WithdrawnMembers(WithdrawnMemberTraces traces, LedgerMemberRepository memberRepository) {
        this.traces = traces;
        this.memberRepository = memberRepository;
    }

    /** 비운 행의 수를 준다. */
    public WithdrawnMemberTraces.Cleared remove(UUID userId) {
        WithdrawnMemberTraces.Cleared cleared = traces.clear(userId);
        memberRepository.deleteAllOfUser(userId);
        return cleared;
    }
}
