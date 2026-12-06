import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { ledgerPath } from '../me/ledgerPath'
import { isEventPage, type EventTransactionPage } from './eventTransactions'

/*
 * 거래 넣기 판(F-03 (19)(20), F-408)이 받는 지출. 검색어가 없으면 이 이벤트에 속하지 않은 지출 중 기간 앞뒤 7일 안의 것
 * (GET /events/{id}/candidates, 서버 #729), 있으면 기간과 관계없이 같은 장부의 지출(GET /transactions/search). 둘 다 날짜
 * 역순이고 50건씩이며 거래마다 지금 소속(eventMode, event)이 있다(계약 3절 만들지 않는 것).
 */

/** 검색어의 최대 글자 수(F-03 입력값 오류) */
export const SEARCH_MAX_LENGTH = 100

/** 한 쪽의 최대 건수(서버 limit 1~50) */
const PAGE_LIMIT = '50'

/** 기본 목록의 한 쪽. 실패하면 ApiError를 던진다 */
export async function fetchEventCandidates(ledgerId: string, eventId: string, cursor: string | null): Promise<EventTransactionPage> {
  const query = new URLSearchParams({ limit: PAGE_LIMIT })
  if (cursor !== null) query.set('cursor', cursor)
  const body = await request<unknown>(`${ledgerPath(ledgerId, `events/${encodeURIComponent(eventId)}/candidates`)}?${query}`)
  if (!isEventPage(body)) throw ApiError.unreadable()
  return body
}

/**
 * 검색어로 찾은 지출의 한 쪽. 넣을 수 있는 것은 지출(환불·돌려받음 포함)이고 취소 거래는 없다(F-03 (20)). 이 이벤트에 이미 속한
 * 거래는 넣을 것이 없으므로 화면이 뺀다. 실패하면 ApiError를 던진다.
 */
export async function searchExpenses(ledgerId: string, q: string, cursor: string | null): Promise<EventTransactionPage> {
  const query = new URLSearchParams({ q, type: 'EXPENSE', status: 'POSTED' })
  if (cursor !== null) query.set('cursor', cursor)
  const body = await request<unknown>(`${ledgerPath(ledgerId, 'transactions/search')}?${query}`)
  if (!isEventPage(body)) throw ApiError.unreadable()
  return { items: body.items, nextCursor: body.nextCursor }
}
