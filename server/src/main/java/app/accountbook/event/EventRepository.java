package app.accountbook.event;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface EventRepository extends JpaRepository<Event, UUID> {

    /** 시작이 늦은 순(계약 3절). 같은 장부에서 시작이 같은 이벤트는 겹침이라 없지만, 있으면 id 순이다. */
    List<Event> findByLedgerIdOrderByStartsAtDescIdAsc(UUID ledgerId);

    /**
     * 같은 장부에 기간이 겹치는 다른 이벤트가 있는가(P-401, 시작 포함·종료 제외). 두 기간 [s1, e1), [s2, e2)는
     * {@code s1 < e2 and s2 < e1}일 때 겹친다. 한 이벤트의 종료와 다른 이벤트의 시작이 같으면 겹치지 않는다.
     * 장부 행을 잠근 뒤에 부른다({@link EventService}).
     *
     * @param selfId 고치는 이벤트. 만들 때는 새 이벤트의 id다
     */
    @Query(value = """
            select exists (select 1 from event
                            where ledger_id = :ledgerId and starts_at < :endsAt and ends_at > :startsAt
                              and id <> :selfId)
            """, nativeQuery = true)
    boolean existsOverlap(UUID ledgerId, UUID selfId, LocalDateTime startsAt, LocalDateTime endsAt);

    /** 그 장부의 이벤트 하나를 지운다. 지운 행의 수(다른 장부의 것이거나 없으면 0)다. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from event where id = :id and ledger_id = :ledgerId", nativeQuery = true)
    int deleteInLedger(UUID ledgerId, UUID id);

    /** 장부 삭제(#506, {@link EventLedgerPurge})만 쓴다. 그 장부의 거래를 먼저 지운 뒤에 부른다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from event where ledger_id = :ledgerId", nativeQuery = true)
    int purgeLedger(UUID ledgerId);
}
