package app.accountbook.event;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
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

    /**
     * 그 장부의 이벤트 행을 {@code FOR UPDATE}로 잠그고 id를 준다(없으면 빈 값). 이벤트 지우기가 직접 넣은 거래를 풀기 전에
     * 잡는다. 그 이벤트에 거래를 넣는 쪽({@link #lockToInclude})이 끝날 때까지 기다리므로, 풀고 난 뒤 새로 넣은 거래가 남아
     * 지우기가 외래 키에 걸리는 일이 없다.
     */
    @Query(value = "select id from event where id = :id and ledger_id = :ledgerId for update", nativeQuery = true)
    Optional<UUID> lockToDelete(UUID ledgerId, UUID id);

    /**
     * 거래를 넣을 그 장부의 이벤트 행을 {@code FOR KEY SHARE}로 잠그고 id를 준다(없으면 빈 값). 거래 행의 외래 키 확인과 같은
     * 잠금이라 다른 넣기와 이벤트 고치기는 막지 않고, 지우기({@link #lockToDelete})와는 서로 기다린다.
     */
    @Query(value = "select id from event where id = :id and ledger_id = :ledgerId for key share", nativeQuery = true)
    Optional<UUID> lockToInclude(UUID ledgerId, UUID id);

    /**
     * 거래들이 지금 소속된 이벤트(ADR 010 결정 2, P-405, P-408). 그 장부의 거래만 본다. 직접 넣었으면 그 이벤트, 직접 뺐으면
     * 없음이다. 자동이면 지출만 기간 규칙으로 본다: 시각이 있으면 시작 ≤ 날짜+시각 < 종료이고, 시각이 없으면 그날 하루
     * [날짜, 다음 날)와 기간이 겹치는 이벤트가 하나뿐일 때 그 이벤트다. 날짜와 시각, 이벤트 기간은 모두 저장된 벽시계 값
     * 그대로 비교한다(장부 시간대로 바꾸지 않는다, P-202). 한 장부의 이벤트는 기간이 겹치지 않아 거래마다 많아야 한 행이다.
     */
    @Query(value = """
            select t.id as transactionId, e.id as eventId, e.name as name
              from transaction t
              join event e on e.ledger_id = t.ledger_id
             where t.ledger_id = :ledgerId and t.id in (:transactionIds)
               and ((t.event_mode = 'INCLUDED' and e.id = t.manual_event_id)
                 or (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is not null
                     and e.starts_at <= t.occurred_on + t.occurred_time
                     and t.occurred_on + t.occurred_time < e.ends_at)
                 or (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is null
                     and e.starts_at < (t.occurred_on + 1)::timestamp and e.ends_at > t.occurred_on::timestamp
                     and not exists (select 1 from event o
                                      where o.ledger_id = t.ledger_id and o.id <> e.id
                                        and o.starts_at < (t.occurred_on + 1)::timestamp
                                        and o.ends_at > t.occurred_on::timestamp)))
            """, nativeQuery = true)
    List<Membership> findCurrent(UUID ledgerId, Collection<UUID> transactionIds);

    /** {@link #findCurrent}의 한 행. */
    interface Membership {
        UUID getTransactionId();

        UUID getEventId();

        String getName();
    }

    /** 그 장부의 이벤트 하나를 지운다. 지운 행의 수(다른 장부의 것이거나 없으면 0)다. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from event where id = :id and ledger_id = :ledgerId", nativeQuery = true)
    int deleteInLedger(UUID ledgerId, UUID id);

    /** 장부 삭제(#506, {@link EventLedgerPurge})만 쓴다. 그 장부의 거래를 먼저 지운 뒤에 부른다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from event where ledger_id = :ledgerId", nativeQuery = true)
    int purgeLedger(UUID ledgerId);
}
