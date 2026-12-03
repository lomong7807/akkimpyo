package app.accountbook.api;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.event.Event;
import app.accountbook.event.EventQuery;
import app.accountbook.event.EventService;
import app.accountbook.event.EventTransactions;
import app.accountbook.transaction.TransactionListQuery;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 장부의 이벤트(2단계 E1, 계약 3절, F-401, F-403, F-411). 구성원 확인은 {@link LedgerMemberInterceptor}가 먼저 하고
 * 서비스가 한 번 더 한다. 읽기(목록, 상세, 거래 목록, 넣을 수 있는 거래)는 구성원 전체, 쓰기는 편집 이상이다(보기 전용이
 * 생기면(#11) 쓰기를 막는다). 숫자와 거래 목록은 E3(#620)이다.
 */
@RestController
@RequestMapping(path = "/api/v1/ledgers/{ledgerId}/events", produces = MediaType.APPLICATION_JSON_VALUE)
class EventController {

    private final EventService eventService;
    private final EventQuery eventQuery;
    private final TransactionLabels.Reader labelReader;

    EventController(EventService eventService, EventQuery eventQuery, TransactionLabels.Reader labelReader) {
        this.eventService = eventService;
        this.eventQuery = eventQuery;
        this.labelReader = labelReader;
    }

    /** 전부(쪽 없음), 시작이 늦은 순이다. 시작이 같으면 id 순이다. 이벤트가 없으면 빈 목록이다. */
    @GetMapping
    EventResponse.Items listEvents(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        return new EventResponse.Items(eventQuery.list(actorId, ledgerId).stream().map(EventResponse::of).toList());
    }

    /** 이벤트 하나와 숫자(F-404). 이 장부의 이벤트가 아니면(내가 구성원인 다른 장부의 이벤트, 없는 이벤트) 404다. */
    @GetMapping(path = "/{eventId}")
    EventDetailResponse getEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                                 @PathVariable UUID eventId) {
        return EventDetailResponse.of(eventQuery.detail(actorId, ledgerId, eventId));
    }

    /**
     * 소속 거래({@code BOUND}, F-404) 또는 기간 안에서 직접 뺀 지출({@code EXCLUDED}, F-410)의 한 쪽. 날짜 오름차순이고 같은
     * 날은 시각 있는 거래가 먼저다. 항목은 거래 목록과 같은 모양이다. 쿼리 형식 오류는 이벤트를 찾기 전의 400이고, 이 장부의
     * 이벤트가 아니면 404, limit이 범위 밖이면 400 {@code limit:OUT_OF_RANGE}다. cursor는 같은 이벤트의 같은 목록에서 받은
     * 것만 받는다.
     */
    @GetMapping(path = "/{eventId}/transactions")
    EventTransactionsResponse listEventTransactions(
            @AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId, @PathVariable UUID eventId,
            @Parameter(schema = @Schema(type = "string", types = "string", allowableValues = {"BOUND", "EXCLUDED"},
                    defaultValue = "BOUND"))
            @RequestParam(name = "membership", required = false) String membership,
            @Parameter(schema = @Schema(implementation = Integer.class, minimum = "1",
                    maximum = "" + TransactionListQuery.MAX_LIMIT, defaultValue = "" + TransactionListQuery.MAX_LIMIT))
            @RequestParam(name = "limit", required = false) String limit,
            @RequestParam(name = "cursor", required = false) String cursor) {
        EventListRequest request = EventListRequest.transactions(ledgerId, eventId, membership, limit, cursor);
        return response(actorId, ledgerId, eventId, request, eventQuery.transactions(actorId, ledgerId, eventId,
                request.membership(), request.after(), request.limit()));
    }

    /**
     * 이벤트에 넣을 수 있는 거래의 한 쪽(F-407): 첫날 7일 전부터 마지막 날 7일 뒤까지의 지출 가운데 지금 이 이벤트 소속이
     * 아닌 것. 취소·삭제한 거래는 없다. 거래 목록처럼 날짜 내림차순이고 검색어는 없다. 오류는 거래 목록과 같다.
     */
    @GetMapping(path = "/{eventId}/candidates")
    EventTransactionsResponse listEventCandidates(
            @AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId, @PathVariable UUID eventId,
            @Parameter(schema = @Schema(implementation = Integer.class, minimum = "1",
                    maximum = "" + TransactionListQuery.MAX_LIMIT, defaultValue = "" + TransactionListQuery.MAX_LIMIT))
            @RequestParam(name = "limit", required = false) String limit,
            @RequestParam(name = "cursor", required = false) String cursor) {
        EventListRequest request = EventListRequest.candidates(ledgerId, eventId, limit, cursor);
        return response(actorId, ledgerId, eventId, request,
                eventQuery.candidates(actorId, ledgerId, eventId, request.after(), request.limit()));
    }

    /**
     * 201이고 본문은 목록의 항목과 같다. 총액은 저장한 뒤에 따로 읽은 값이다. 같은 장부의 다른 이벤트와 기간이 겹치면(시작 포함·종료 제외, P-401) 400
     * {@code VALIDATION_FAILED}이고 {@code startDate}의 {@code OVERLAP}이다. 다른 입력란이 틀렸으면 겹침은 보지 않는다.
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    EventResponse createEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                              @RequestBody EventRequest request) {
        EventRequest.Read read = request.read();
        Event event;
        try {
            event = eventService.create(actorId, ledgerId, read.command());
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
        return withTotal(actorId, ledgerId, event);
    }

    /**
     * 200이고 본문은 목록의 항목과 같다(F-403). 총액은 저장한 뒤에 따로 읽은 값이다. 검증은 만들기와 같고 자기 자신과는 겹치지 않는다. version은 없고 나중 저장이
     * 덮어쓴다. 이 장부의 이벤트가 아니면(내가 구성원인 다른 장부의 이벤트, 없는 이벤트) 본문이 틀려도 404다.
     */
    @PutMapping(path = "/{eventId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    EventResponse updateEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                              @PathVariable UUID eventId, @RequestBody EventRequest request) {
        EventRequest.Read read = request.read();
        Event event;
        try {
            event = eventService.update(actorId, ledgerId, eventId, read.command());
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
        return withTotal(actorId, ledgerId, event);
    }

    /** 바로 지운다(휴지통 없음, F-411). 204다. 이 장부의 이벤트가 아니면(이미 지운 이벤트 포함) 404다. */
    @DeleteMapping(path = "/{eventId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId, @PathVariable UUID eventId) {
        eventService.delete(actorId, ledgerId, eventId);
    }

    /** 저장이 끝난 뒤 따로 읽은 총액을 붙인다. 그사이 지워졌으면 0이다. */
    private EventResponse withTotal(UUID actorId, UUID ledgerId, Event event) {
        long total = eventQuery.list(actorId, ledgerId).stream()
                .filter(item -> item.event().getId().equals(event.getId()))
                .mapToLong(item -> item.totalAmount())
                .findFirst().orElse(0);
        return EventResponse.of(event, total);
    }

    private EventTransactionsResponse response(UUID actorId, UUID ledgerId, UUID eventId, EventListRequest request,
                                               EventTransactions page) {
        TransactionLabels labels = labelReader.read(actorId, ledgerId, page.items());
        return new EventTransactionsResponse(page.items().stream().map(tx -> TransactionResponse.of(tx, labels)).toList(),
                page.next() == null ? null : TransactionCursor.encode(ledgerId, eventId, request.list(), page.next()));
    }
}
