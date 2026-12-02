package app.accountbook.ledger;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface LedgerRepository extends JpaRepository<Ledger, UUID> {

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수(없으면 0)다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger where id = :id", nativeQuery = true)
    int deleteLedger(UUID id);

    /**
     * 장부 행을 커밋까지 잠그고 읽는다(이벤트 쓰기, ADR 010 결정 1). 같은 장부에 이 잠금을 거는 다른 트랜잭션은 기다린다.
     * {@code FOR NO KEY UPDATE}라서 거래·계좌 저장의 FK 확인({@code FOR KEY SHARE})은 막지 않고, 장부 행을 지우거나
     * {@code FOR UPDATE}로 잠그는 쪽과는 서로 기다린다. 장부가 없으면 비어 있다.
     */
    @Query(value = "select * from ledger where id = :id for no key update", nativeQuery = true)
    Optional<Ledger> lockById(UUID id);
}
