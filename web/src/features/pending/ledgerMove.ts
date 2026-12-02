import { useQueryClient } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import { ApiError } from '../../api/apiError'
import { sessionUserId } from '../../api/session'
import { accountsKey } from '../accounts/useAccounts'
import { categoriesKey } from '../categories/useCategories'
import { canEdit, type Ledger } from '../me/me'
import { useMeCopy } from '../me/meCopy'
import { useMe } from '../me/useMe'

/*
 * 다른 장부로 바꿔 보내기(F-108, D-04 (32), 00-common 6.6 불일치 6, #623). 장부 거부(나감·내보내짐·장부 삭제, 보기 전용)로 보낼 수
 * 없게 된 입력을 내가 편집 이상인 다른 장부로 보낸다. 방식은 architect #623, 문구는 designer 결정(2026-12-02, #102)이다.
 * - 처음에는 원래 장부 이름과 칸 오류다. 다른 장부를 고를 때까지 원래 장부의 계좌·카테고리를 서버에서도 사본에서도 읽지 않는다
 *   (security Q4). 고른 장부는 입력 칸만 감싸고 앱의 현재 장부와 고른 장부 기억은 그대로다
 * - 고른 장부의 목록이 403·404로 거부되면 칸 오류로 보이고 그 장부를 판에서 뺀다. 앱 전체 N-02는 띄우지 않는다
 *   (입력 칸의 OtherLedgerContext, queryClient)
 */

/** 처음, 그리고 고른 장부가 거부된 때의 칸 오류 */
export const REFUSED_LEDGER = '이 장부에는 보낼 수 없어요. 다른 장부를 골라 주세요.'
/** 다른 장부를 고른 뒤의 도움말 */
export const MOVED_HELP = '장부를 바꿔 계좌와 카테고리를 다시 골라야 해요'

/** 내 장부. 내 정보, 없으면 그 기기 사본이다. B-05는 줄마다 요청하지 않고 이것으로 판정한다(architect #623) */
export function useMyLedgers(): readonly Ledger[] | undefined {
  const me = useMe({ enabled: false }).data
  const copy = useMeCopy(sessionUserId()).data
  return (me ?? copy ?? undefined)?.ledgers
}

/** 고를 장부: 내가 편집 이상(OWNER·MEMBER)인 장부에서 원래 장부를 뺀 것. 없으면 B-05에 고쳐서 보내기가 없다 */
export function moveTargetsOf(ledgers: readonly Ledger[] | undefined, from: string): Ledger[] {
  return (ledgers ?? []).filter((ledger) => ledger.id !== from && canEdit(ledger))
}

export interface LedgerMove {
  /** 계좌·카테고리를 읽고 보낼 장부. 고르기 전이거나 고른 장부가 거부됐으면 없다 */
  ledger?: Ledger
  /** 다른 장부를 골랐다(닫을 때 버릴지 묻는다) */
  chosen: boolean
  /** 칸에 보일 장부. 고른 장부, 고르기 전에는 원래 장부다 */
  shown?: Ledger
  /** 판에 보일 장부 */
  targets: readonly Ledger[]
  choose: (ledger: Ledger) => void
}

/** 원래 장부(`from`)에서 다른 장부로 바꿔 보낼 때의 장부 칸 상태. 장부를 바꾸면 `onChoose`가 계좌·카테고리를 비운다 */
export function useLedgerMove(from: string, onChoose: () => void): LedgerMove {
  const ledgers = useMyLedgers()
  const [chosen, setChosen] = useState<Ledger>()
  const [refused, setRefused] = useState<readonly string[]>([])
  // 고른 장부의 목록은 입력 칸이 받는다. 여기서는 캐시에서 그 결과만 본다(조회를 더 만들면 입력 칸의 meta를 덮는다)
  const queryClient = useQueryClient()
  const refusedNow = useSyncExternalStore(queryClient.getQueryCache().subscribe, () =>
    [accountsKey, categoriesKey].some((key) => chosen && isLedgerRefusal(queryClient.getQueryState(key(chosen.id))?.error)),
  )
  if (chosen && refusedNow && !refused.includes(chosen.id)) setRefused([...refused, chosen.id])
  const ledger = chosen && !refused.includes(chosen.id) ? chosen : undefined
  return {
    ledger,
    chosen: chosen !== undefined,
    shown: chosen ?? ledgers?.find(({ id }) => id === from),
    targets: moveTargetsOf(ledgers, from).filter(({ id }) => !refused.includes(id)),
    choose(next) {
      if (next.id === ledger?.id) return
      setChosen(next)
      onChoose()
    },
  }
}

/** 장부를 볼 수 없다(403 NO_LONGER_MEMBER·FORBIDDEN, 장부 목록 404) */
function isLedgerRefusal(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404)
}
