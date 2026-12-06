import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { deviceValueOf } from '../../lib/deviceValue'
import { ledgerPath } from '../me/ledgerPath'
import { isSameId, isTransactionDetail, transactionPath } from '../transactions/transactionDetail'
import type { TransactionDetail } from '../transactions/transactions'
import { isEvent, type LedgerEvent } from './events'

/* 이벤트 상세(E3, 서버 #729)와 거래의 이벤트 소속(E2)의 경로와 필드 이름(계약 3절). 상세 화면만 쓰므로 이벤트 목록과 나눠 둔다. */

/** 거래의 이벤트 소속 방식. 자동, 직접 포함, 직접 제외(P-404) */
const eventModes = ['AUTO', 'INCLUDED', 'EXCLUDED'] as const

/** 이벤트 소속이 실린 거래(계약 3절 Transaction). event는 지금 속한 이벤트다 */
export type EventTransaction = TransactionDetail & {
  eventMode: (typeof eventModes)[number]
  event: { id: string; name: string } | null
}

/** 이벤트 상세(계약 3절 EventDetail). 금액은 원 단위 정수다 */
export interface EventDetail extends LedgerEvent {
  totalAmount: number
  days: number
  /** (총액 − 기간 밖 직접 넣은 금액) ÷ 일수. 서버가 반올림한다 */
  dailyAverage: number
  /** 기간 밖에서 직접 넣은 거래 수 */
  outOfPeriodCount: number
  /** 최상위 카테고리별 금액. 금액 큰 순이고 0원은 서버가 뺀다(F-406) */
  categories: { categoryId: string; amount: number }[]
}

/** 상세의 두 목록: 묶인 거래(BOUND)와 이 기간 안에서 직접 뺀 거래(EXCLUDED) */
export type Membership = 'BOUND' | 'EXCLUDED'

/** 한 쪽의 최대 건수(서버 limit 1~50) */
const PAGE_LIMIT = 50

/** 받을 쪽 수의 한도. 서버가 cursor를 끝없이 주어도 멈춘다 */
const MAX_PAGES = 40

function eventPath(ledgerId: string, eventId: string, rest = '') {
  return ledgerPath(ledgerId, `events/${encodeURIComponent(eventId)}${rest}`)
}

/** 이벤트 하나의 숫자. 이 장부에 없으면 404 거부다. 실패하면 ApiError를 던진다. */
export async function fetchEventDetail(ledgerId: string, eventId: string): Promise<EventDetail> {
  const body = await request<unknown>(eventPath(ledgerId, eventId))
  if (!isEventDetail(body) || !isSameId(body.id, eventId)) throw ApiError.unreadable()
  return body
}

/**
 * 이벤트의 묶인 거래나 뺀 거래 전부. 머리에 건수를 보이므로(F-03 (7)) 마지막 쪽까지 이어 받는다. 서버 순서(날짜 오름차순,
 * 같은 날은 시각 순, 시각 없는 거래는 그날 끝)를 그대로 둔다. 실패하면 ApiError를 던진다.
 */
export async function fetchEventTransactions(ledgerId: string, eventId: string, membership: Membership): Promise<EventTransaction[]> {
  const items: EventTransaction[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ membership, limit: String(PAGE_LIMIT) })
    if (cursor !== null) query.set('cursor', cursor)
    const body = await request<unknown>(`${eventPath(ledgerId, eventId, '/transactions')}?${query}`)
    if (!isEventPage(body)) throw ApiError.unreadable()
    items.push(...body.items)
    cursor = body.nextCursor
    if (cursor === null) return items
  }
  throw ApiError.unreadable()
}

/** 소속 바꾸기의 본문(계약 3절). eventId는 직접 포함일 때만 싣는다 */
export type EventChange = { eventMode: 'INCLUDED'; eventId: string } | { eventMode: 'AUTO' | 'EXCLUDED' }

/**
 * 거래 하나의 이벤트 소속을 바꾼다(편집 이상). `version`은 화면이 본 거래의 것이고 바뀐 거래를 준다. 다른 거래 쓰기처럼 기기 값
 * 헤더를 싣고(변경 이력), `startedBy`가 보내는 순간의 사용자와 다르면 보내지 않는다(transactionWrites.ts와 같다).
 * 낡은 version은 409 STALE_VERSION(staleVersionOf)이다. 실패하면 ApiError를 던진다.
 */
export async function changeTransactionEvent(
  ledgerId: string,
  transactionId: string,
  version: number,
  change: EventChange,
  startedBy: string | undefined,
): Promise<EventTransaction> {
  const path = `${transactionPath(ledgerId, transactionId)}/event` as const
  const headers = { 'X-Akkimpyo-Device': deviceValueOf(navigator.userAgent) }
  const body = await request<unknown>(path, { method: 'PUT', body: { version, ...change }, headers }, { startedBy })
  if (!isEventTransaction(body) || !isSameId(body.id, transactionId)) throw ApiError.unreadable()
  return body
}

/** 이벤트가 있는 거래. 지출이고 응답에 소속이 실렸을 때다(기기에 남긴 옛 사본에는 없다) */
export function eventTransactionOf(transaction: TransactionDetail): EventTransaction | undefined {
  return transaction.type === 'EXPENSE' && isEventTransaction(transaction) ? transaction : undefined
}

export function isEventTransaction(value: unknown): value is EventTransaction {
  if (!isTransactionDetail(value)) return false
  const { eventMode, event } = value as { eventMode?: unknown; event?: { id?: unknown; name?: unknown } | null }
  const eventOk = event === null || (typeof event?.id === 'string' && typeof event.name === 'string')
  return eventModes.some((mode) => mode === eventMode) && eventOk
}

/** 쪽으로 받는 거래(이벤트 상세의 두 목록, 거래 넣기 판의 후보와 검색 결과) */
export interface EventTransactionPage {
  items: EventTransaction[]
  nextCursor: string | null
}

export function isEventPage(value: unknown): value is EventTransactionPage {
  const page = value as { items?: unknown; nextCursor?: unknown } | null | undefined
  return (
    Array.isArray(page?.items) &&
    page.items.every(isEventTransaction) &&
    (page.nextCursor === null || (typeof page.nextCursor === 'string' && page.nextCursor !== ''))
  )
}

function isEventDetail(value: unknown): value is EventDetail {
  if (!isEvent(value)) return false
  const body = value as Partial<Record<keyof EventDetail, unknown>>
  const counts = [body.totalAmount, body.days, body.dailyAverage, body.outOfPeriodCount]
  return (
    counts.every(Number.isSafeInteger) &&
    (body.outOfPeriodCount as number) >= 0 &&
    Array.isArray(body.categories) &&
    body.categories.every(
      (item: { categoryId?: unknown; amount?: unknown } | null) =>
        typeof item?.categoryId === 'string' && Number.isSafeInteger(item.amount),
    )
  )
}
