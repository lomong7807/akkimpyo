package app.accountbook.transaction;

import app.accountbook.account.Account;
import app.accountbook.account.AccountRepository;
import app.accountbook.category.Category;
import app.accountbook.category.CategoryKind;
import app.accountbook.category.CategoryRepository;
import app.accountbook.category.CategoryService;
import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.Times;
import app.accountbook.common.UserText;
import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionLog;
import app.accountbook.ledger.Ledger;
import app.accountbook.ledger.LedgerAccess;
import app.accountbook.ledger.LedgerRepository;
import app.accountbook.transaction.TransactionCommand.Entry;
import app.accountbook.transaction.TransactionCommand.Transfer;
import app.accountbook.transaction.TransactionView.Line;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 거래 쓰기(생성·수정·취소·취소 되돌리기·삭제·복원·완전 삭제)와 조회. 모든 쓰기는 change_log에 1행을 남긴다(완전 삭제는
 * 그 거래의 이력을 지운 뒤에 남긴다).
 * 수정 계열은 version이 맞을 때만 조건부 UPDATE로 반영하고, 아니면 아무것도 바꾸지 않는다.
 */
@Service
public class TransactionService {

    static final int PAYEE_MAX_LENGTH = 100;
    static final int MEMO_MAX_LENGTH = 500;

    /** 기기 값의 형식 오류를 알리는 입력란({@code deviceId} 인자). API는 기기 값을 받은 자리의 이름으로 바꿔 알린다. */
    public static final String DEVICE_ID_FIELD = DeviceIds.FIELD;

    /** V1 마이그레이션의 거래 기본키 제약 이름. */
    private static final String ID_CONSTRAINT = "transaction_pkey";

    /** V10 마이그레이션의 (id, ledger_id) 유니크. 같은 장부의 같은 id는 이것과 기본키 중 DB가 먼저 본 쪽에 걸린다. */
    private static final String ID_LEDGER_CONSTRAINT = "uq_transaction_id_ledger";

    private final TransactionRepository transactionRepository;
    private final ChangeLogRepository changeLogRepository;
    private final TransactionPurgeRepository purgeRepository;
    private final AccountRepository accountRepository;
    private final CategoryRepository categoryRepository;
    private final CategoryService categoryService;
    private final LedgerAccess ledgerAccess;
    private final LedgerRepository ledgerRepository;
    private final Clock clock;
    private final TransactionTemplate transactionTemplate;
    private final EntityManager entityManager;
    private final DeletionLog deletionLog;

    TransactionService(TransactionRepository transactionRepository, ChangeLogRepository changeLogRepository,
                       TransactionPurgeRepository purgeRepository, AccountRepository accountRepository,
                       CategoryRepository categoryRepository, CategoryService categoryService, LedgerAccess ledgerAccess,
                       LedgerRepository ledgerRepository, Clock clock, TransactionTemplate transactionTemplate,
                       EntityManager entityManager, DeletionLog deletionLog) {
        this.transactionRepository = transactionRepository;
        this.changeLogRepository = changeLogRepository;
        this.purgeRepository = purgeRepository;
        this.accountRepository = accountRepository;
        this.categoryRepository = categoryRepository;
        this.categoryService = categoryService;
        this.ledgerAccess = ledgerAccess;
        this.ledgerRepository = ledgerRepository;
        this.clock = clock;
        this.transactionTemplate = transactionTemplate;
        this.entityManager = entityManager;
        this.deletionLog = deletionLog;
    }

    /** {@link #createOrReplay}와 같고, 새로 만들었는지 알 필요가 없을 때 쓴다. */
    public TransactionView create(UUID actorId, UUID ledgerId, TransactionCommand cmd, String deviceId) {
        return createOrReplay(actorId, ledgerId, cmd, deviceId).transaction();
    }

