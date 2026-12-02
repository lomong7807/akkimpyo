import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { updateEvent, type EventRequest, type LedgerEvent } from './events'
import { isGone } from './useDeleteEvent'
import { eventsKey } from './useEvents'

/**
 * 이벤트를 고친다(F-403). 고친 값을 목록에 바로 넣어 상세가 새 값을 보이게 하고 목록을 다시 받는다.
 * 그사이 지워졌으면(404) 목록에서 뺀다.
 */
export function useUpdateEvent(eventId: string) {
  const ledger = useCurrentLedger()
  const queryClient = useQueryClient()
  const queryKey = eventsKey(ledger.id)
  function settle(change: (events: LedgerEvent[]) => LedgerEvent[]) {
    // 저장하기 전에 보낸 목록 요청의 답은 쓰지 않는다
    void queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<LedgerEvent[]>(queryKey, (events) => events && change(events))
    void queryClient.invalidateQueries({ queryKey })
  }
  return useMutation({
    mutationFn: (event: EventRequest) => updateEvent(ledger.id, eventId, event),
    onSuccess: (updated) => settle((events) => events.map((event) => (event.id === eventId ? updated : event))),
    onError: (error) => {
      if (isGone(error)) settle((events) => events.filter((event) => event.id !== eventId))
    },
  })
}
