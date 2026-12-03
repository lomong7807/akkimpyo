package app.accountbook.event;

/**
 * 거래의 이벤트 소속 규칙(ADR 010 결정 2, P-405, P-408)을 SQL 조각으로 한 곳에 둔다. 지금 소속된 이벤트({@link
 * EventRepository#findCurrent})와 이벤트의 숫자·목록({@link EventQuery})이 같은 조각을 쓴다. 별칭은 거래 {@code t}, 이벤트
 * {@code e}, 같은 장부의 다른 이벤트 {@code o}다. 날짜와 시각, 이벤트 기간은 저장된 벽시계 값 그대로 비교한다(장부
 * 시간대로 바꾸지 않는다, P-202). 두 조각 모두 참이나 거짓이고 null이 되지 않는다.
 */
final class MembershipSql {

    /**
     * 거래가 이벤트의 기간 안인가(시작 포함·종료 제외, P-401). 시각이 있으면 시작 ≤ 날짜+시각 < 종료이고, 시각이 없으면 그날
     * 하루 [날짜, 다음 날)가 기간과 겹치면 안이다.
     */
    static final String IN_PERIOD = """
            ((t.occurred_time is not null
              and e.starts_at <= t.occurred_on + t.occurred_time and t.occurred_on + t.occurred_time < e.ends_at)
             or (t.occurred_time is null
              and e.starts_at < cast(t.occurred_on + 1 as timestamp) and e.ends_at > cast(t.occurred_on as timestamp)))\
            """;

    /**
     * 거래가 지금 이 이벤트 소속인가. 직접 넣었으면 그 이벤트, 직접 뺐으면 없음이다. 자동이면 지출만 기간 규칙으로 본다: 시각이
     * 있으면 기간 안이고, 시각이 없으면 그날 하루와 기간이 겹치는 이벤트가 이것 하나뿐일 때다. 한 장부의 이벤트는 기간이 겹치지
     * 않아 거래마다 많아야 한 이벤트다.
     */
    static final String BELONGS = """
            ((t.event_mode = 'INCLUDED' and t.manual_event_id = e.id)
             or (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is not null
                 and e.starts_at <= t.occurred_on + t.occurred_time and t.occurred_on + t.occurred_time < e.ends_at)
             or (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is null
                 and e.starts_at < cast(t.occurred_on + 1 as timestamp) and e.ends_at > cast(t.occurred_on as timestamp)
                 and not exists (select 1 from event o
                                  where o.ledger_id = t.ledger_id and o.id <> e.id
                                    and o.starts_at < cast(t.occurred_on + 1 as timestamp)
                                    and o.ends_at > cast(t.occurred_on as timestamp))))\
            """;

    private MembershipSql() {
    }
}
