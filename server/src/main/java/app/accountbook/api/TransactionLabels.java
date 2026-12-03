package app.accountbook.api;

import app.accountbook.event.CurrentEvent;
import app.accountbook.event.EventService;
import app.accountbook.transaction.TransactionView;
import app.accountbook.user.UserService;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 거래 응답에 api가 붙이는 값: 장부 구성원의 표시 이름(ADR 002 2절)과 거래가 지금 소속된 이벤트(#619, ADR 010 결정 3).
 * 쪽마다 한 번씩만 읽는다(N+1 없음).
 *
 * @param names  장부의 지금·지난 구성원의 표시 이름({@code UserService.memberDisplayNames}, #696)
 * @param events 거래 id별 지금 소속된 이벤트. 소속이 없는 거래는 없다
 */
record TransactionLabels(Map<UUID, String> names, Map<UUID, CurrentEvent> events) {

    @Override
    public String toString() {
        return "TransactionLabels[]";
    }

    /** 이름을 먼저 읽는다. 그 읽기가 구성원을 확인하므로(#331) 이벤트 소속은 구성원에게만 묻는다. */
    @Component
    static class Reader {

        private final UserService userService;
        private final EventService eventService;

        Reader(UserService userService, EventService eventService) {
            this.userService = userService;
            this.eventService = eventService;
        }

        /** 경로의 장부에서 읽은 거래들에 붙일 값. 거래가 없으면 이벤트 소속은 묻지 않는다. */
        TransactionLabels read(UUID actorId, UUID ledgerId, Collection<TransactionView> transactions) {
            Map<UUID, String> names = userService.memberDisplayNames(actorId, ledgerId);
            return new TransactionLabels(names, eventService.currentEvents(ledgerId,
                    transactions.stream().map(TransactionView::id).toList()));
        }
    }
}
