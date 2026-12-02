package app.accountbook.event;

import app.accountbook.ledger.LedgerContentPurge;
import java.util.UUID;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 장부 한 개의 이벤트를 지운다(#506, ADR 010 결정 1). 그 장부의 거래를 지운 뒤에 불린다. 부른 쪽의 트랜잭션에 참여한다. */
@Component
@Order(LedgerContentPurge.EVENTS)
class EventLedgerPurge implements LedgerContentPurge {

    private final EventRepository eventRepository;

    EventLedgerPurge(EventRepository eventRepository) {
        this.eventRepository = eventRepository;
    }

    @Override
    public void purge(UUID ledgerId) {
        eventRepository.purgeLedger(ledgerId);
    }
}
