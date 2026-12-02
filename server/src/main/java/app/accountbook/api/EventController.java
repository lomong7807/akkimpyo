package app.accountbook.api;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.event.Event;
import app.accountbook.event.EventService;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 장부의 이벤트(2단계 E1, 계약 3절, F-401, F-403, F-411). 구성원 확인은 {@link LedgerMemberInterceptor}가 먼저 하고
 * 서비스가 한 번 더 한다. 목록은 구성원 전체, 쓰기는 편집 이상이다(보기 전용이 생기면(#11) 쓰기를 막는다).
 */
@RestController
@RequestMapping(path = "/api/v1/ledgers/{ledgerId}/events", produces = MediaType.APPLICATION_JSON_VALUE)
class EventController {

    private final EventService eventService;

    EventController(EventService eventService) {
        this.eventService = eventService;
    }

    /** 전부(쪽 없음), 시작이 늦은 순이다. 시작이 같으면 id 순이다. 이벤트가 없으면 빈 목록이다. */
    @GetMapping
    EventResponse.Items listEvents(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        return new EventResponse.Items(eventService.list(actorId, ledgerId).stream().map(EventResponse::of).toList());
    }

    /**
     * 201이고 본문은 목록의 항목과 같다. 같은 장부의 다른 이벤트와 기간이 겹치면(시작 포함·종료 제외, P-401) 400
     * {@code VALIDATION_FAILED}이고 {@code startDate}의 {@code OVERLAP}이다. 다른 입력란이 틀렸으면 겹침은 보지 않는다.
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    EventResponse createEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                              @RequestBody EventRequest request) {
        EventRequest.Read read = request.read();
        try {
            return EventResponse.of(eventService.create(actorId, ledgerId, read.command()));
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
    }

    /**
     * 200이고 본문은 목록의 항목과 같다(F-403). 검증은 만들기와 같고 자기 자신과는 겹치지 않는다. version은 없고 나중 저장이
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
        return EventResponse.of(event);
    }

    /** 바로 지운다(휴지통 없음, F-411). 204다. 이 장부의 이벤트가 아니면(이미 지운 이벤트 포함) 404다. */
    @DeleteMapping(path = "/{eventId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteEvent(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId, @PathVariable UUID eventId) {
        eventService.delete(actorId, ledgerId, eventId);
    }
}