    /**
     * 거래를 만든다. id는 클라이언트 값이다. 같은 id의 거래가 이미 있으면(휴지통에 있는 것 포함) 새로 만들지 않고
     * 재전송으로 답하거나 {@link IdConflictException}으로 거부한다(판정은 {@link #replay}).
     * 재전송은 아무것도 바꾸지 않고 이력도 남기지 않는다. 완전히 지운 거래의 id도 거부한다.
     *
     * <p>검사 순서(ADR 006 결정 4): 구성원 → 형식 검증 → 같은 id 조회 → 참조 검증 → 저장.
     * 이미 저장된 거래의 재전송이 그사이 없어진 계좌나 카테고리 때문에 거부되지 않게 한다.
     *
     * <p>같은 id의 요청이 동시에 와서 둘 다 "같은 id 없음"을 보면, 나중 것이 앞 것의 커밋을 기다렸다가 기본키 위반을
     * 만난다. 위반이 난 트랜잭션에서는 더 조회할 수 없으므로 새 트랜잭션에서 처음부터 다시 판정한다. 그래서 트랜잭션을
     * 여기서 열고, 이미 열린 트랜잭션 안에서 부르지 않는다(ADR 004 결정 6: api는 트랜잭션을 열지 않는다).
     */
    public CreateResult createOrReplay(UUID actorId, UUID ledgerId, TransactionCommand cmd, String deviceId) {
        Supplier<CreateResult> attempt = () -> transactionTemplate.execute(
                status -> judgeAndCreate(actorId, ledgerId, cmd, deviceId));
        try {
            return attempt.get();
        } catch (DataIntegrityViolationException e) {
            if (!isIdTaken(e)) {
                throw e;
            }
            return attempt.get();
        }
    }

    private CreateResult judgeAndCreate(UUID actorId, UUID ledgerId, TransactionCommand cmd, String deviceId) {
        ledgerAccess.requireMember(actorId, ledgerId);
        DeviceIds.requireValidFormat(deviceId);
        Content content = normalize(ledgerId, cmd, actorId, null);
        // 판정은 한 시점에 읽은 거래 전체로 한다(#202). 그 시점에 이미 완전히 지워졌으면 아래의 기록 확인이 거부한다.
        Optional<Transaction> existing = transactionRepository.findWithLinesById(content.id());
        if (existing.isPresent()) {
            return new CreateResult(replay(existing.get(), actorId, ledgerId, content), false);
        }
        requireNotPurged(content.id());
        requireReferences(ledgerId, cmd, Set.of(), null);
        Transaction tx = Transaction.of(content.id(), ledgerId, content.type(), content.occurredOn(),
                content.occurredTime(), content.payee(), content.memo(), actorId, content.paidBy(),
                content.refundKind());
        content.lines().forEach(line -> tx.addLine(line.accountId(), line.categoryId(), line.amount()));
        // 바로 flush해서 기본키 위반을 다른 오류와 섞이기 전에 받는다.
        transactionRepository.saveAndFlush(tx);
        // 앞의 확인 뒤에 같은 id가 만들어지고 완전히 지워졌으면 부딪힐 행이 없어 INSERT가 된다. INSERT는 그 삭제의 커밋을
        // 기다리므로 여기서는 기록이 보인다.
        requireNotPurged(content.id());
        appendLog(tx, ChangeAction.CREATE, actorId, deviceId, null);
        return new CreateResult(TransactionView.of(tx, actorId), true);
    }

    /** 완전히 지운 거래의 id는 어느 장부의 것이었든 다시 쓸 수 없다(ADR 007 결정 7). */
    private void requireNotPurged(UUID txId) {
        if (changeLogRepository.existsByTransactionIdAndActionIn(txId, ChangeAction.PURGES)) {
            throw IdConflictException.unusableId();
        }
    }

    private static boolean isIdTaken(DataIntegrityViolationException e) {
        return e.getCause() instanceof ConstraintViolationException violation
                && (ID_CONSTRAINT.equals(violation.getConstraintName())
                || ID_LEDGER_CONSTRAINT.equals(violation.getConstraintName()));
    }

    /**
     * 내용과 라인을 통째로 바꾼다. 거래 종류는 바꿀 수 없다. paidBy가 null이면 기존 값을 유지한다.
     * 환불 구분은 명령의 값이 그대로 저장할 값이다(null이면 일반 지출).
     *
     * <p>검사 순서(#36): 구성원 → 형식(기기 값, 입력란, 종류) → version → 상태(휴지통) → 참조 → 저장. 만들기와 같은 형식
     * 검증이다. 값 맞추기를 거친 내용이 저장된 것과 같으면 바꾸지 않고(version 그대로, 이력 없음) 지금 거래를 돌려준다.
     * 비교는 재전송 판정과 같다(ADR 006 결정 3).
     */
    @Transactional
    public TransactionView update(UUID actorId, UUID txId, long expectedVersion, TransactionCommand cmd,
                                  String deviceId) {
        return update(actorId, txId, expectedVersion, cmd, false, deviceId);
    }

