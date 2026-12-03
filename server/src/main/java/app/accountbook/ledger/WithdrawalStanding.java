package app.accountbook.ledger;

import java.util.UUID;

/**
 * 구성원 변경이 탈퇴(P-110)와 맞물리는 길. 소유권 넘기기(#685)가 받는 사람의 탈퇴 유예를 보고, 나가기·내보내기(#751)가
 * 영구 삭제와 잠금 순서를 맞춘다. 사용자 표는 user의 것이라 ledger가 선언하고 user가 구현한다(ADR 004 결정 5). 트랜잭션을
 * 열지 않고 부른 쪽의 트랜잭션에 참여하며, 권한을 확인하지 않는다.
 */
public interface WithdrawalStanding {

    /**
     * 그 사용자 행을 {@code FOR SHARE}로 커밋까지 잠그고 탈퇴 유예 중인지 준다. 없는 사용자면 거짓이다. 잠근 뒤의 값이라 이
     * 트랜잭션이 끝날 때까지 탈퇴 신청, 로그인의 탈퇴 취소, 영구 삭제가 이 값을 바꾸지 못한다. 장부 행을 잠그기 전에 부른다
     * (ADR 009 결정 6의 잠금 순서).
     */
    boolean lockPending(UUID userId);

    /**
     * 나가거나 내보내지는 사람의 사용자 행을 {@code FOR KEY SHARE}로 커밋까지 잠근다. 지난 구성원 기록을 넣을 때의 외래 키
     * 확인과 같은 잠금을 장부 행보다 먼저 잡아, 사용자 행 → 장부 행 순서로 잠그는 영구 삭제와 교착하지 않게 한다(ADR 009
     * 결정 6). 영구 삭제와만 서로 기다린다. 없는 사용자면 잠글 행이 없고 아무 일도 하지 않는다.
     */
    void lockForExit(UUID userId);
}
