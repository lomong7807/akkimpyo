import { formatDate } from '../../lib/calendarDate'
import { now, wallTimeOf, type WallTime } from '../../lib/clock'
import type { LedgerEvent } from './events'

/** 장부의 시간대. 장부 응답에 시간대가 없고 모든 장부가 이 시간대다(CLAUDE.md, 서버 ledger.zoneId) */
const LEDGER_TIME_ZONE = 'Asia/Seoul'

/** 기기의 지금을 장부의 시간대로 본 날짜와 시각. 이벤트 기간과 견줄 때 쓴다(architect #670) */
export function ledgerNow(): WallTime {
  return wallTimeOf(now(), LEDGER_TIME_ZONE)
}

/** 이벤트의 기간. 날짜와 시각은 장부의 시간대로 본 값이고 종료는 넣지 않는다(끝 미포함) */
export type Period = Pick<LedgerEvent, 'startDate' | 'startTime' | 'endDate' | 'endTime'>

/** 견줄 수 있는 일시 `YYYY-MM-DDTHH:mm`. 날짜와 시각의 자릿수가 늘 같아 글자로 견주면 시간 순서다 */
export function startOf(period: Period): string {
  return `${period.startDate}T${period.startTime}`
}

export function endOf(period: Period): string {
  return `${period.endDate}T${period.endTime}`
}

export interface EventGroups {
  ongoing: LedgerEvent[]
  upcoming: LedgerEvent[]
  past: LedgerEvent[]
}

/**
 * 진행 중, 예정, 지난 것(F-401). `now`는 장부 시간대로 본 지금(`YYYY-MM-DDTHH:mm`, ledgerNow)이고 시작 이상 종료 미만이면 진행 중이다.
 * 시각이 분까지라 지금을 분으로 잘라 견주어도 경계가 같다. 진행 중과 예정은 시작이 빠른 순, 지난 것은 종료가 늦은 순이다.
 */
export function groupEvents(events: LedgerEvent[], now: string): EventGroups {
  const byStart = (a: LedgerEvent, b: LedgerEvent) => compare(startOf(a), startOf(b))
  return {
    ongoing: events.filter((event) => startOf(event) <= now && now < endOf(event)).sort(byStart),
    upcoming: events.filter((event) => now < startOf(event)).sort(byStart),
    past: events.filter((event) => endOf(event) <= now).sort((a, b) => compare(endOf(b), endOf(a))),
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 기간(0.3). 같은 날이면 종료의 날짜를 빼고 시각만 둔다. 날짜는 올해가 아니면 해를 붙인다 */
export function periodText(period: Period, today: string): string {
  const start = `${formatDate(period.startDate, today)} ${period.startTime}`
  if (period.endDate === period.startDate) return `${start} ~ ${period.endTime}`
  return `${start} ~ ${formatDate(period.endDate, today)} ${period.endTime}`
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * 이벤트가 걸친 달력 날짜 수, 최소 1일(P-408). 종료는 넣지 않으므로 자정에 끝나면 그날은 걸치지 않는다.
 * 예: 11-19 10:00 ~ 11-25 16:00은 7일, 11-21 07:00 ~ 11-22 00:00은 1일.
 */
export function dayCount(period: Period): number {
  const lastDays = daysOf(period.endDate) - (period.endTime === '00:00' ? 1 : 0)
  return Math.max(1, lastDays - daysOf(period.startDate) + 1)
}

/** 1970-01-01부터 센 날짜 수. 달력 날짜만 다루므로 UTC로 센다 */
function daysOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS)
}
