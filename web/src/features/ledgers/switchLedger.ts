import type { QueryClient } from '@tanstack/react-query'
import { rememberChosenLedgers } from '../../device/rememberChosenLedgers'
import { chosenKey } from '../me/chosenLedger'
import type { Me } from '../me/me'

/** 기기에 남기는 고른 장부 수. 속한 장부보다 넉넉하면 된다 */
const KEPT = 20

/**
 * 현재 장부를 바꾸고 이 기기에 기억한다(F-803, F-009). 로그인 영역이 이 값으로 현재 장부를 다시 고른다(chosenLedger).
 * 내 정보에 아직 없는 장부(다른 기기에서 만들었거나 들어간 장부)면 내 정보를 다시 받는다.
 */
export function switchLedger(queryClient: QueryClient, userId: string, ledgerId: string): void {
  const key = chosenKey(userId)
  const chosen = [ledgerId, ...(queryClient.getQueryData<string[]>(key) ?? []).filter((id) => id !== ledgerId)].slice(0, KEPT)
  queryClient.setQueryData(key, chosen)
  void rememberChosenLedgers(userId, chosen).catch(() => {})
  const me = queryClient.getQueryData<Me>(['me'])
  if (me && !me.ledgers.some(({ id }) => id === ledgerId)) void queryClient.invalidateQueries({ queryKey: ['me'] })
}
