package app.accountbook.stats;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.event.EventMembership;
import app.accountbook.ledger.LedgerAccess;
import app.accountbook.ledger.LedgerDates;
import app.accountbook.transaction.TransactionListQuery;
import app.accountbook.transaction.TransactionPage.DayTotals;
import app.accountbook.transaction.TransactionStatus;
import app.accountbook.transaction.TransactionType;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import java.math.BigInteger;
import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 통계 경로의 날짜별 합계(F-222, #66 응답 계약). 이벤트를 빼지 않으면 거래 목록의 날짜별 합계
 * ({@link TransactionListQuery#dailyTotals}) 그대로다. 빼면(#621, ADR 010 결정 4) 같은 조건에 이벤트에 소속되지 않았다는
 * 조건({@link EventMembership#NOT_BOUND})을 더한 한 문장으로 여기서 센다. transaction은 event를 참조하지 않으므로
 * (ADR 010 결정 3) 이벤트를 빼는 문장은 stats에 둔다. 구간, 날마다의 합, 날짜 순서는 거래 목록의 것과 같다.
 */
@Component
@Transactional(readOnly = true)
public class DailyStatsQuery {

    /**
     * 거래 목록의 날마다 합계(그 달)에 이벤트 조건을 더한 것. 라인과 거래에 장부 조건을 각각 걸고(docs/db/schema-standards.md
     * 4절), 거래는 장부·날짜 인덱스로 그 달만 읽은 뒤 이벤트 조건으로 거른다.
     */
    private static final String DAY_SUMS_WITHOUT_EVENTS = """
            select t.type, cast(sum(l.amount) as BigInteger), t.occurredOn
              from TransactionLine l
              join l.transaction t
             where l.ledgerId = :ledgerId
               and t.ledgerId = :ledgerId
               and t.occurredOn >= :from and t.occurredOn < :until
               and t.type <> :transfer
               and t.deletedAt is null
               and t.status <> :canceled
               and %s
             group by t.occurredOn, t.type
            """.formatted(EventMembership.NOT_BOUND);

    private final EntityManager entityManager;
    private final LedgerAccess ledgerAccess;
    private final TransactionListQuery transactionListQuery;
    private final Clock clock;

    DailyStatsQuery(EntityManager entityManager, LedgerAccess ledgerAccess, TransactionListQuery transactionListQuery,
                    Clock clock) {
        this.entityManager = entityManager;
        this.ledgerAccess = ledgerAccess;
        this.transactionListQuery = transactionListQuery;
        this.clock = clock;
    }

    /**
     * 그 달에서 합계에 드는 거래가 있는 날만 날짜 순으로 준다. 구성원 확인이 달 검사보다 먼저다.
     *
     * @param month         없으면 {@code month}의 {@code REQUIRED}, 범위 밖이면 {@code OUT_OF_RANGE}다
     * @param excludeEvents 참이면 지금 이벤트에 소속된 거래를 뺀다. 그 거래만 있던 날은 결과에 없다
     */
    public List<DayTotals> daily(UUID actorId, UUID ledgerId, YearMonth month, boolean excludeEvents) {
        if (!excludeEvents) {
            return transactionListQuery.dailyTotals(actorId, ledgerId, month);
        }
        ZoneId zone = ledgerAccess.requireMemberZone(actorId, ledgerId);
        if (month == null) {
            throw new InvalidRequestException("month", FieldErrorCode.REQUIRED, "조회할 달이 없습니다.");
        }
        LedgerDates.requireMonthInRange("month", month, clock, zone);
        Map<LocalDate, Map<TransactionType, Long>> sums = entityManager.createQuery(DAY_SUMS_WITHOUT_EVENTS,
                        Tuple.class)
                .setParameter("ledgerId", ledgerId)
                .setParameter("from", month.atDay(1))
                .setParameter("until", month.plusMonths(1).atDay(1))
                .setParameter("transfer", TransactionType.TRANSFER)
                .setParameter("canceled", TransactionStatus.CANCELED)
                .getResultList().stream()
                .collect(Collectors.groupingBy(row -> row.get(2, LocalDate.class),
                        Collectors.toMap(row -> row.get(0, TransactionType.class),
                                row -> row.get(1, BigInteger.class).longValueExact())));
        // 지출 라인은 음수이고 환불 라인은 양수라, 합의 부호를 뒤집으면 환불을 뺀 지출이다(거래 목록과 같다).
        return sums.keySet().stream().sorted()
                .map(date -> new DayTotals(date, sums.get(date).getOrDefault(TransactionType.INCOME, 0L),
                        Math.negateExact(sums.get(date).getOrDefault(TransactionType.EXPENSE, 0L))))
                .toList();
    }
}
