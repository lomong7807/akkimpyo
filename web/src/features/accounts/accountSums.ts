import { accountTypes, isHidden, type Account, type AccountType } from './accounts'

/** 계좌 묶음과 그 잔액의 합(원 단위 정수, 카드의 음수 잔액 포함) */
export interface AccountGroupSum {
  accounts: Account[]
  sum: number
}

export interface AccountKindSum extends AccountGroupSum {
  type: AccountType
}

/** 홈의 계좌 잔액(C-01 (5))과 계좌 목록(G-01)이 보이는 합계. 받은 계좌 목록에서 그때그때 구한다. */
export interface AccountSums {
  /** 모든 계좌 합계. 종류별 합계와 숨긴 계좌 합계를 더한 값이다(P-220) */
  total: number
  /** 은행, 카드, 현금 순. 숨긴 계좌는 넣지 않고, 보이는 계좌가 없는 종류는 뺀다. 종류 안은 받은 순서다 */
  kinds: AccountKindSum[]
  /** 숨긴 계좌(받은 순서). 없으면 비어 있고 합계가 0이다 */
  hidden: AccountGroupSum
}

/** 계좌 목록을 종류별 묶음과 숨긴 계좌 묶음으로 나누고 각 합계와 모든 계좌 합계를 구한다(P-220, F-112, F-501). */
export function accountSumsOf(accounts: readonly Account[]): AccountSums {
  const shown = accounts.filter((account) => !isHidden(account))
  const kinds = accountTypes
    .map((type) => ({ type, ...groupOf(shown.filter((account) => account.type === type)) }))
    .filter((kind) => kind.accounts.length > 0)
  return { total: balanceSum(accounts), kinds, hidden: groupOf(accounts.filter(isHidden)) }
}

function groupOf(accounts: Account[]): AccountGroupSum {
  return { accounts, sum: balanceSum(accounts) }
}

function balanceSum(accounts: readonly Account[]): number {
  return accounts.reduce((sum, { balance }) => sum + balance, 0)
}
