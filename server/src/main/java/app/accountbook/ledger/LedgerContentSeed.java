package app.accountbook.ledger;

import java.util.UUID;

/**
 * 새 장부에 처음 내용을 넣는다(ADR 004 결정 5, ADR 009 결정 5). ledger가 선언하고 category가 구현한다(기본 카테고리와
 * 미분류). {@link LedgerContentPurge}와 방향이 뒤집힌 짝이다. {@link LedgerService}가 장부와 소유자 행을 만든 같은
 * 트랜잭션에서 부른다. 트랜잭션을 열지 않고 부른 쪽의 트랜잭션에 참여하며, 권한을 확인하지 않으므로 방금 만든 장부에만 부른다.
 */
public interface LedgerContentSeed {

    void seed(UUID ledgerId);
}
