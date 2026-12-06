import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { sessionUserId } from '../../api/session'
import { membersQuery } from '../members/members'
import { useMe } from '../me/useMe'
import { payerOf, type PayerBook } from './payerText'
import type { TransactionValues } from './transactionForm'
import type { Person } from './transactions'

/** 결제한 사람의 구성원 목록을 받을 장부와, 그것이 지금 장부인지(membersQuery) */
export interface PayerLedger {
  id: string
  current: boolean
}

/**
 * 수정 충돌 비교표와 선택 판(N-04 (2), #732)의 내 입력 쪽 결제한 사람을 찾는 곳. `kept`는 수정이면 저장된 거래의 사람이다.
 * 나는 내 정보의 이름, 저장된 사람은 거래의 이름이라 고른 사람이 그 밖의 사람일 때만 구성원 목록이 필요하다. 입력 칸(PayerField)이
 * 받아 둔 목록이 있으면 다시 받지 않고 쓰고, 없으면 그때 받는다.
 */
export function usePayerBook(ledger: PayerLedger, mine: TransactionValues, kept?: Person | null): PayerBook {
  const me = sessionUserId()
  const myself = useMe({ enabled: false }).data
  const known = useMemo(() => (me && myself ? [{ id: me, displayName: myself.displayName }] : []), [me, myself])
  const chosen = mine.type === 'TRANSFER' ? undefined : payerOf(mine.paidBy, { members: undefined, kept, me })
  const needed = typeof chosen === 'string' && chosen !== me && chosen !== kept?.id
  const { data: members } = useQuery({
    ...membersQuery(ledger.id, ledger.current),
    enabled: needed,
    refetchOnMount: false,
  })
  return { members, kept, me, known }
}
