import { addDays, monthOf, moveMonth } from '../../lib/calendarDate'
import type { LastMonth } from './lastMonth'
import type { DayTotal, IncomeAndExpense, ListedTransaction } from './transactions'

/* 기기의 최근 한 달(#238)에서 한 달을 고른다. 내역만 쓰므로 첫 화면 JS에 들지 않게 lastMonth.ts와 나눠 둔다(#355). */

/** 기기의 최근 한 달 가운데 한 달 */
export interface KeptMonth {
  totals: IncomeAndExpense
  items: ListedTransaction[]
  days: DayTotal[]
  /** 그 달의 일부가 저장 범위 밖이다(목록 끝에 "연결되면 볼 수 있어요" 한 줄, D-01) */
  partial: boolean
}

/**
 * 저장 범위가 그 달에 걸치면 그 달의 합계와 거래. 걸치지 않으면(저장 범위 밖의 달) 없다. 합계는 받아 둔 그 달 전체의 것이라
 * 저장 범위 밖의 거래도 들어 있다(D-01 네트워크 오류). 그 달의 앞쪽이 사본의 첫날 전이거나, 기기의 오늘(`today`)이 속한 이번
 * 달이고 그 달 끝이 사본의 끝날 뒤이면 일부가 범위 밖이다. 이번 달의 오늘 뒤 날짜는 사본에 들 수 없다(planner #333).
 * 지난달 이전 달은 앞쪽만 본다.
 */
export function keptMonthOf(kept: LastMonth, month: string, today: string): KeptMonth | undefined {
  const totals = kept.months.find((each) => each.month === month)?.totals
  if (!totals) return undefined
  const lastDay = addDays(`${moveMonth(month, 1)}-01`, -1)
  return {
    totals,
    items: kept.items.filter(({ occurredOn }) => monthOf(occurredOn) === month),
    days: kept.days.filter(({ date }) => monthOf(date) === month),
    partial: `${month}-01` < kept.from || (month === monthOf(today) && kept.to < lastDay),
  }
}
