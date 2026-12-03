package app.accountbook.event;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.event.EventDetail.CategoryAmount;
import app.accountbook.ledger.LedgerAccess;
import app.accountbook.transaction.TransactionKey;
import app.accountbook.transaction.TransactionListQuery;
import app.accountbook.transaction.TransactionView;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.query.NativeQuery;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이벤트의 숫자와 거래 목록(2단계 E3, #620, 계약 3절, F-404, F-407, F-408, P-408). 소속은 저장하지 않고 읽을 때
 * {@link EventMembership#RULE}로 정한다(ADR 010 결정 2). 모든 문장은 장부와 날짜 조건이 먼저다: 이벤트의 첫날~마지막 날
 * (후보는 앞뒤 7일을 더한 날)로 {@code ix_transaction_ledger_occurred_on}을 읽고, 기간 밖에 직접 넣은 거래만
 * {@code ix_transaction_manual_event}로 더 읽는다(ADR 010 결정 4). 새 인덱스는 없다.
 *
 * <p>숫자(P-408)는 지출 거래만 세고 취소·삭제한 거래는 빼며 승인 대기는 넣는다. 지출의 라인은 음수, 환불은 양수라 총액은
 * 라인 합의 부호를 바꾼 것이다(환불이 빠진다). 카테고리는 최상위로 묶는다.
 *
 * <p>목록의 항목은 거래 목록과 같은 읽기 모델이다({@link TransactionListQuery#views}). 여기서는 고를 거래 id와 다음 쪽의
 * 키만 정한다. 다음 쪽은 앞 쪽 마지막 거래의 키 뒤부터다(keyset, #15와 같은 방식).
 */
@Component
@Transactional(readOnly = true)
public class EventQuery {

    /**
     * 거래가 이벤트의 기간 안인가(시작 포함·종료 제외, P-401). 시각이 있으면 시작 ≤ 날짜+시각 < 종료이고, 시각이 없으면 그날
     * 하루 [날짜, 다음 날)가 기간과 겹치면 안이다.
     */
    private static final String IN_PERIOD = """
            ((t.occurred_time is not null
              and e.starts_at <= t.occurred_on + t.occurred_time and t.occurred_on + t.occurred_time < e.ends_at)
             or (t.occurred_time is null
              and e.starts_at < cast(t.occurred_on + 1 as timestamp) and e.ends_at > cast(t.occurred_on as timestamp)))\
            """;

    /** 후보(F-407)는 이벤트의 첫날 7일 전부터 마지막 날 7일 뒤까지의 지출이다. */
    static final int CANDIDATE_DAYS = 7;

    /** 지출이고, 지우거나 취소하지 않았다(P-408 총액에 드는 거래). */
    private static final String COUNTED = " and t.type = 'EXPENSE' and t.deleted_at is null and t.status <> 'CANCELED'";

    /**
     * 이벤트마다의 총액. 소속 거래를 두 갈래로 모은다: 자동 소속은 이벤트마다 기간의 날짜(첫날~마지막 날)로, 직접 넣은 거래는
     * 그 이벤트 id로 읽는다. 마지막 날은 {@code date(종료 − 1분)}이다(종료는 분 단위, 시작 포함·종료 제외). 두 갈래는
     * 소속 방식이 달라 겹치지 않는다. 한 조건을 또는으로 이으면 이벤트마다 인덱스로 읽지 못하고 장부의 거래를 모두 읽는다
     * ({@code EventPlanTest}). 소속 거래가 없는 이벤트는 행이 없다.
     */
    private static final String TOTALS = "select m.event_id, cast(-sum(l.amount) as bigint)"
            + " from (select e.id as event_id, t.id as transaction_id"
            + " from event e"
            + " join transaction t on t.ledger_id = e.ledger_id"
            + " and t.occurred_on >= cast(e.starts_at as date)"
            + " and t.occurred_on <= cast(e.ends_at - interval '1 minute' as date)"
            + " where e.ledger_id = :ledgerId and t.ledger_id = :ledgerId and t.event_mode = 'AUTO'" + COUNTED
            + " and " + EventMembership.RULE
            + " union all"
            + " select e.id, t.id"
            + " from event e"
            + " join transaction t on t.manual_event_id = e.id"
            + " where e.ledger_id = :ledgerId and t.ledger_id = :ledgerId and t.event_mode = 'INCLUDED'" + COUNTED
            + " and " + EventMembership.RULE + ") m"
            + " join transaction_line l on l.transaction_id = m.transaction_id"
            + " group by m.event_id";

    /** 한 이벤트의 범위. 별칭은 이벤트 {@code e}, 거래 {@code t}다. */
    private static final String ONE_EVENT = " where e.id = :eventId and e.ledger_id = :ledgerId and t.ledger_id = :ledgerId";

    /** 한 이벤트의 거래를 고르는 문장의 열. 목록의 쪽({@link #PAGE})이 이 열을 읽는다. */
    private static final String COLUMNS = "select t.id as id, t.occurred_on as occurred_on, t.occurred_time as occurred_time,"
            + " " + IN_PERIOD + " as in_period";

    /**
     * 한 이벤트의 숫자. 최상위 카테고리마다의 행과 전체 행({@code grouping = 1})이다. 전체 행은 총액과 기간 밖(직접 넣은 거래
     * 가운데 기간 안이 아닌 것)의 금액과 건수를 준다. 소속 거래가 없어도 전체 행은 있다.
     */
    private static final String NUMBERS = "select grouping(coalesce(c.parent_id, c.id)), coalesce(c.parent_id, c.id),"
            + " cast(coalesce(-sum(l.amount), 0) as bigint),"
            + " cast(-coalesce(sum(l.amount) filter (where not m.in_period), 0) as bigint),"
            + " count(distinct m.id) filter (where not m.in_period)"
            + " from (" + members(COUNTED) + ") m"
            + " join transaction_line l on l.transaction_id = m.id"
            + " left join category c on c.id = l.category_id"
            + " group by grouping sets ((coalesce(c.parent_id, c.id)), ())";

    /** 목록의 쪽. %s는 거래를 고르는 문장, 다음 쪽 조건, 정렬이다. limit보다 하나 더 읽어 다음 쪽이 있는지 안다. */
    private static final String PAGE = "select t.id as id, t.occurred_on as occurred_on, t.occurred_time as occurred_time"
            + " from (%s) t where true%s order by %s limit :size";

    /** 소속 거래(F-404). 취소한 거래도 보인다(거래 목록과 같다). 날짜 오름차순이고 같은 날은 시각 있는 거래가 먼저다. */
    private static final String BOUND = members(" and t.deleted_at is null");

    /** 기간 안이지만 직접 뺀 지출(F-410의 되돌리기 대상). 정렬은 소속 거래와 같다. */
    private static final String EXCLUDED = COLUMNS
            + " from event e join transaction t on t.ledger_id = e.ledger_id" + ONE_EVENT
            + " and t.occurred_on >= :firstDay and t.occurred_on <= :lastDay and t.deleted_at is null"
            + " and t.event_mode = 'EXCLUDED' and t.type = 'EXPENSE' and " + IN_PERIOD;

    /**
     * 넣을 수 있는 거래(F-407): 앞뒤 7일 안의 지출 가운데 지금 이 이벤트 소속이 아닌 것. 다른 이벤트 소속이나 직접 뺀 거래도
     * 나온다(넣으면 옮겨진다). 취소한 거래는 숫자에 들지 않아 나오지 않는다. 거래 목록처럼 날짜 내림차순이다.
     * {@code :firstDay}와 {@code :lastDay}는 앞뒤 7일을 더한 날이다.
     */
    private static final String CANDIDATES = COLUMNS
            + " from event e join transaction t on t.ledger_id = e.ledger_id" + ONE_EVENT
            + " and t.occurred_on >= :firstDay and t.occurred_on <= :lastDay and t.deleted_at is null"
            + " and t.type = 'EXPENSE' and t.status <> 'CANCELED'"
            + " and (" + EventMembership.RULE + ") is not true";

    private static final String ASCENDING = "t.occurred_on, t.occurred_time nulls last, t.id";
    private static final String DESCENDING = "t.occurred_on desc, t.occurred_time desc nulls last, t.id desc";

    /** 오름차순에서 시각 있는 거래의 뒤: 뒤 날짜, 같은 날의 더 늦은 시각, 시각 없는 거래, 같은 시각의 더 큰 id. */
    private static final String AFTER_TIMED_ASCENDING = " and t.occurred_on >= :afterOn"
            + " and (t.occurred_on > :afterOn or t.occurred_time > :afterTime or t.occurred_time is null"
            + " or (t.occurred_time = :afterTime and t.id > :afterId))";
    private static final String AFTER_UNTIMED_ASCENDING = " and t.occurred_on >= :afterOn"
            + " and (t.occurred_on > :afterOn or (t.occurred_time is null and t.id > :afterId))";
    /** 내림차순은 거래 목록의 다음 쪽 조건과 같다. */
    private static final String AFTER_TIMED_DESCENDING = " and t.occurred_on <= :afterOn"
            + " and (t.occurred_on < :afterOn or t.occurred_time < :afterTime or t.occurred_time is null"
            + " or (t.occurred_time = :afterTime and t.id < :afterId))";
    private static final String AFTER_UNTIMED_DESCENDING = " and t.occurred_on <= :afterOn"
            + " and (t.occurred_on < :afterOn or (t.occurred_time is null and t.id < :afterId))";

    private final EventRepository eventRepository;
    private final LedgerAccess ledgerAccess;
    private final TransactionListQuery transactionListQuery;
    private final EntityManager entityManager;

    EventQuery(EventRepository eventRepository, LedgerAccess ledgerAccess, TransactionListQuery transactionListQuery,
               EntityManager entityManager) {
        this.eventRepository = eventRepository;
        this.ledgerAccess = ledgerAccess;
        this.transactionListQuery = transactionListQuery;
        this.entityManager = entityManager;
    }

    /** 그 장부의 이벤트 전부와 총액. 시작이 늦은 순이고 쪽으로 나누지 않는다(계약 3절). 총액은 한 문장이다. */
    public List<EventTotal> list(UUID actorId, UUID ledgerId) {
        ledgerAccess.requireMember(actorId, ledgerId);
        List<Event> events = eventRepository.findByLedgerIdOrderByStartsAtDescIdAsc(ledgerId);
        if (events.isEmpty()) {
            return List.of();
        }
        Map<UUID, Long> totals = new HashMap<>();
        for (Object[] row : rows(entityManager.createNativeQuery(TOTALS).setParameter("ledgerId", ledgerId)
                .getResultList())) {
            totals.put((UUID) row[0], ((Number) row[1]).longValue());
        }
        return events.stream().map(event -> new EventTotal(event, totals.getOrDefault(event.getId(), 0L))).toList();
    }

    /**
     * 이벤트 하나와 숫자(F-404, P-408). 이 장부의 이벤트가 아니면(내가 구성원인 다른 장부의 이벤트, 없는 이벤트)
     * {@link NotLedgerMemberException}(404)이다.
     */
    public EventDetail detail(UUID actorId, UUID ledgerId, UUID eventId) {
        ledgerAccess.requireMember(actorId, ledgerId);
        Event event = event(ledgerId, eventId);
        Period period = Period.of(event);
        long total = 0;
        long outside = 0;
        int outsideCount = 0;
        List<CategoryAmount> categories = new ArrayList<>();
        for (Object[] row : rows(entityManager.createNativeQuery(NUMBERS)
                .setParameter("eventId", eventId)
                .setParameter("ledgerId", ledgerId)
                .setParameter("firstDay", period.firstDay())
                .setParameter("lastDay", period.lastDay())
                .getResultList())) {
            long amount = ((Number) row[2]).longValue();
            if (((Number) row[0]).intValue() == 1) {
                total = amount;
                outside = ((Number) row[3]).longValue();
                outsideCount = ((Number) row[4]).intValue();
            } else if (amount != 0) {
                categories.add(new CategoryAmount((UUID) row[1], amount));
            }
        }
        categories.sort(Comparator.comparingLong(CategoryAmount::amount).reversed()
                .thenComparing(category -> String.valueOf(category.categoryId())));
        return new EventDetail(event, total, period.days(), dailyAverage(total - outside, period.days()), outsideCount,
                List.copyOf(categories));
    }

    /**
     * 소속 거래({@link EventTransactionList#BOUND}) 또는 기간 안에서 직접 뺀 지출({@link EventTransactionList#EXCLUDED})의 한 쪽.
     * 날짜 오름차순이고 같은 날은 시각 있는 거래가 시각 순으로 먼저, 시각 없는 거래가 그 아래, 그다음 id 순이다. 검사 순서는
     * 구성원 → 이벤트(404) → limit(400)이다.
     *
     * @param after 앞 쪽의 {@link EventTransactions#next()}. 첫 쪽이면 null
     * @param limit 1~{@value TransactionListQuery#MAX_LIMIT}. 밖이면 {@code limit}의 {@code OUT_OF_RANGE}다
     */
    public EventTransactions transactions(UUID actorId, UUID ledgerId, UUID eventId, EventTransactionList membership,
                                          TransactionKey after, int limit) {
        ledgerAccess.requireMember(actorId, ledgerId);
        Period period = Period.of(event(ledgerId, eventId));
        requireLimit(limit);
        String source = membership == EventTransactionList.BOUND ? BOUND : EXCLUDED;
        return page(actorId, ledgerId, eventId, source, period.firstDay(), period.lastDay(), true, after, limit);
    }

    /**
     * 이벤트에 넣을 수 있는 거래의 한 쪽(F-407). 첫날 7일 전부터 마지막 날 7일 뒤까지이고 거래 목록처럼 날짜 내림차순이다.
     * 검색어는 없다. 검사 순서는 {@link #transactions}와 같다.
     */
    public EventTransactions candidates(UUID actorId, UUID ledgerId, UUID eventId, TransactionKey after, int limit) {
        ledgerAccess.requireMember(actorId, ledgerId);
        Period period = Period.of(event(ledgerId, eventId));
        requireLimit(limit);
        return page(actorId, ledgerId, eventId, CANDIDATES, period.firstDay().minusDays(CANDIDATE_DAYS),
                period.lastDay().plusDays(CANDIDATE_DAYS), false, after, limit);
    }

    /** 하루 평균(P-408). 원 단위로 반올림하고 .5는 0에서 먼 쪽이다(환불이 더 커 음수여도 크기는 같게). */
    static long dailyAverage(long amount, int days) {
        long quotient = amount / days;
        long remainder = amount % days;
        return Math.abs(remainder) * 2 >= days ? quotient + Long.signum(amount) : quotient;
    }

    /**
     * 한 이벤트의 소속 거래를 두 갈래로 모은다: 자동 소속은 기간의 날짜({@code :firstDay}~{@code :lastDay})로 장부·날짜
     * 인덱스를, 직접 넣은 거래는 이벤트 id로 {@code ix_transaction_manual_event}를 읽는다. 두 갈래는 소속 방식이 달라 겹치지
     * 않고, 소속은 둘 다 {@link EventMembership#RULE}로 가린다. 두 조건을 또는으로 이으면 값을 모르는 generic 계획이 장부의
     * 거래를 모두 읽는다({@code EventPlanTest}).
     *
     * @param condition 두 갈래에 함께 거는 조건. {@code " and "}로 시작한다
     */
    private static String members(String condition) {
        return COLUMNS + " from event e join transaction t on t.ledger_id = e.ledger_id" + ONE_EVENT
                + " and t.occurred_on >= :firstDay and t.occurred_on <= :lastDay and t.event_mode = 'AUTO'" + condition
                + " and " + EventMembership.RULE
                + " union all "
                + COLUMNS + " from event e join transaction t on t.manual_event_id = e.id" + ONE_EVENT
                + " and t.event_mode = 'INCLUDED'" + condition + " and " + EventMembership.RULE;
    }

    private EventTransactions page(UUID actorId, UUID ledgerId, UUID eventId, String source, LocalDate from,
                                   LocalDate to, boolean ascending, TransactionKey after, int limit) {
        String next = "";
        if (after != null) {
            next = after.occurredTime() == null
                    ? (ascending ? AFTER_UNTIMED_ASCENDING : AFTER_UNTIMED_DESCENDING)
                    : (ascending ? AFTER_TIMED_ASCENDING : AFTER_TIMED_DESCENDING);
        }
        NativeQuery<?> query = entityManager.createNativeQuery(
                        PAGE.formatted(source, next, ascending ? ASCENDING : DESCENDING))
                .unwrap(NativeQuery.class)
                .addScalar("id", UUID.class)
                .addScalar("occurred_on", LocalDate.class)
                .addScalar("occurred_time", LocalTime.class)
                .setParameter("eventId", eventId)
                .setParameter("ledgerId", ledgerId)
                .setParameter("firstDay", from)
                .setParameter("lastDay", to)
                .setParameter("size", limit + 1);
        if (after != null) {
            query.setParameter("afterOn", after.occurredOn()).setParameter("afterId", after.id());
            if (after.occurredTime() != null) {
                query.setParameter("afterTime", after.occurredTime());
            }
        }
        List<Object[]> found = rows(query.getResultList());
        List<UUID> ids = found.stream().limit(limit).map(row -> (UUID) row[0]).toList();
        TransactionKey key = null;
        if (found.size() > limit) {
            Object[] last = found.get(limit - 1);
            key = new TransactionKey((LocalDate) last[1], (LocalTime) last[2], (UUID) last[0]);
        }
        List<TransactionView> items = transactionListQuery.views(actorId, ledgerId, ids);
        return new EventTransactions(items, key);
    }

    private Event event(UUID ledgerId, UUID eventId) {
        return eventRepository.findById(eventId)
                .filter(event -> event.getLedgerId().equals(ledgerId))
                .orElseThrow(NotLedgerMemberException::new);
    }

    private static void requireLimit(int limit) {
        if (limit < 1 || limit > TransactionListQuery.MAX_LIMIT) {
            throw new InvalidRequestException("limit", FieldErrorCode.OUT_OF_RANGE,
                    "한 번에 1건부터 50건까지 불러올 수 있습니다.");
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Object[]> rows(List<?> result) {
        return (List<Object[]>) result;
    }

    /**
     * 이벤트 기간의 날짜. 첫날은 시작의 날짜, 마지막 날은 {@code date(종료 − 1분)}이고 일수는 둘을 포함해 센다(계약 3절
     * {@code days}). 종료가 00:00이면 그 날은 들지 않는다.
     */
    private record Period(LocalDate firstDay, LocalDate lastDay) {

        static Period of(Event event) {
            return new Period(event.getStartsAt().toLocalDate(), event.getEndsAt().minusMinutes(1).toLocalDate());
        }

        int days() {
            return Math.toIntExact(ChronoUnit.DAYS.between(firstDay, lastDay) + 1);
        }
    }
}
