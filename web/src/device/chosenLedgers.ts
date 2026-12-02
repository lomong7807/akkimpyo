import { USER_SCOPE } from './copies'
import { resultOf, transact } from './deviceDb'

/*
 * 이 기기에서 고른 장부(F-803, F-009, N-02 판단 65). 사용자마다 장부 id만 최근에 고른 것부터 남긴다. 사본 저장소의 사본이
 * 아닌 줄이라 로그아웃, 다른 사용자의 로그인, 30일 지우기가 그 사용자의 사본과 함께 지운다(architect #623).
 * 남기는 쪽(rememberChosenLedgers)은 장부를 바꾸는 따로 싣는 조각만 쓰므로 다른 파일에 둔다.
 */

export const CHOSEN = 'chosen'

/** 그 사용자가 이 기기에서 고른 장부 id. 최근 것이 앞이다. 없거나 모양이 틀리면 빈 목록이다. */
export async function readChosenLedgers(userId: string): Promise<string[]> {
  const row: unknown = await transact(['copies'], 'readonly', (transaction) =>
    resultOf(transaction.objectStore('copies').get([userId, USER_SCOPE, CHOSEN])),
  )
  const ids = (row as { ledgerIds?: unknown } | undefined)?.ledgerIds
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
}
