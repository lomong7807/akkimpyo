import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { fetchEventDetail, fetchEventTransactions, type Membership } from './eventTransactions'
import { isGone } from './useDeleteEvent'
import { eventsKey } from './useEvents'

/*
 * 이벤트 상세(F-03)의 숫자와 두 목록. 키가 이벤트 목록 키 아래에 있어 이벤트를 고치거나 지워 목록을 무효로 만들면 함께 다시 받는다.
 * 거래를 고치면(장부 범위를 무효로) 숫자와 목록도 다시 받는다. 기기에 남기지 않는다(F-03 네트워크 오류).
 */

/** 이벤트 하나의 숫자. 그사이 지워졌으면(404) 이벤트 목록을 다시 받아 화면이 찾을 수 없음(N-01)이 되게 한다 */
export function useEventDetail(eventId: string) {
  const ledger = useCurrentLedger()
  const query = useQuery({
    queryKey: [...eventsKey(ledger.id), eventId],
    queryFn: () => fetchEventDetail(ledger.id, eventId),
  })
  useForgetGone(query.error)
  return query
}

/** 묶인 거래(BOUND)나 이 기간 안에서 직접 뺀 거래(EXCLUDED) 전부 */
export function useEventTransactions(eventId: string, membership: Membership) {
  const ledger = useCurrentLedger()
  const query = useQuery({
    queryKey: [...eventsKey(ledger.id), eventId, 'transactions', membership],
    queryFn: () => fetchEventTransactions(ledger.id, eventId, membership),
  })
  useForgetGone(query.error)
  return query
}

/** 404면 이벤트 목록만(exact) 다시 받는다. 상세까지 무효로 하면 목록에 아직 남은 이벤트의 상세를 끝없이 다시 받는다 */
function useForgetGone(error: Error | null) {
  const ledger = useCurrentLedger()
  const queryClient = useQueryClient()
  useEffect(() => {
    if (isGone(error)) void queryClient.invalidateQueries({ queryKey: eventsKey(ledger.id), exact: true })
  }, [error, ledger.id, queryClient])
}
