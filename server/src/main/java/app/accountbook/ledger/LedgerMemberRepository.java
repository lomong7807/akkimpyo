package app.accountbook.ledger;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface LedgerMemberRepository extends JpaRepository<LedgerMember, UUID> {

    boolean existsByLedgerIdAndUserId(UUID ledgerId, UUID userId);

    Optional<LedgerMember> findByLedgerIdAndUserId(UUID ledgerId, UUID userId);

    List<LedgerMember> findByUserId(UUID userId);

    /** 사용자가 구성원인 장부의 이름과 권한을 한 번에 읽는다. 먼저 속한 장부가 앞이고, 같은 시각이면 장부 id 순이다. */
    @Query("""
            select new app.accountbook.ledger.LedgerMembership(l.id, l.name, m.role)
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId
             order by m.createdAt, l.id
            """)
    List<LedgerMembership> findMemberships(UUID userId);

    /** 사용자가 구성원인 장부의 시간대. 구성원이 아니거나 장부가 없으면 비었다. 구성원 행을 찾고 장부를 id로 읽는다. */
    @Query("""
            select l.timezone
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.ledgerId = :ledgerId and m.userId = :userId
            """)
    Optional<String> findTimezoneOfMember(UUID ledgerId, UUID userId);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_member where ledger_id = :ledgerId", nativeQuery = true)
    int deleteAllOfLedger(UUID ledgerId);
}
