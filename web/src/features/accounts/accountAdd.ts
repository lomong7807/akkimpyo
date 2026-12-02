import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { ledgerPath } from '../me/ledgerPath'
import { isAccount, type Account, type NewAccount } from './accounts'

/*
 * 계좌 추가(G-02, #13의 계약). 추가 화면과 첫 계좌 단계 조각만 쓰므로 계좌 목록(첫 화면 묶음이 읽는 accounts.ts)과 나눈다(#692).
 */

/** 만들어진 계좌를 준다. 실패하면 ApiError를 던진다. */
export async function createAccount(ledgerId: string, account: NewAccount): Promise<Account> {
  const body = await request<Partial<Account> | null | undefined>(ledgerPath(ledgerId, 'accounts'), {
    method: 'POST',
    body: account,
  })
  if (!isAccount(body)) throw ApiError.unreadable()
  return body
}
