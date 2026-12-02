import { CHOSEN } from './chosenLedgers'
import { USER_SCOPE } from './copies'
import { transact } from './deviceDb'

/** 그 사용자가 이 기기에서 고른 장부 id를 통째로 바꾼다(chosenLedgers). */
export function rememberChosenLedgers(userId: string, ledgerIds: readonly string[]): Promise<void> {
  return transact(['copies'], 'readwrite', (transaction) => {
    transaction.objectStore('copies').put({ userId, scope: USER_SCOPE, kind: CHOSEN, ledgerIds: [...ledgerIds] })
  })
}
