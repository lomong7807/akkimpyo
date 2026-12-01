package app.accountbook.ledger;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface LedgerRepository extends JpaRepository<Ledger, UUID> {

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수(없으면 0)다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger where id = :id", nativeQuery = true)
    int deleteLedger(UUID id);
}
