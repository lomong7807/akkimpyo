import { useInfiniteQuery } from '@tanstack/react-query'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { fetchEventCandidates, searchExpenses } from './eventCandidates'
import { eventsKey } from './useEvents'

/**
 * 거래 넣기 판의 목록. 검색어가 없으면 기본 목록, 있으면 검색 결과이고 50건씩 받는다. 키가 이벤트 목록 키 아래라 거래를 넣어
 * 장부 범위를 무효로 하면 함께 다시 받는다. 기기에 남기지 않는다.
 */
export function useEventCandidates(eventId: string, q: string, enabled: boolean) {
  const ledger = useCurrentLedger()
  return useInfiniteQuery({
    queryKey: [...eventsKey(ledger.id), eventId, 'candidates', q],
    queryFn: ({ pageParam }) =>
      q === '' ? fetchEventCandidates(ledger.id, eventId, pageParam) : searchExpenses(ledger.id, q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    // 판이 닫히는 동안 다른 동작이 장부 범위를 무효로 해도 다시 받지 않는다
    enabled,
  })
}
