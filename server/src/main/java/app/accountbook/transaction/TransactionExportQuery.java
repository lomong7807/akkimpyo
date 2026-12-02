package app.accountbook.transaction;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerAccess;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import jakarta.persistence.TypedQuery;
import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.hibernate.jpa.HibernateHints;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 장부 거래 내보내기(F-701, P-228, #57)가 읽는 거래. 기간은 거래의 날짜(P-202, 입력한 날짜 그대로)이고 양 끝 날을 넣는다.
 * 기간 없이 장부 전체를 읽을 수도 있다(#379). 휴지통의 거래는 빼고 취소한 거래는 넣는다. 순서는 오래된 것부터다: 날짜,
 * 시각(시각 없는 거래가 그날 맨 앞), id. 거래 목록({@link TransactionListQuery})의 순서를 뒤집은 것이다.
 *
 * <p>읽기 전용 트랜잭션 하나에서 먼저 가장 이른 날과 가장 늦은 날을 한 문장으로 읽고, 거래와 라인은 한 문장을 커서로
 * {@value #FETCH_SIZE}행씩 받아 거래 하나씩 {@link ExportSink}에 넘긴다(#354). 행을 모아 두지 않아 메모리는 행 수와 무관하고,
 * 그 대신 파일을 다 쓸 때까지 DB 연결 하나를 잡는다. 커서로 받는 문장은 PostgreSQL이 병렬로 돌리지 않는다(큰 장부 전체의
 * 정렬이 한 프로세스에서 돈다). 두 문장과 받는 쪽이 읽는 이름이 한 시점의 내용이도록 REPEATABLE READ다.
 * 엔터티를 올리지 않고 파일에 쓰는 칸만 읽는다. 행 수의 상한은 없다(#57, #354 받아들인 위험). 장부 조건은 라인과 거래에 각각
 * 건다(docs/db/schema-standards.md 4절, 합계 질의와 같다).
 */
@Component
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class TransactionExportQuery {

    /** 커서로 한 번에 받는 행 수. 이만큼만 메모리에 있다. */
    static final int FETCH_SIZE = 1000;

    /** 장부의 내보낼 라인. 칸의 순서는 {@link ExportedTransaction#of}가 읽는 순서다. */
    private static final String SELECT = """
            select t.id, t.type, t.occurredOn, t.occurredTime, t.payee, t.memo, t.status, t.createdBy,
                   t.refundKind, l.accountId, l.categoryId, l.amount
              from TransactionLine l
              join l.transaction t
             where l.ledgerId = :ledgerId
               and t.ledgerId = :ledgerId
               and t.deletedAt is null
            """;
    /** 같은 거래의 라인은 이어서 온다. 첫 거래의 날짜가 가장 이르고 마지막 거래의 날짜가 가장 늦다. */
    private static final String ORDER = " order by t.occurredOn, t.occurredTime nulls first, t.id, l.id";
    /** 내보낼 거래의 가장 이른 날과 가장 늦은 날. 없으면 둘 다 null이다. 거래에는 라인이 늘 있다. */
    private static final String SPAN = """
            select min(t.occurredOn), max(t.occurredOn)
              from Transaction t
             where t.ledgerId = :ledgerId
               and t.deletedAt is null
            """;
    /** 날짜 구간은 {@code >=}와 {@code <}로 쓴다(schema-standards 4절). */
    private static final String PERIOD = "   and t.occurredOn >= :from and t.occurredOn < :until\n";

    private final EntityManager entityManager;
    private final LedgerAccess ledgerAccess;

    TransactionExportQuery(EntityManager entityManager, LedgerAccess ledgerAccess) {
        this.entityManager = entityManager;
        this.ledgerAccess = ledgerAccess;
    }

    /**
     * 기간의 거래를 {@code sink}에 쓴다. 구성원 확인이 기간 검사보다 먼저다.
     *
     * @param from 시작일(포함)
     * @param to   종료일(포함). 시작일보다 앞이면 {@code to}의 {@code NOT_ALLOWED}다
     * @return 거래가 있어 썼는지. 없으면 {@code sink}를 부르지 않았다
     */
    public boolean export(UUID actorId, UUID ledgerId, LocalDate from, LocalDate to, ExportSink sink)
            throws IOException {
        ledgerAccess.requireMember(actorId, ledgerId);
        if (from.isAfter(to)) {
            throw new InvalidRequestException("to", FieldErrorCode.NOT_ALLOWED, "종료일은 시작일과 같거나 뒤여야 합니다.");
        }
        return write(SPAN + PERIOD, SELECT + PERIOD + ORDER,
                Map.of("ledgerId", ledgerId, "from", from, "until", to.plusDays(1)), sink);
    }

    /**
     * 장부 전체 기간의 거래를 쓴다(#379). 기간 조건만 없고 휴지통·취소·순서와 문장 수는 {@link #export}와 같다. 미래 날짜의
     * 거래도 든다.
     *
     * @return 거래가 있어 썼는지. 있으면 {@link ExportSink#begin}의 날짜가 첫 거래와 마지막 거래의 날짜다
     */
    public boolean exportAll(UUID actorId, UUID ledgerId, ExportSink sink) throws IOException {
        ledgerAccess.requireMember(actorId, ledgerId);
        return write(SPAN, SELECT + ORDER, Map.of("ledgerId", ledgerId), sink);
    }

    private boolean write(String span, String lines, Map<String, Object> parameters, ExportSink sink)
            throws IOException {
        Tuple days = bind(entityManager.createQuery(span, Tuple.class), parameters).getSingleResult();
        if (days.get(0) == null) {
            return false;
        }
        sink.begin(days.get(0, LocalDate.class), days.get(1, LocalDate.class));
        TypedQuery<Tuple> query = bind(entityManager.createQuery(lines, Tuple.class), parameters)
                .setHint(HibernateHints.HINT_FETCH_SIZE, FETCH_SIZE);
        try (Stream<Tuple> rows = query.getResultStream()) {
            List<Tuple> transaction = new ArrayList<>();
            for (Iterator<Tuple> next = rows.iterator(); next.hasNext(); ) {
                Tuple row = next.next();
                if (!transaction.isEmpty() && !transaction.getFirst().get(0).equals(row.get(0))) {
                    sink.write(ExportedTransaction.of(transaction));
                    transaction.clear();
                }
                transaction.add(row);
            }
            if (!transaction.isEmpty()) {
                sink.write(ExportedTransaction.of(transaction));
            }
        }
        return true;
    }

    private static TypedQuery<Tuple> bind(TypedQuery<Tuple> query, Map<String, Object> parameters) {
        parameters.forEach(query::setParameter);
        return query;
    }
}
