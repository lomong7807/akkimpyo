import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { createEvent, type EventRequest, type LedgerEvent } from './events'
import { eventsKey } from './useEvents'

/** 현재 장부에 이벤트를 만든다. 만든 뒤 상세가 바로 찾을 수 있게 목록에 넣고 목록을 다시 받는다(F-01 성공 뒤). */
export function useCreateEvent() {
  const ledger = useCurrentLedger()
  const queryClient = useQueryClient()
  const queryKey = eventsKey(ledger.id)
  return useMutation({
    mutationFn: (event: EventRequest) => createEvent(ledger.id, event),
    onSuccess: (created) => {
      // 저장하기 전에 보낸 목록 요청의 답은 쓰지 않는다
      void queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData<LedgerEvent[]>(queryKey, (events) => events && [created, ...events])
      void queryClient.invalidateQueries({ queryKey })
    },
  })
}
