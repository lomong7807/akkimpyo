package app.accountbook.ledger;

import java.util.UUID;

/**
 * 소유권 넘기기(#685)가 받는 사람의 탈퇴 유예(P-110)를 보는 길. 사용자 표는 user의 것이라 ledger가 선언하고 user가
 * 구현한다(ADR 004 결정 5). 트랜잭션을 열지 않고 부른 쪽의 트랜잭션에 참여하며, 권한을 확인하지 않는다.
 */
public interface WithdrawalStanding {

    /**
     * 그 사용자 행을 {@code FOR NO KEY UPDATE}로 커밋까지 잠그고 탈퇴 유예 중인지 준다. 없는 사용자면 거짓이다. 잠근 뒤의
     * 값이라 이 트랜잭션이 끝날 때까지 탈퇴 신청, 로그인의 탈퇴 취소, 영구 삭제가 이 값을 바꾸지 못한다. 같은 사람에게 넘기는 다른
     * 넘기기와 그 사람의 장부 만들기({@link LedgerCreatorLock})도 기다리므로, 이어서 세는 받는 사람의 소유 장부 수도 커밋까지
     * 바뀌지 않는다(#753). 장부 행을 잠그기 전에 부른다(ADR 009 결정 6의 잠금 순서).
     */
    boolean lockPending(UUID userId);
}
