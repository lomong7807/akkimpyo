import { useQuery } from '@tanstack/react-query'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { ledgerKey, LEDGER_LIST } from '../me/ledgerKey'
import { fetchMonthlyStats } from './monthlyStats'

/**
 * 월별 통계의 캐시 키. 장부 앞부분 아래에 두어 거래를 저장하거나 지우면(장부 무효화) 함께 다시 받는다.
 * 통계는 기기에 저장하지 않는다(P-902). 이 캐시는 메모리에만 있어 앱을 닫으면 사라진다.
 */
export function monthlyStatsKey(ledgerId: string, month: string, excludeEvents: boolean) {
  return [...ledgerKey(ledgerId, 'stats'), 'monthly', month, excludeEvents ? 'excludeEvents' : 'all'] as const
}

/**
 * 현재 장부의 한 달 통계(E-01, F-301). `excludeEvents`면 이벤트 지출을 뺀 통계다(F-305). 켜고 꺼도 다른 쪽의 받아 둔 값은
 * 캐시에 남아 연결이 없을 때 다시 끄면 그것을 보인다(designer #631).
 */
export function useMonthlyStats(month: string, excludeEvents: boolean) {
  const ledger = useCurrentLedger()
  return useQuery({
    queryKey: monthlyStatsKey(ledger.id, month, excludeEvents),
    queryFn: () => fetchMonthlyStats(ledger.id, month, excludeEvents),
    meta: LEDGER_LIST,
  })
}
