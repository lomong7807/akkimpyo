import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../api/apiError'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { deleteEvent, type LedgerEvent } from './events'
import { eventsKey } from './useEvents'

/** 이 장부에 없다(그사이 지워짐, P-903). 지운 것과 같이 목록에서 뺀다 */
export function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

/** 이벤트를 지운다(F-411). 지웠거나 이미 없으면 목록에서 빼고 목록을 다시 받는다. */
export function useDeleteEvent(eventId: string) {
  const ledger = useCurrentLedger()
  const queryClient = useQueryClient()
  const queryKey = eventsKey(ledger.id)
  function forget() {
    // 지우기 전에 보낸 목록 요청의 답은 쓰지 않는다
    void queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<LedgerEvent[]>(queryKey, (events) => events?.filter((event) => event.id !== eventId))
    void queryClient.invalidateQueries({ queryKey })
  }
  return useMutation({
    mutationFn: () => deleteEvent(ledger.id, eventId),
    onSuccess: forget,
    onError: (error) => {
      if (isGone(error)) forget()
    },
  })
}
