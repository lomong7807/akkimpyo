package app.accountbook.event;

import java.util.List;
import java.util.stream.Collectors;
import org.hibernate.boot.model.FunctionContributions;
import org.hibernate.boot.model.FunctionContributor;
import org.hibernate.type.StandardBasicTypes;

/**
 * 거래가 지금 이벤트에 소속되는 규칙(ADR 010 결정 2, P-405)을 SQL로 둔 한 곳. 거래 응답과 이벤트 상세의 소속
 * ({@link EventRepository#findCurrent}), 이벤트의 숫자와 거래 목록({@link EventQuery}, #620), 통계의 이벤트 지출
 * 제외(#621, ADR 010 결정 4)가 이 글을 같이 쓴다.
 *
 * <p>통계는 거래를 HQL로 묻는다. 그래서 같은 규칙으로 '소속된 이벤트가 없다'를 HQL 함수 {@value #FUNCTION}로 등록하고
 * (Hibernate가 {@code META-INF/services/org.hibernate.boot.model.FunctionContributor}로 이 클래스를 찾는다), 통계는
 * {@link #NOT_BOUND}만 문장에 넣는다. 이벤트 소속을 판정하는 SQL은 event 모듈 밖에 없다(ADR 010 결정 3).
 */
public final class EventMembership implements FunctionContributor {

    /**
     * HQL 조건: 별칭 {@code t}의 {@code Transaction}이 지금 어느 이벤트에도 소속되지 않는다. 그 거래의 장부의 이벤트만 본다.
     * 문장의 거래 별칭이 {@code t}여야 한다.
     */
    public static final String NOT_BOUND = "event_unbound(t.ledgerId, t.eventMode, t.manualEventId, t.type,"
            + " t.occurredOn, t.occurredTime)";

    /** {@link #RULE}의 첫째 갈래: 직접 넣었으면 그 이벤트. */
    private static final String INCLUDED = "(t.event_mode = 'INCLUDED' and e.id = t.manual_event_id)";

    /** {@link #RULE}의 둘째 갈래: 자동이고 시각이 있는 지출. */
    private static final String AUTO_TIMED = """
            (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is not null
                and e.starts_at <= t.occurred_on + t.occurred_time
                and t.occurred_on + t.occurred_time < e.ends_at)""";

    /** {@link #RULE}의 셋째 갈래: 자동이고 시각이 없는 지출. */
    private static final String AUTO_DAY = """
            (t.event_mode = 'AUTO' and t.type = 'EXPENSE' and t.occurred_time is null
                and e.starts_at < (t.occurred_on + 1)::timestamp and e.ends_at > t.occurred_on::timestamp
                and not exists (select 1 from event o
                                 where o.ledger_id = t.ledger_id and o.id <> e.id
                                   and o.starts_at < (t.occurred_on + 1)::timestamp
                                   and o.ends_at > t.occurred_on::timestamp))""";

    /**
     * 네이티브 SQL 조건: 별칭 {@code t}(transaction)의 거래가 별칭 {@code e}(event)의 이벤트에 지금 소속된다. 같은 장부라는
     * 조건({@code e.ledger_id = t.ledger_id})은 부르는 쪽이 건다. 직접 넣었으면 그 이벤트, 직접 뺐으면 없음이다. 자동이면
     * 지출만 기간 규칙으로 본다: 시각이 있으면 시작 ≤ 날짜+시각 < 종료이고, 시각이 없으면 그날 하루 [날짜, 다음 날)와 기간이
     * 겹치는 이벤트가 하나뿐일 때 그 이벤트다. 날짜와 시각, 이벤트 기간은 모두 저장된 벽시계 값 그대로 비교한다(장부 시간대로
     * 바꾸지 않는다, P-202). 환불과 돌려받음은 지출 종류라 지출과 같이 본다. 수입과 이체는 자동으로 소속되지 않는다.
     */
    static final String RULE = "(" + INCLUDED + "\n  or " + AUTO_TIMED + "\n  or " + AUTO_DAY + ")";

    private static final List<String> ARMS = List.of(INCLUDED, AUTO_TIMED, AUTO_DAY);

    static final String FUNCTION = "event_unbound";

    /** {@value #FUNCTION}의 인자 차례({@link #NOT_BOUND}와 같다)와 그 자리에 오는 {@link #RULE}의 거래 열. */
    private static final List<String> ARGUMENTS = List.of("t.ledger_id", "t.event_mode", "t.manual_event_id",
            "t.type", "t.occurred_on", "t.occurred_time");

    /** 거래의 장부·소속 방식·직접 넣은 이벤트·종류·날짜·시각을 받아, 그 장부에 그 거래가 소속된 이벤트가 없으면 참이다. */
    @Override
    public void contributeFunctions(FunctionContributions contributions) {
        contributions.getFunctionRegistry().patternDescriptorBuilder(FUNCTION, pattern())
                .setExactArgumentCount(ARGUMENTS.size())
                .setInvariantType(contributions.getTypeConfiguration().getBasicTypeRegistry()
                        .resolve(StandardBasicTypes.BOOLEAN))
                .register();
    }

    /**
     * {@link #RULE}의 갈래마다 거래 열을 인자 자리 {@code ?1}~{@code ?6}으로 바꾸고, 갈래마다의 {@code not exists}를 and로 이은
     * 한 줄 SQL. 이벤트는 그 장부의 것만 본다. 갈래를 or로 묶은 {@code not exists} 하나는 Anti Join 하나가 되는데, 그 비용이
     * 거래마다 장부의 이벤트를 모두 맞춰 보는 값으로 커서(연 단위 통계에서 약 122만) 그해만 읽는 계획과 라인을 카테고리 인덱스로
     * 모두 읽는 계획의 차가 플래너가 같다고 보는 1% 안에 들고, 정렬이 맞는 카테고리 쪽이 뽑혔다(#737). 갈래마다 따로 Anti Join이
     * 되면 약 42만이다. {@code not (exists … or exists …)}는 Anti Join이 되지 않고 event 전체를 읽는 SubPlan이 될 수 있다.
     */
    static String pattern() {
        return ARMS.stream()
                .map(arm -> "not exists (select 1 from event e where e.ledger_id = ?1 and " + arguments(arm) + ")")
                .collect(Collectors.joining(" and ", "(", ")"))
                .replaceAll("\\s+", " ");
    }

    private static String arguments(String arm) {
        for (int i = 0; i < ARGUMENTS.size(); i++) {
            arm = arm.replace(ARGUMENTS.get(i), "?" + (i + 1));
        }
        return arm;
    }
}
