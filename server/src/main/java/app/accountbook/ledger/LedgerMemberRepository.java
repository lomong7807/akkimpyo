package app.accountbook.ledger;

import java.time.Instant;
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
     * 장부 경로의 인터셉터가 요청마다 읽는 역할(#11), 지난 구성원인지(#612), 장부가 삭제됐는지(#614). 장부 기본 키에서 시작해
     * 구성원을 (ledger_id, user_id) 고유 인덱스로 LEFT JOIN 하는 문장 하나다(dba 결정, ADR 009 결정 2). 삭제 여부는 장부
     * 행에서 읽어 따로 조회하지 않는다. 지난 구성원 기록은 구성원이 아닐 때만 기본 키로 본다(ADR 009 결정 3). 구성원이면
     * {@code pastMember}가 null이다. 장부가 없으면 비어 있다.
     */
    @Query(value = """
            select m.role as "role",
                   case when m.role is null
                        then exists (select 1 from ledger_past_member p where p.ledger_id = l.id and p.user_id = :userId)
                   end as "pastMember",
                   l.deleted_at is not null as "deleted"
              from ledger l left join ledger_member m on m.ledger_id = l.id and m.user_id = :userId
             where l.id = :ledgerId
            """, nativeQuery = true)
    Optional<StandingRow> findStanding(UUID ledgerId, UUID userId);

    /**
     * 사용자가 구성원인 살아 있는 장부의 이름과 권한을 한 번에 읽는다. 먼저 속한 장부가 앞이고, 같은 시각이면 장부 id 순이다.
     * 삭제된 장부(#614)는 빠진다.
     */
    @Query("""
            select new app.accountbook.ledger.LedgerMembership(l.id, l.name, m.role)
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId and l.deletedAt is null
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
     * 사용자가 구성원인 살아 있는 장부와 그 사용자의 역할, 장부의 구성원 수(계약 2절 {@code Ledger}). 순서는
     * {@link #findMemberships}와 같다. 구성원 수는 장부마다 (ledger_id, user_id) 고유 인덱스로 센다. 장부 수와 무관하게
     * 문장 하나다. 삭제된 장부(#614)는 빠지고 {@link #findDeletedSummaries}가 따로 읽는다.
     */
    @Query("""
            select new app.accountbook.ledger.LedgerSummary(l.id, l.name, m.role,
                   (select count(c) from LedgerMember c where c.ledgerId = l.id), l.deletedAt)
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId and l.deletedAt is null
             order by m.createdAt, l.id
            """)
    List<LedgerSummary> findSummaries(UUID userId);

    /**
     * 사용자가 소유한 삭제된 장부(계약 2절 {@code GET /api/v1/ledgers?deleted=true}, #614). 최근에 삭제한 장부가 앞이고, 같은
     * 시각이면 장부 id 순이다. 구성원 수는 삭제 때 남겨 둔 구성원 행을 센다(복구하면 그대로 돌아오는 사람 수). 장부 수와
     * 무관하게 문장 하나다. 소유자가 아닌 구성원에게는 보이지 않는다.
     */
    @Query("""
            select new app.accountbook.ledger.LedgerSummary(l.id, l.name, m.role,
                   (select count(c) from LedgerMember c where c.ledgerId = l.id), l.deletedAt)
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId and m.role = app.accountbook.ledger.LedgerRole.OWNER and l.deletedAt is not null
             order by l.deletedAt desc, l.id
            """)
    List<LedgerSummary> findDeletedSummaries(UUID userId);

    /** 장부 삭제(#614)가 구성원마다 다른 장부가 남는지 정하려고 읽는다. 사용자 id 순이다. */
    @Query("select m.userId from LedgerMember m where m.ledgerId = :ledgerId order by m.userId")
    List<UUID> findUserIdsOfLedger(UUID ledgerId);

    long countByLedgerId(UUID ledgerId);

    /**
     * 그 사용자가 소유자인 장부 수(#664). 장부 만들기와 소유권 넘겨받기(#753)의 상한({@link Ledger#PER_OWNER_LIMIT})과
     * 견주며, 그 사용자 행을 잠근 뒤에 부른다. {@code ix_ledger_member_user}로 찾는다.
     * <p>장부의 삭제 여부({@code deleted_at})를 보지 않는다. 삭제했지만 영구 삭제 전인 장부도 세야, 복구가 따로 검사하지 않아도
     * 상한을 넘지 않는다(#664 결정). 장부 삭제(S5, #698)가 장부를 넘나드는 조회에 {@code deleted_at IS NULL}을 넣을 때 이
     * 쿼리는 뺀다.
     */
    @Query(value = "select count(*) from ledger_member where user_id = :userId and role = 'OWNER'", nativeQuery = true)
    long countOwnedBy(UUID userId);

    /**
     * 사용자의 구성원 행을 FOR UPDATE로 잠그고 그 id를 준다(#615). 나가기·내보내기가 "그 사람의 마지막 장부인가"(P-307, F-831)를
     * 정하기 전에 부른다. 서로 다른 두 장부에서 같은 사람을 동시에 빼면 장부 행 잠금만으로는 둘 다 "다른 장부가 남았다"고 보기
     * 때문이다. 뒤에 온 쪽은 앞의 커밋을 기다리고, 그사이 지워진 행은 결과에서 빠지므로 목록의 크기가 지금 속한 장부 수다.
     * 장부 행을 먼저 잠근 뒤에 부르고 id 순으로 잠가, 같은 순서로 잡는 두 트랜잭션이 교착하지 않는다.
     */
    @Query(value = "select id from ledger_member where user_id = :userId order by id for update", nativeQuery = true)
    List<UUID> lockMembershipsOf(UUID userId);

    /**
     * 사용자가 구성원인 살아 있는 장부 가운데 {@code ledgerId}가 아닌 것의 수(P-307 {@code LAST_LEDGER}, F-831, #614).
     * 삭제된 장부는 세지 않는다. {@link #lockMembershipsOf}로 그 사람의 구성원 행을 잠근 뒤 따로 부른다. 잠금을 기다린
     * 문장은 그 문장의 스냅숏으로 다른 표(ledger)를 읽어 그사이 커밋된 장부 삭제를 못 보지만, 잠근 뒤의 새 문장은 본다.
     */
    @Query(value = """
            select count(*)
              from ledger_member m join ledger l on l.id = m.ledger_id
             where m.user_id = :userId and m.ledger_id <> :ledgerId and l.deleted_at is null
            """, nativeQuery = true)
    long countOtherLiveLedgers(UUID userId, UUID ledgerId);

    /**
     * 지난 구성원 기록을 쓴다(#615, ADR 009 결정 3). 구성원 행을 지우는 트랜잭션에서 부른다. 이미 있으면(다시 들어왔다가 또
     * 나갔으면) 시각과 사유만 고친다. 고친 행의 수(1)다.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = """
            insert into ledger_past_member (ledger_id, user_id, ended_at, reason)
            values (:ledgerId, :userId, :endedAt, :reason)
            on conflict (ledger_id, user_id) do update set ended_at = excluded.ended_at, reason = excluded.reason
            """, nativeQuery = true)
    int upsertPast(UUID ledgerId, UUID userId, Instant endedAt, String reason);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_member where ledger_id = :ledgerId", nativeQuery = true)
    int deleteAllOfLedger(UUID ledgerId);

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

        Boolean getDeleted();
    }
}
