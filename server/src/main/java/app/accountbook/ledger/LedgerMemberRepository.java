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

    /**
     * 장부 경로의 인터셉터가 요청마다 읽는 역할(#11)과 지난 구성원인지(#612). 장부 기본 키에서 시작해 구성원을
     * (ledger_id, user_id) 고유 인덱스로 LEFT JOIN 하는 문장 하나다(dba 결정, ADR 009 결정 2). 지난 구성원 기록은 구성원이
     * 아닐 때만 기본 키로 본다(ADR 009 결정 3). 구성원이면 {@code pastMember}가 null이다. 장부가 없으면 비어 있다.
     */
    @Query(value = """
            select m.role as "role",
                   case when m.role is null
                        then exists (select 1 from ledger_past_member p where p.ledger_id = l.id and p.user_id = :userId)
                   end as "pastMember"
              from ledger l left join ledger_member m on m.ledger_id = l.id and m.user_id = :userId
             where l.id = :ledgerId
            """, nativeQuery = true)
    Optional<StandingRow> findStanding(UUID ledgerId, UUID userId);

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

    /**
     * 사용자가 구성원인 장부와 그 사용자의 역할, 장부의 구성원 수(계약 2절 {@code Ledger}). 순서는 {@link #findMemberships}와 같다.
     * 구성원 수는 장부마다 (ledger_id, user_id) 고유 인덱스로 센다. 장부 수와 무관하게 문장 하나다.
     */
    @Query("""
            select new app.accountbook.ledger.LedgerSummary(l.id, l.name, m.role,
                   (select count(c) from LedgerMember c where c.ledgerId = l.id))
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId
             order by m.createdAt, l.id
            """)
    List<LedgerSummary> findSummaries(UUID userId);

    long countByLedgerId(UUID ledgerId);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_member where ledger_id = :ledgerId", nativeQuery = true)
    int deleteAllOfLedger(UUID ledgerId);

    /** 탈퇴 정리(#109, {@link WithdrawnMembers})만 쓴다. 그 사용자의 구성원 행을 모두 지운다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_member where user_id = :userId", nativeQuery = true)
    int deleteAllOfUser(UUID userId);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 그 장부의 지난 구성원 기록(#612)을 지우고 지운 행의 수를 준다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_past_member where ledger_id = :ledgerId", nativeQuery = true)
    int deletePastOfLedger(UUID ledgerId);

    /** 탈퇴 확정(#506의 흐름, user의 WithdrawnUsers)만 쓴다. 그 사람의 지난 구성원 기록(#612)을 지우고 지운 행의 수를 준다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_past_member where user_id = :userId", nativeQuery = true)
    int deletePastOfUser(UUID userId);

    /** {@link #findStanding}의 한 행. {@code role}은 {@link LedgerRole}의 이름이다. */
    interface StandingRow {

        String getRole();

        Boolean getPastMember();
    }
}
