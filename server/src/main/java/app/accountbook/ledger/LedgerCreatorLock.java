package app.accountbook.ledger;

import java.util.UUID;

/**
 * 장부 만들기(#664)가 요청자의 사용자 행을 잠그는 길. 사용자 표는 user의 것이라 ledger가 선언하고 user가 구현한다(ADR 004
 * 결정 5). 트랜잭션을 열지 않고 부른 쪽의 트랜잭션에 참여하며, 권한을 확인하지 않는다.
 */
public interface LedgerCreatorLock {

    /**
     * 그 사용자 행을 {@code FOR NO KEY UPDATE}로 커밋까지 잠근다. 같은 사용자의 장부 만들기와 그 사용자에게 오는 소유권
     * 넘기기({@link WithdrawalStanding}, #753)가 서로 기다려, 소유한 장부 수를 잠근 뒤에 센다. 장부 행을 잠그거나 넣기 전에
     * 부른다(ADR 009 결정 6의 잠금 순서: 사용자 행 → 장부 행). 없는 사용자면 잠글 행이 없고, 이어서 넣는 구성원 행이 외래
     * 키로 실패한다.
     */
    void lock(UUID userId);
}
