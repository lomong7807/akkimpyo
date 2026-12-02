import { useQuery } from '@tanstack/react-query'
import type { Ledger } from './me'

/*
 * 현재 장부를 고르는 규칙(F-803). 고른 장부 가운데 아직 속한 가장 최근 것, 없으면 가장 먼저 속한 장부다.
 * 볼 수 없게 된 장부에서 "다른 장부로 가기"(N-02 (2))도 같은 순서로 간다. 기기의 사본처럼 'synced' 알림으로 다시 읽지 않도록
 * 기기 키(deviceKey) 밖에 둔다. 장부를 바꾸면 이 캐시를 고친다(features/ledgers/switchLedger).
 */

export function chosenKey(userId: string | undefined) {
  return ['chosen', userId ?? '']
}

/** 고른 장부 id(최근 것이 앞). 아직 기기에 남기지 않아 다시 열면 빈 목록이다. */
export function useChosenLedgers(userId: string | undefined) {
  return useQuery<string[]>({
    queryKey: chosenKey(userId),
    queryFn: () => [],
    initialData: [],
    enabled: userId !== undefined,
    staleTime: Infinity,
  })
}

export function pickLedger<T extends Ledger>(ledgers: readonly T[], chosen: readonly string[]): T | undefined {
  return chosen.flatMap((id) => ledgers.filter((ledger) => ledger.id === id))[0] ?? ledgers[0]
}
