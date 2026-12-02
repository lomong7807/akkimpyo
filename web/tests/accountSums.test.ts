import { describe, expect, it } from 'vitest'
import { accountSumsOf } from '../src/features/accounts/accountSums'
import type { Account } from '../src/features/accounts/accounts'
import { accountOf, hiddenOf } from './support/accounts'

const read = (...items: object[]) => items as Account[]
/** 종류별 [종류, 계좌 이름, 합계] */
const kindsOf = (items: Account[]) =>
  accountSumsOf(items).kinds.map(({ type, accounts, sum }) => [type, accounts.map(({ name }) => name), sum])

describe('계좌 합계(P-220): 종류별 합계, 숨긴 계좌 합계, 모든 계좌 합계', () => {
  it('숨긴 계좌는 종류별 합계에 넣지 않고 숨긴 계좌 합계에 넣는다. 모든 계좌 합계는 둘을 더한 값이다(카드 음수 포함)', () => {
    const items = read(
      accountOf('급여통장', 'BANK', 1500000),
      hiddenOf('예전통장', 'BANK', 250000),
      accountOf('신한카드', 'CARD', -482300),
      hiddenOf('옛 카드', 'CARD', -130100),
      accountOf('지갑', 'CASH', 20000),
    )
    const sums = accountSumsOf(items)
    expect(kindsOf(items)).toEqual([
      ['BANK', ['급여통장'], 1500000],
      ['CARD', ['신한카드'], -482300],
      ['CASH', ['지갑'], 20000],
    ])
    expect(sums.hidden.accounts.map(({ name }) => name)).toEqual(['예전통장', '옛 카드'])
    expect(sums.hidden.sum).toBe(119900)
    expect(sums.total).toBe(1157600)
    expect(sums.total).toBe(sums.kinds.reduce((sum, kind) => sum + kind.sum, 0) + sums.hidden.sum)
  })

  it('종류는 은행, 카드, 현금 순이고 보이는 계좌가 없는 종류는 뺀다. 종류 안은 받은 순서다', () => {
    const items = read(
      accountOf('지갑', 'CASH', 5),
      hiddenOf('옛 카드', 'CARD', -1),
      accountOf('하나', 'BANK', 7),
      accountOf('가나', 'BANK', 9),
    )
    expect(kindsOf(items)).toEqual([
      ['BANK', ['하나', '가나'], 16],
      ['CASH', ['지갑'], 5],
    ])
  })

  it('숨긴 계좌가 없으면 숨긴 계좌는 비어 있고 합계가 0이다', () => {
    const sums = accountSumsOf(read(accountOf('지갑', 'CASH', 85000)))
    expect(sums.hidden).toEqual({ accounts: [], sum: 0 })
    expect(sums.total).toBe(85000)
  })

  it('계좌가 없으면 모두 0이고 종류가 없다', () => {
    expect(accountSumsOf([])).toEqual({ total: 0, kinds: [], hidden: { accounts: [], sum: 0 } })
  })

  it('hidden이 빠진 계좌는 보이는 계좌다', () => {
    const { hidden, ...noFlag } = accountOf('급여통장', 'BANK', 100)
    expect(hidden).toBe(false)
    expect(kindsOf(read(noFlag))).toEqual([['BANK', ['급여통장'], 100]])
  })
})
