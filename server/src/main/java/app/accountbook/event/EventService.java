package app.accountbook.event;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.Names;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.event.Event.EventValues;
import app.accountbook.ledger.Ledger;
import app.accountbook.ledger.LedgerAccess;
import app.accountbook.ledger.LedgerDates;
import app.accountbook.ledger.LedgerRepository;
import app.accountbook.transaction.EventMode;
import app.accountbook.transaction.TransactionService;
import app.accountbook.transaction.TransactionView;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 장부의 이벤트 목록·만들기·고치기·지우기(2단계 E1, 계약 3절, ADR 010 결정 1).
 *
 * <p>쓰기는 장부 행을 잠근 뒤에 한다({@link LedgerRepository#lockById}). 그래서 같은 장부의 이벤트 쓰기는 한 번에 하나이고,
 * 겹침 확인과 저장 사이에 다른 이벤트가 끼어들지 않는다. 고치기·지우기가 서로의 대상 행을 그사이 지우는 일도 없다.
 *
 * <p>목록은 구성원 전체, 쓰기는 편집 이상이다(ADR 009 결정 2). 역할은 장부 경로의 인터셉터가 기본 규칙으로 보고(#11),
 * 여기서는 다른 서비스와 같이 구성원만 다시 확인한다.
 */
@Service
public class EventService {

    /** 이름의 상한(P-402). DB의 ck_event_name_length와 같은 값이다. */
    public static final int NAME_MAX_LENGTH = 30;

    private final EventRepository eventRepository;
    private final LedgerAccess ledgerAccess;
    private final LedgerRepository ledgerRepository;
    private final TransactionService transactionService;
    private final Clock clock;

    EventService(EventRepository eventRepository, LedgerAccess ledgerAccess, LedgerRepository ledgerRepository,
                 TransactionService transactionService, Clock clock) {
        this.eventRepository = eventRepository;
        this.ledgerAccess = ledgerAccess;
        this.ledgerRepository = ledgerRepository;
        this.transactionService = transactionService;
        this.clock = clock;
    }

    /** 그 장부의 이벤트 전부. 시작이 늦은 순이고 쪽으로 나누지 않는다(계약 3절). */
    @Transactional(readOnly = true)
    public List<Event> list(UUID actorId, UUID ledgerId) {
        ledgerAccess.requireMember(actorId, ledgerId);
        return eventRepository.findByLedgerIdOrderByStartsAtDescIdAsc(ledgerId);
    }

    /**
     * 이름은 앞뒤 공백을 지운 1~30자, 시작과 종료의 날짜·시각은 모두 있어야 하고, 종료가 시작보다 뒤다(P-402).
     * 날짜는 거래 날짜와 같은 범위다({@link LedgerDates}). 틀린 입력란은 모두 한 번에 알리고, 겹침(P-401)은 나머지가 모두
     * 맞을 때만 본다({@code startDate}의 {@link FieldErrorCode#OVERLAP}).
     */
    @Transactional
    public Event create(UUID actorId, UUID ledgerId, EventCommand cmd) {
        ledgerAccess.requireMember(actorId, ledgerId);
        Ledger ledger = lockLedger(ledgerId);
        EventValues values = validate(ledger.zoneId(), cmd);
        Event event = Event.of(ledgerId, values);
        requireNoOverlap(ledgerId, event.getId(), values);
        return eventRepository.saveAndFlush(event);
    }

    /**
     * 이름, 기간, 반복 거래 제외를 바꾼다(F-403). 검증은 만들기와 같고 자기 자신은 겹침 대상에서 뺀다. 그 장부의 이벤트가
     * 아니면(내가 구성원인 다른 장부의 이벤트, 없는 이벤트) 계좌와 같이 {@link NotLedgerMemberException}(404)이고 검증보다
     * 먼저다.
     */
    @Transactional
    public Event update(UUID actorId, UUID ledgerId, UUID eventId, EventCommand cmd) {
        ledgerAccess.requireMember(actorId, ledgerId);
        Ledger ledger = lockLedger(ledgerId);
        Event event = eventRepository.findById(eventId)
                .filter(found -> found.getLedgerId().equals(ledgerId))
                .orElseThrow(NotLedgerMemberException::new);
        EventValues values = validate(ledger.zoneId(), cmd);
        requireNoOverlap(ledgerId, eventId, values);
        event.update(values);
        return eventRepository.saveAndFlush(event);
    }

    /**
     * 바로 지운다(휴지통 없음, F-411). 그 장부의 이벤트가 아니면(다른 장부의 이벤트, 없는 이벤트, 이미 지운 이벤트)
     * {@link NotLedgerMemberException}(404)이다. 그 이벤트를 직접 넣은 거래는 같은 트랜잭션에서 자동으로 되돌린다(#619).
     * 거래의 version과 이력은 그대로다(ADR 010 결정 2). 이벤트 지우기는 삭제 기록의 대상이 아니다.
     */
    @Transactional
    public void delete(UUID actorId, UUID ledgerId, UUID eventId) {
        ledgerAccess.requireMember(actorId, ledgerId);
        lockLedger(ledgerId);
        eventRepository.lockToDelete(ledgerId, eventId).orElseThrow(NotLedgerMemberException::new);
        transactionService.releaseEvent(ledgerId, eventId);
        if (eventRepository.deleteInLedger(ledgerId, eventId) == 0) {
            throw new NotLedgerMemberException();
        }
    }

    /**
     * 거래의 이벤트 소속을 바꾼다(F-408~F-410, #619, 계약 {@code PUT .../transactions/{id}/event}). 검사와 version, 이력은 거래
     * 서비스가 한다({@link TransactionService#changeEvent}). 여기서는 넣을 이벤트가 그 거래의 장부에 있는지만 본다: 다른
     * 장부의 이벤트, 없는 이벤트, 이미 지운 이벤트는 {@code eventId:NOT_FOUND}(400)다(계약 3절).
     *
     * @param eventId {@link EventMode#INCLUDED}일 때만 준다
     */
    @Transactional
    public TransactionView changeTransactionEvent(UUID actorId, UUID transactionId, long expectedVersion,
                                                  EventMode mode, UUID eventId, String deviceId) {
        return transactionService.changeEvent(actorId, transactionId, expectedVersion, mode, eventId, deviceId,
                (ledgerId, id) -> eventRepository.lockToInclude(ledgerId, id).orElseThrow(
                        () -> new InvalidRequestException("eventId", FieldErrorCode.NOT_FOUND, "이벤트가 없습니다.")));
    }

    /**
     * 거래들이 지금 소속된 이벤트(계약 3절, ADR 010 결정 3). 거래 id로 한 번만 묻는다. 소속된 이벤트가 없는 거래는 결과에
     * 없다. 구성원을 확인하지 않는다: api가 구성원을 확인하고 그 장부의 거래를 읽은 뒤 응답에 붙일 때 부른다. 그 장부의
     * 거래만 보고 이벤트 id와 이름만 준다.
     */
    @Transactional(readOnly = true)
    public Map<UUID, CurrentEvent> currentEvents(UUID ledgerId, Collection<UUID> transactionIds) {
        if (transactionIds.isEmpty()) {
            return Map.of();
        }
        return eventRepository.findCurrent(ledgerId, transactionIds).stream()
                .collect(Collectors.toUnmodifiableMap(EventRepository.Membership::getTransactionId,
                        row -> new CurrentEvent(row.getEventId(), row.getName())));
    }

    /** 구성원 확인 뒤에 부른다. 그사이 장부가 지워졌으면 구성원이 아닌 것과 같다. */
    private Ledger lockLedger(UUID ledgerId) {
        return ledgerRepository.lockById(ledgerId).orElseThrow(NotLedgerMemberException::new);
    }

    private void requireNoOverlap(UUID ledgerId, UUID selfId, EventValues values) {
        if (eventRepository.existsOverlap(ledgerId, selfId, values.startsAt(), values.endsAt())) {
            throw new InvalidRequestException("startDate", FieldErrorCode.OVERLAP, "기간이 겹치는 이벤트가 있습니다.");
        }
    }

    /** 요청을 검증하고 저장할 값을 돌려준다. 입력란마다 보고 틀린 것을 모두 모아 알린다. */
    private EventValues validate(ZoneId ledgerZone, EventCommand cmd) {
        if (cmd == null) {
            throw new InvalidRequestException(InvalidRequestException.WHOLE_BODY, FieldErrorCode.REQUIRED,
                    "이벤트 정보가 없습니다.");
        }
        List<InvalidRequestException> errors = new ArrayList<>();
        String name = null;
        try {
            name = Names.normalize(cmd.name(), NAME_MAX_LENGTH);
        } catch (InvalidRequestException e) {
            errors.add(e);
        }
        LocalDateTime startsAt = dateTime(ledgerZone, "startDate", "시작일은", cmd.startDate(), "startTime",
                cmd.startTime(), errors);
        LocalDateTime endsAt = dateTime(ledgerZone, "endDate", "종료일은", cmd.endDate(), "endTime", cmd.endTime(),
                errors);
        if (startsAt != null && endsAt != null && !endsAt.isAfter(startsAt)) {
            errors.add(new InvalidRequestException("endDate", FieldErrorCode.NOT_ALLOWED,
                    "종료는 시작보다 뒤여야 합니다."));
        }
        if (cmd.excludeRecurring() == null) {
            errors.add(new InvalidRequestException("excludeRecurring", FieldErrorCode.REQUIRED,
                    "반복 거래 제외 여부가 없습니다."));
        }
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return new EventValues(name, startsAt, endsAt, cmd.excludeRecurring());
    }

    /** 날짜와 시각을 본다. 둘 다 맞으면 합친 일시를, 아니면 오류를 모으고 null을 돌려준다. */
    private LocalDateTime dateTime(ZoneId ledgerZone, String dateField, String dateSubject, LocalDate date,
                                   String timeField, LocalTime time, List<InvalidRequestException> errors) {
        int before = errors.size();
        if (date == null) {
            errors.add(new InvalidRequestException(dateField, FieldErrorCode.REQUIRED, "날짜가 없습니다."));
        } else {
            try {
                LedgerDates.requireInRange(dateField, dateSubject, date, clock, ledgerZone);
            } catch (InvalidRequestException e) {
                errors.add(e);
            }
        }
        if (time == null) {
            errors.add(new InvalidRequestException(timeField, FieldErrorCode.REQUIRED, "시각이 없습니다."));
        } else if (time.getSecond() != 0 || time.getNano() != 0) {
            errors.add(new InvalidRequestException(timeField, FieldErrorCode.INVALID_FORMAT, "시각은 분 단위입니다."));
        }
        return errors.size() == before ? LocalDateTime.of(date, time) : null;
    }
}
