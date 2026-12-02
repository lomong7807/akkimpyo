package app.accountbook.account;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface AccountRepository extends JpaRepository<Account, UUID> {

    /** 만든 순서. 만든 시각이 같으면 id 순이다(#13). */
    List<Account> findByLedgerIdOrderByCreatedAtAscIdAsc(UUID ledgerId);

    /** 같은 장부에 같은 이름의 다른 계좌가 있는가. */
    boolean existsByLedgerIdAndNameAndIdNot(UUID ledgerId, String name, UUID selfId);

    /** 장부 삭제(#506, {@link AccountLedgerPurge})만 쓴다. 그 장부의 거래를 먼저 지운 뒤에 부른다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from account where ledger_id = :ledgerId", nativeQuery = true)
    int purgeLedger(UUID ledgerId);
}
