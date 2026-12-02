import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { isDate } from '../../lib/calendarDate'
import { isValidTime } from '../../lib/timeText'
import { ledgerPath } from '../me/ledgerPath'

/* 이벤트의 경로와 필드 이름(docs/dev/phase2-contract.md 3절, 서버 #611)은 이 파일에만 있다. */

/**
 * 장부의 이벤트 하나. 날짜와 시각은 장부의 시간대(Asia/Seoul)로 본 값이다. 기간은 시작을 넣고 종료를 넣지 않는다(끝 미포함).
 * 이름이 DOM의 Event와 겹치지 않게 LedgerEvent라 부른다.
 */
export interface LedgerEvent {
  id: string
  name: string
  /** `YYYY-MM-DD` */
  startDate: string
  /** 24시간제 `HH:mm` */
  startTime: string
  endDate: string
  endTime: string
  /** 반복 거래를 자동으로 묶지 않는다 */
  excludeRecurring: boolean
  /** 지출 총액(원 단위 정수). 서버의 이벤트 숫자(E3, #620)가 들어오기 전에는 오지 않는다 */
  totalAmount?: number
  /** 걸친 달력 날 수(P-408). 서버 값이 있으면 화면이 세지 않고 이것을 쓴다(계약 3절, #673). E3(#620) 전에는 오지 않는다 */
  days?: number
}

/** 만들고 고칠 때 보내는 값(계약 3절). id와 서버가 세는 값은 없다. */
export type EventRequest = Omit<LedgerEvent, 'id' | 'totalAmount' | 'days'>

/** 장부의 모든 이벤트(서버는 시작이 늦은 순으로 준다). 실패하면 ApiError를 던진다. */
export async function fetchEvents(ledgerId: string): Promise<LedgerEvent[]> {
  const body = await request<{ items?: unknown } | null | undefined>(ledgerPath(ledgerId, 'events'))
  const items = body?.items
  // 하나라도 읽을 수 없으면 모두 받지 않는다. 빼고 보이면 묶음과 겹침 안내가 틀린다
  if (!Array.isArray(items) || !items.every(isEvent)) throw ApiError.unreadable()
  return items
}

/** 이벤트를 만든다(201). 기간이 겹치면 서버가 startDate의 OVERLAP으로 거부한다. 실패하면 ApiError를 던진다. */
export async function createEvent(ledgerId: string, event: EventRequest): Promise<LedgerEvent> {
  const body = await request<unknown>(ledgerPath(ledgerId, 'events'), { method: 'POST', body: event })
  if (!isEvent(body)) throw ApiError.unreadable()
  return body
}

/** 이벤트를 지운다(204). 거래는 남고 묶였던 거래는 자동으로 돌아간다(P-407). 이 장부에 없으면 404다. 실패하면 ApiError를 던진다. */
export async function deleteEvent(ledgerId: string, eventId: string): Promise<void> {
  await request<unknown>(ledgerPath(ledgerId, `events/${encodeURIComponent(eventId)}`), { method: 'DELETE' })
}

/** 이벤트를 고친다(200). 만들기와 같이 기간이 겹치면 OVERLAP으로 거부하고, 그사이 지워졌으면 404다. 실패하면 ApiError를 던진다. */
export async function updateEvent(ledgerId: string, eventId: string, event: EventRequest): Promise<LedgerEvent> {
  const body = await request<unknown>(ledgerPath(ledgerId, `events/${encodeURIComponent(eventId)}`), { method: 'PUT', body: event })
  if (!isEvent(body)) throw ApiError.unreadable()
  return body
}

/** 약속(계약 3절)대로인 이벤트 하나. 총액과 일수는 빠져도 되지만 있으면 정수다(일수는 1 이상). */
export function isEvent(value: unknown): value is LedgerEvent {
  const event = value as Partial<LedgerEvent> | null | undefined
  return (
    typeof event?.id === 'string' &&
    typeof event.name === 'string' &&
    isDateText(event.startDate) &&
    isTimeText(event.startTime) &&
    isDateText(event.endDate) &&
    isTimeText(event.endTime) &&
    typeof event.excludeRecurring === 'boolean' &&
    (event.totalAmount === undefined || Number.isSafeInteger(event.totalAmount)) &&
    (event.days === undefined || (Number.isSafeInteger(event.days) && event.days >= 1))
  )
}

function isDateText(value: unknown): value is string {
  return typeof value === 'string' && isDate(value)
}

function isTimeText(value: unknown): value is string {
  return typeof value === 'string' && isValidTime(value)
}