    /**
     * {@link #update}와 같다. {@code keepRefundKind}이면 지출 명령의 환불 구분이 null일 때 저장된 값을 유지한다
     * (요청 본문에 {@code refundKind}가 빠진 고치기, #102 계약. paidBy와 같은 규칙).
     */
    @Transactional
    public TransactionView update(UUID actorId, UUID txId, long expectedVersion, TransactionCommand cmd,
                                  boolean keepRefundKind, String deviceId) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        Content content = normalize(tx.getLedgerId(), cmd, tx.getPaidBy(),
                keepRefundKind ? tx.getRefundKind() : null);
        if (!tx.getId().equals(content.id())) {
            throw new InvalidRequestException("id", FieldErrorCode.NOT_ALLOWED, "요청의 거래 id가 수정 대상과 다릅니다.");
        }
        if (content.type() != tx.getType()) {
            throw new InvalidRequestException("type", FieldErrorCode.NOT_ALLOWED, "거래 종류는 바꿀 수 없습니다.");
        }
        requireVersion(tx, expectedVersion);
        requireNotDeleted(tx, "삭제된 거래는 수정할 수 없습니다.");
        requireReferences(tx.getLedgerId(), cmd, accountIdsOf(tx), tx.getPaidBy());
        if (Content.of(tx).sameAs(content)) {
            return view(tx);
        }
        return write(tx, expectedVersion, ChangeAction.UPDATE, actorId, deviceId, now -> {
            tx.changeDetails(content.occurredOn(), content.occurredTime(), content.payee(), content.memo(),
                    content.paidBy(), content.refundKind());
            tx.clearLines();
            content.lines().forEach(line -> tx.addLine(line.accountId(), line.categoryId(), line.amount()));
        });
    }

    /** 승인취소. 거래는 남고 잔액·통계에서 빠진다. */
    @Transactional
    public TransactionView cancel(UUID actorId, UUID txId, long expectedVersion, String deviceId) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        requireVersion(tx, expectedVersion);
        requireNotDeleted(tx, "삭제된 거래는 취소할 수 없습니다.");
        if (tx.getStatus() == TransactionStatus.CANCELED) {
            throw new InvalidStateException("이미 취소된 거래입니다.");
        }
        return write(tx, expectedVersion, ChangeAction.CANCEL, actorId, deviceId, now -> tx.cancel());
    }

    /**
     * 승인취소 되돌리기(F-226). 취소 직전 상태로 돌아가 잔액·통계에 다시 든다. 취소한 거래에만 되고, 휴지통의 거래는 안 된다.
     * 검사 순서는 취소와 같다: 구성원 → 기기 값 → version → 휴지통 → 상태.
     */
    @Transactional
    public TransactionView uncancel(UUID actorId, UUID txId, long expectedVersion, String deviceId) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        requireVersion(tx, expectedVersion);
        requireNotDeleted(tx, "삭제된 거래는 취소를 되돌릴 수 없습니다.");
        if (tx.getStatus() != TransactionStatus.CANCELED) {
            throw new InvalidStateException("취소한 거래만 되돌릴 수 있습니다.");
        }
        return write(tx, expectedVersion, ChangeAction.UNCANCEL, actorId, deviceId, now -> tx.uncancel());
    }

    /** 소프트 삭제(휴지통으로). */
    @Transactional
    public TransactionView delete(UUID actorId, UUID txId, long expectedVersion, String deviceId) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        requireVersion(tx, expectedVersion);
        requireNotDeleted(tx, "이미 삭제된 거래입니다.");
        return write(tx, expectedVersion, ChangeAction.DELETE, actorId, deviceId, tx::markDeleted);
    }

    /** 휴지통에서 되살린다. 삭제된 거래에만 된다. */
    @Transactional
    public TransactionView restore(UUID actorId, UUID txId, long expectedVersion, String deviceId) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        requireVersion(tx, expectedVersion);
        if (!tx.isDeleted()) {
            throw new InvalidStateException("삭제된 거래만 복원할 수 있습니다.");
        }
        return write(tx, expectedVersion, ChangeAction.RESTORE, actorId, deviceId, now -> tx.restore());
    }

    /**
     * 휴지통의 거래를 완전히 지운다(F-231). 거래와 라인, 그 거래의 이력을 모두 지우고 "누가 언제 지웠다" 기록 한 행만
     * 더한다. 셋은 한 트랜잭션이다. 기록의 version은 거래 행의 version + 1이고 전후 값과 기기 값은 없다(ADR 007 결정 2, 7).
     * 다른 쓰기처럼 호출자가 본 version이 맞아야 한다. 그사이 고친 거래를 모르고 지우지 않게 한다.
     * 커밋되면 삭제 기록에 거래 id와 시각만 쓴다(#140).
     */
    @Transactional
    public void purge(UUID actorId, UUID txId, long expectedVersion) {
        Transaction tx = loadAccessible(actorId, txId);
        requireVersion(tx, expectedVersion);
        if (!tx.isDeleted()) {
            throw new InvalidStateException("휴지통에 있는 거래만 완전히 지울 수 있습니다.");
        }
        entityManager.detach(tx);
        if (purgeRepository.deleteTrashed(tx.getId(), expectedVersion) == 0) {
            throw changedMeanwhile(tx);
        }
        purgeRepository.deleteLogs(List.of(tx.getId()));
        Instant now = Times.now();
        changeLogRepository.save(ChangeLog.of(tx.getId(), tx.getLedgerId(), expectedVersion + 1, ChangeAction.PURGE,
                actorId, null, null, null, now));
        deletionLog.record(DeletionKind.TRANSACTION_PURGE, tx.getId(), now);
    }

    /**
     * 거래의 이벤트 소속을 바꾼다(F-408~F-410, #619, 계약 {@code PUT .../transactions/{id}/event}). event 모듈이 이벤트를 확인하는
     * {@code requireEvent}를 주고 부른다(ADR 010 결정 3: 소속은 거래 행에 쓰므로 version 비교와 이력은 여기서 한다).
     * 검사 순서: 구성원(404) → 기기 값과 형식(400) → 지출이 아닌 거래를 넣기(400 {@code eventMode:NOT_ALLOWED}) → version
     * (409) → 휴지통(409) → 넣을 이벤트(400, {@code requireEvent}). 취소한 거래도 바꿀 수 있다. 소속이 같으면 바꾸지 않고
     * (version 그대로, 이력 없음) 지금 거래를 준다.
     *
     * @param eventId      넣을 이벤트. {@link EventMode#INCLUDED}일 때만 준다
     * @param requireEvent 장부 id와 이벤트 id를 받아 그 장부의 이벤트가 아니면 {@code eventId:NOT_FOUND}로 거부한다.
     *                     넣을 때만 부른다
     */
    @Transactional
    public TransactionView changeEvent(UUID actorId, UUID txId, long expectedVersion, EventMode mode, UUID eventId,
                                       String deviceId, BiConsumer<UUID, UUID> requireEvent) {
        Transaction tx = loadAccessible(actorId, txId);
        DeviceIds.requireValidFormat(deviceId);
        requireEventFormat(mode, eventId);
        if (mode == EventMode.INCLUDED && tx.getType() != TransactionType.EXPENSE) {
            throw new InvalidRequestException("eventMode", FieldErrorCode.NOT_ALLOWED, "지출만 이벤트에 넣을 수 있습니다.");
        }
        requireVersion(tx, expectedVersion);
        requireNotDeleted(tx, "삭제된 거래는 이벤트 소속을 바꿀 수 없습니다.");
        if (mode == EventMode.INCLUDED) {
            requireEvent.accept(tx.getLedgerId(), eventId);
        }
        if (tx.getEventMode() == mode && Objects.equals(tx.getManualEventId(), eventId)) {
            return view(tx);
        }
        return write(tx, expectedVersion, ChangeAction.EVENT_CHANGE, actorId, deviceId,
                now -> tx.changeEvent(mode, eventId));
    }

    /**
     * 이벤트를 지울 때 그 이벤트를 직접 넣은 거래를 자동으로 되돌린다(#619). 이벤트 지우기가 구성원을 확인하고 장부와 그
     * 이벤트 행을 잠근 뒤 같은 트랜잭션에서 부른다. 사람이 거래를 고친 것이 아니라 version, 고친 시각, 이력을 건드리지
     * 않는다(ADR 010 결정 2).
     *
     * @return 되돌린 거래 수
     */
    @Transactional
    public int releaseEvent(UUID ledgerId, UUID eventId) {
        return transactionRepository.releaseEvent(ledgerId, eventId);
    }

    private static void requireEventFormat(EventMode mode, UUID eventId) {
        if (mode == null) {
            throw new InvalidRequestException("eventMode", FieldErrorCode.REQUIRED, "값이 없습니다.");
        }
        if (mode == EventMode.INCLUDED && eventId == null) {
            throw new InvalidRequestException("eventId", FieldErrorCode.REQUIRED, "넣을 이벤트가 없습니다.");
        }
        if (mode != EventMode.INCLUDED && eventId != null) {
            throw new InvalidRequestException("eventId", FieldErrorCode.NOT_ALLOWED, "이벤트에 넣을 때만 줍니다.");
        }
    }

    /** 삭제된 거래도 돌려준다(deleted=true). */
    @Transactional(readOnly = true)
    public TransactionView get(UUID actorId, UUID txId) {
        return view(loadAccessible(actorId, txId));
    }

    /** 거래의 변경 이력, 오래된 순(version 순). */
    @Transactional(readOnly = true)
    public List<ChangeLogView> history(UUID actorId, UUID txId) {
        Transaction tx = loadAccessible(actorId, txId);
        return changeLogRepository.findByTransactionIdOrderByVersionAsc(tx.getId()).stream()
                .map(ChangeLogView::of)
                .toList();
    }

    /**
     * 같은 id의 거래가 있을 때의 판정(ADR 006 결정 3). 재전송이면 그 거래의 지금 내용을 돌려준다.
     * 만든 뒤 고쳐졌으면(version 2 이상) 내용을 비교하지 않는다. 다른 기기가 고친 뒤의 재전송이 충돌로 보이지 않게 한다.
     */
    private TransactionView replay(Transaction existing, UUID actorId, UUID ledgerId, Content requested) {
        if (!existing.getLedgerId().equals(ledgerId) || !actorId.equals(existing.getCreatedBy())) {
            throw IdConflictException.unusableId();
        }
        TransactionView current = view(existing);
        boolean neverChanged = existing.getVersion() == Transaction.INITIAL_VERSION;
        if (neverChanged && !Content.of(existing).sameAsResent(requested)) {
            throw IdConflictException.differentContent(current);
        }
        return current;
    }

    /**
     * version을 조건부 UPDATE로 올린 뒤에만 변경을 적용하고 이력을 남긴다.
     * 영향 행이 0이면 그 사이 다른 요청이 먼저 바꾼 것이므로 아무것도 바꾸지 않고 거부한다.
     */
    private TransactionView write(Transaction tx, long expectedVersion, ChangeAction action, UUID actorId,
                                  String deviceId, Consumer<Instant> change) {
        ChangeLogValue before = ChangeLogValue.of(tx);
        Instant now = Times.now();
        if (transactionRepository.advanceVersion(tx.getId(), expectedVersion, now) == 0) {
            throw changedMeanwhile(tx);
        }
        tx.applyVersion(expectedVersion + 1, now);
        change.accept(now);
        appendLog(tx, action, actorId, deviceId, before);
        return TransactionView.of(tx, actorId);
    }

    /**
     * 읽은 거래의 읽기 모델. 고친 사람은 그 거래의 version까지의 마지막 이력을 남긴 사람이다(ADR 002 2절). 거래를 읽은 뒤
     * 다른 요청이 고쳐 이력이 늘어도 읽은 내용과 어긋나지 않는다. 탈퇴로 비워졌으면 null이다(ADR 007 결정 5).
     */
    private TransactionView view(Transaction tx) {
        UUID updatedBy = changeLogRepository
                .findLastActorIdUpToVersion(tx.getId(), tx.getVersion())
                .orElse(null);
        return TransactionView.of(tx, updatedBy);
    }

    /** 거래가 이 변경 뒤의 내용과 version이 된 다음에 부른다. 이력의 후 값과 번호가 그 값이다. */
    private void appendLog(Transaction tx, ChangeAction action, UUID actorId, String deviceId,
                           ChangeLogValue before) {
        changeLogRepository.save(ChangeLog.of(tx.getId(), tx.getLedgerId(), tx.getVersion(), action, actorId,
                deviceId, before, ChangeLogValue.of(tx), nextLogTime(tx.getId())));
    }

    /**
     * 이력 시각은 거래마다 엄격히 증가하게 한다. 순서는 version이 정하지만, 같은 마이크로초에 두 번 쓰이거나 시계가
     * 뒤로 가도 보이는 시각이 그 순서를 거스르지 않게 한다.
     */
    private Instant nextLogTime(UUID txId) {
        Instant now = Times.now();
        return changeLogRepository.findLastCreatedAt(txId)
                .filter(last -> !now.isAfter(last))
                .map(last -> last.plus(1, ChronoUnit.MICROS))
                .orElse(now);
    }

    /** 없는 거래와 구성원이 아닌 장부의 거래를 구분하지 않는다. 라인을 함께 읽는다(#202). */
    private Transaction loadAccessible(UUID actorId, UUID txId) {
        return Optional.ofNullable(txId)
                .flatMap(transactionRepository::findWithLinesById)
                .filter(tx -> ledgerAccess.isMember(actorId, tx.getLedgerId()))
                .orElseThrow(NotFoundException::new);
    }

    /**
     * 상태 확인이 호출자가 본 바로 그 version에 대해 이뤄지도록 먼저 비교한다. 동시성은 조건부 UPDATE가 막는다.
     * 거래는 이 트랜잭션에서 처음 읽은 것이라 거래와 라인이 한 시점의 값이고, 그것이 최신 내용이다.
     */
    private void requireVersion(Transaction tx, long expectedVersion) {
        if (tx.getVersion() != expectedVersion) {
            throw new StaleVersionException(view(tx));
        }
    }

    /**
     * 읽은 뒤 다른 요청이 먼저 바꿔 조건부 UPDATE가 0행이었다. 읽어 둔 거래는 낡았고, 같은 영속성 컨텍스트에서 다시 찾으면 그
     * 낡은 것이 돌아오므로 떼어 내고 한 문장으로 새로 읽는다(#36, #202). 그사이 완전히 지워졌으면 없는 거래다.
     */
    private StaleVersionException changedMeanwhile(Transaction stale) {
        entityManager.detach(stale);
        return transactionRepository.findWithLinesById(stale.getId())
                .map(fresh -> new StaleVersionException(view(fresh)))
                .orElseThrow(NotFoundException::new);
    }

    private static void requireNotDeleted(Transaction tx, String message) {
        if (tx.isDeleted()) {
            throw new InvalidStateException(message);
        }
    }

    /**
     * 형식 검증(필수 항목, 형식, 범위)과 비교 전의 값 맞추기. 계좌와 카테고리가 장부에 있는지는 보지 않는다.
     * 가맹점과 메모의 글자 규칙(P-214, {@link UserText})도 여기서 본다. 같은 id 조회보다 앞이다(ADR 006 결정 4).
     * 돌려주는 값은 저장할 내용이고 재전송 비교에도 쓴다. {@code keptRefundKind}는 지출 명령에 환불 구분이 없을 때 쓸 값이다.
     */
    private Content normalize(UUID ledgerId, TransactionCommand cmd, UUID defaultPaidBy, RefundKind keptRefundKind) {
        return switch (cmd) {
            case null -> throw new InvalidRequestException(InvalidRequestException.WHOLE_BODY, FieldErrorCode.REQUIRED,
                    "거래 정보가 없습니다.");
            case Entry entry -> normalizeEntry(ledgerId, entry, defaultPaidBy, keptRefundKind);
            case Transfer transfer -> normalizeTransfer(ledgerId, transfer);
        };
    }

    /** 라인 부호: 지출 -amount, 환불·돌려받음(지출) +amount, 수입 +amount. 카테고리가 없으면 미분류. */
    private Content normalizeEntry(UUID ledgerId, Entry entry, UUID defaultPaidBy, RefundKind keptRefundKind) {
        requireHeader(entry.id(), entry.occurredOn());
        requireDateInRange(ledgerId, entry.occurredOn());
        if (entry.type() == null) {
            throw new InvalidRequestException("type", FieldErrorCode.REQUIRED, "거래 종류가 없습니다.");
        }
        if (entry.type() != TransactionType.EXPENSE && entry.type() != TransactionType.INCOME) {
            throw new InvalidRequestException("type", FieldErrorCode.NOT_ALLOWED, "지출 또는 수입만 입력할 수 있습니다.");
        }
        TransactionLimits.requireAmountInRange(entry.amount());
        if (entry.refundKind() != null && entry.type() == TransactionType.INCOME) {
            throw new InvalidRequestException("refundKind", FieldErrorCode.NOT_ALLOWED,
                    "환불·돌려받음은 지출에만 표시할 수 있습니다.");
        }
        RefundKind refundKind = entry.refundKind() != null || entry.type() != TransactionType.EXPENSE
                ? entry.refundKind()
                : keptRefundKind;
        String payee = UserText.payee(entry.payee(), PAYEE_MAX_LENGTH);
        String memo = UserText.memo(entry.memo(), MEMO_MAX_LENGTH);
        requireAccountGiven("accountId", entry.accountId());
        UUID categoryId = entry.categoryId() == null
                ? categoryService.uncategorized(ledgerId, categoryKind(entry)).getId()
                : entry.categoryId();
        UUID paidBy = entry.paidBy() == null ? defaultPaidBy : entry.paidBy();
        boolean increasesBalance = entry.type() == TransactionType.INCOME || refundKind != null;
        long amount = increasesBalance ? entry.amount() : -entry.amount();
        return new Content(entry.id(), entry.type(), entry.occurredOn(),
                Transaction.storableTime(entry.occurredTime()), payee, memo, paidBy, refundKind,
                List.of(new Line(entry.accountId(), categoryId, amount)));
    }

    /** 이체: from 라인 -amount, to 라인 +amount. 카테고리·paidBy·payee가 없다. */
    private Content normalizeTransfer(UUID ledgerId, Transfer transfer) {
        requireHeader(transfer.id(), transfer.occurredOn());
        requireDateInRange(ledgerId, transfer.occurredOn());
        TransactionLimits.requireAmountInRange(transfer.amount());
        String memo = UserText.memo(transfer.memo(), MEMO_MAX_LENGTH);
        requireAccountGiven("fromAccountId", transfer.fromAccountId());
        requireAccountGiven("toAccountId", transfer.toAccountId());
        if (transfer.fromAccountId().equals(transfer.toAccountId())) {
            throw new InvalidRequestException("toAccountId", FieldErrorCode.NOT_ALLOWED, "같은 계좌로는 이체할 수 없습니다.");
        }
        return new Content(transfer.id(), TransactionType.TRANSFER, transfer.occurredOn(),
                Transaction.storableTime(transfer.occurredTime()), null, memo, null, null,
                List.of(new Line(transfer.fromAccountId(), null, -transfer.amount()),
                        new Line(transfer.toAccountId(), null, transfer.amount())));
    }

    /**
     * 참조 검증: 계좌와 카테고리가 이 장부에 있는지, 카테고리의 수입·지출 구분이 맞는지, 결제한 사람이 구성원인지.
     * {@link #normalize}를 통과한 요청에만 쓴다. 없거나 다른 장부의 것은 구분하지 않고 그 입력란의 {@code NOT_FOUND}다.
     * 숨긴 계좌는 그 입력란의 {@code NOT_ALLOWED}다(P-220). 단 고치는 거래가 이미 쓰는 계좌({@code keptAccountIds})는 숨겼어도
     * 된다. 숨기기 전의 거래를 계좌를 바꾸지 않고 고칠 수 있게 한다. 결제한 사람도 같다: 고치는 거래에 저장된 값
     * ({@code keptPaidBy}, 만들기는 null)과 같으면 지금 구성원이 아니어도(나갔거나 내보내졌어도) 된다(#696, F-205).
     */
    private void requireReferences(UUID ledgerId, TransactionCommand cmd, Set<UUID> keptAccountIds,
                                   UUID keptPaidBy) {
        switch (cmd) {
            case Entry entry -> {
                requireAccountInLedger(ledgerId, "accountId", entry.accountId(), keptAccountIds);
                if (entry.categoryId() != null) {
                    requireCategoryInLedger(ledgerId, categoryKind(entry), entry.categoryId());
                }
                if (entry.paidBy() != null && !entry.paidBy().equals(keptPaidBy)) {
                    requirePayer(ledgerId, entry.paidBy());
                }
            }
            case Transfer transfer -> {
                requireAccountInLedger(ledgerId, "fromAccountId", transfer.fromAccountId(), keptAccountIds);
                requireAccountInLedger(ledgerId, "toAccountId", transfer.toAccountId(), keptAccountIds);
            }
        }
    }

    private static CategoryKind categoryKind(Entry entry) {
        return entry.type() == TransactionType.EXPENSE ? CategoryKind.EXPENSE : CategoryKind.INCOME;
    }

    private static void requireAccountGiven(String field, UUID accountId) {
        if (accountId == null) {
            throw new InvalidRequestException(field, FieldErrorCode.REQUIRED, "계좌가 없습니다.");
        }
    }

    private static void requireHeader(UUID id, LocalDate occurredOn) {
        if (id == null) {
            throw new InvalidRequestException("id", FieldErrorCode.REQUIRED, "거래 id가 없습니다.");
        }
        if (occurredOn == null) {
            throw new InvalidRequestException("occurredOn", FieldErrorCode.REQUIRED, "거래 날짜가 없습니다.");
        }
    }

    /** "오늘"은 서버 시계의 지금을 그 장부의 시간대로 본 날짜다(P-202). */
    private void requireDateInRange(UUID ledgerId, LocalDate occurredOn) {
        ZoneId ledgerZone = ledgerRepository.findById(ledgerId)
                .map(Ledger::zoneId)
                .orElseThrow(NotFoundException::new);
        TransactionLimits.requireDateInRange(occurredOn, clock, ledgerZone);
    }

    private void requireAccountInLedger(UUID ledgerId, String field, UUID accountId, Set<UUID> keptAccountIds) {
        Account account = accountRepository.findById(accountId)
                .filter(found -> found.getLedgerId().equals(ledgerId))
                .orElseThrow(() -> new InvalidRequestException(field, FieldErrorCode.NOT_FOUND, "장부에 없는 계좌입니다."));
        if (account.isHidden() && !keptAccountIds.contains(accountId)) {
            throw new InvalidRequestException(field, FieldErrorCode.NOT_ALLOWED, "숨긴 계좌로는 거래를 입력할 수 없습니다.");
        }
    }

    private static Set<UUID> accountIdsOf(Transaction tx) {
        return tx.getLines().stream().map(TransactionLine::getAccountId).collect(Collectors.toUnmodifiableSet());
    }

    /** 카테고리를 FK 확인과 같은 잠금으로 거래 행보다 먼저 읽는다. 지우는 중이면 기다렸다가 없는 카테고리로 거부한다(#3). */
    private void requireCategoryInLedger(UUID ledgerId, CategoryKind kind, UUID categoryId) {
        Category category = categoryRepository.findForReference(ledgerId, categoryId)
                .orElseThrow(() -> new InvalidRequestException("categoryId", FieldErrorCode.NOT_FOUND,
                        "장부에 없는 카테고리입니다."));
        if (category.getKind() != kind) {
            throw new InvalidRequestException("categoryId", FieldErrorCode.NOT_ALLOWED,
                    "거래 종류와 카테고리의 수입·지출 구분이 다릅니다.");
        }
    }

    private void requirePayer(UUID ledgerId, UUID paidBy) {
        if (!ledgerAccess.isMember(paidBy, ledgerId)) {
            throw new InvalidRequestException("paidBy", FieldErrorCode.NOT_ALLOWED, "결제한 사람은 장부 구성원이어야 합니다.");
        }
    }

    /** 형식 검증을 지난 요청의 저장 내용. 재전송 비교에도 쓴다. */
    private record Content(UUID id, TransactionType type, LocalDate occurredOn, LocalTime occurredTime,
                           String payee, String memo, UUID paidBy, RefundKind refundKind, List<Line> lines) {

        /**
         * 저장된 거래를 요청과 같은 값 맞추기(P-214)에 통과시킨 내용. 이 규칙 전에 다듬지 않고 저장된 가맹점과 메모
         * (앞뒤 공백, 분해형, 빈 문자열)의 재전송이 다른 내용으로 보이지 않게 한다(ADR 006 결정 3). 저장된 값은 거부하지 않는다.
         */
        static Content of(Transaction tx) {
            return new Content(tx.getId(), tx.getType(), tx.getOccurredOn(), tx.getOccurredTime(),
                    UserText.comparablePayee(tx.getPayee()), UserText.comparableMemo(tx.getMemo()), tx.getPaidBy(),
                    tx.getRefundKind(), tx.getLines().stream().map(Line::of).toList());
        }

        /** 같은 내용: type, 날짜, 시각, payee, memo, paidBy, 환불 구분과 라인 (계좌, 카테고리, 금액)의 다중집합이 같다. */
        boolean sameAs(Content other) {
            return sameExceptPayer(other) && Objects.equals(paidBy, other.paidBy);
        }

        /**
         * 저장된 내용(this)과 같은 id로 다시 온 만들기 요청의 비교. 탈퇴 정리로 결제한 사람이 비워진 지출·수입은 결제한 사람을
         * 빼고 비교한다(#109, ADR 006 결정 3). 지출·수입은 만들 때 결제한 사람이 늘 채워지므로 비어 있으면 탈퇴로 비워진 것이다.
         * 이체는 원래 비어 있어 {@link #sameAs}와 같다.
         */
        boolean sameAsResent(Content requested) {
            boolean payerCleared = paidBy == null && type != TransactionType.TRANSFER;
            return payerCleared ? sameExceptPayer(requested) : sameAs(requested);
        }

        private boolean sameExceptPayer(Content other) {
            return type == other.type
                    && Objects.equals(occurredOn, other.occurredOn)
                    && Objects.equals(occurredTime, other.occurredTime)
                    && Objects.equals(payee, other.payee)
                    && Objects.equals(memo, other.memo)
                    && refundKind == other.refundKind
                    && lineCounts().equals(other.lineCounts());
        }

        private Map<Line, Long> lineCounts() {
            return lines.stream().collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
        }
    }
}
