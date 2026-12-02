import { queryOptions, useQuery } from '@tanstack/react-query'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { ledgerKey, LEDGER_LIST } from '../me/ledgerKey'
import { fetchEvents } from './events'

/** 이벤트를 만들거나 고치거나 지운 뒤에는 이 키를 무효로 만든다. */
export function eventsKey(ledgerId: string) {
  return ledgerKey(ledgerId, 'events')
}

/** 장부의 이벤트 목록. 기기에 남기지 않는다(F-01 네트워크 오류) */
export function eventsQuery(ledgerId: string) {
  return queryOptions({ queryKey: eventsKey(ledgerId), queryFn: () => fetchEvents(ledgerId), meta: LEDGER_LIST })
}

/** 현재 장부의 이벤트 목록 */
export function useEvents() {
  const ledger = useCurrentLedger()
  return useQuery(eventsQuery(ledger.id))
}
