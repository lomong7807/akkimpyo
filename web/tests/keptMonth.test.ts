import { describe, expect, it } from 'vitest'
import type { LastMonth } from '../src/features/transactions/lastMonth'
import { keptMonthOf } from '../src/features/transactions/keptMonth'

/** from ~ to의 최근 한 달. 걸친 달마다 받아 둔 합계만 있다 */
function keptOf(from: string, to: string): LastMonth {
  const months = [...new Set([from.slice(0, 7), to.slice(0, 7)])]
  return {
    from,
    to,
    items: [],
    days: [],
    months: months.map((month) => ({ month, totals: { income: 0, expense: 0 } })),
    truncated: false,
  }
}

// 보는 달의 앞쪽이 사본의 첫날 전이거나 끝날이 사본의 끝날 뒤이면 일부가 저장 범위 밖이다(D-01 네트워크 오류, #333, #632).
// 기기의 오늘과 상관없이 같은 규칙이다. 화면 테스트로는 30일이 지난 사본이 지워져 해 경계를 만들 수 없어 여기서 본다
describe('기기의 최근 한 달에서 고른 달의 일부가 저장 범위 밖인지(keptMonthOf)', () => {
  it.each([
    ['12월 끝날 전날까지 받았다(해 경계)', ['2026-11-30', '2026-12-30'], '2026-12', true],
    ['12월 끝날까지 받았다(해 경계)', ['2026-12-01', '2026-12-31'], '2026-12', false],
    ['새해 첫날까지 받은 사본의 12월은 앞쪽만 본다', ['2026-12-02', '2027-01-01'], '2026-12', true],
    ['새해 첫날까지 받은 사본의 12월이 첫날부터 있다', ['2026-12-01', '2027-01-01'], '2026-12', false],
    ['윤년 2월 28일까지 받았다', ['2028-01-29', '2028-02-28'], '2028-02', true],
    ['윤년 2월 29일까지 받았다', ['2028-01-30', '2028-02-29'], '2028-02', false],
    ['평년 2월 28일까지 받았다', ['2027-01-29', '2027-02-28'], '2027-02', false],
  ] as const)('%s', (_, [from, to], month, partial) => {
    expect(keptMonthOf(keptOf(from, to), month)?.partial).toBe(partial)
  })

  it('저장 범위가 걸치지 않은 달은 없다', () => {
    expect(keptMonthOf(keptOf('2026-10-27', '2026-11-26'), '2026-12')).toBeUndefined()
  })
})
