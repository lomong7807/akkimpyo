import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/apiError'
import { fetchEventCandidates, searchExpenses } from '../src/features/events/eventCandidates'
import { startMockServer } from './support/mockServer'
import { expenseOf } from './support/transactionList'
import { id } from './support/transactionScreen'

/* 거래 넣기 판의 목록(F-03 (19)(20), 서버 #729). 기본 목록은 후보, 검색어가 있으면 장부의 지출 검색이고 50건씩 받는다. */

const server = startMockServer()

const ledgerId = '0b9f6c1e-3d52-4a7e-9c11-5f2e8a7d4b60'
const eventId = '01900000-0000-7000-8000-00000000e001'
const bus = expenseOf({ occurredOn: '2026-11-22', payee: '공항버스', amount: 12000, categoryId: id.traffic, accountId: id.card }, { eventMode: 'AUTO', event: null })

/** 받은 요청의 경로와 쿼리 */
function respondWith(path: string, body: object) {
  const queries: string[] = []
  server.use(
    http.get(`/api/v1/ledgers/${ledgerId}/${path}`, ({ request }) => {
      queries.push(new URL(request.url).search)
      return HttpResponse.json(body)
    }),
  )
  return queries
}

describe('거래 넣기 판의 목록', () => {
  it('기본 목록은 이 이벤트의 후보를 50건씩, 다음 쪽은 커서로 받는다', async () => {
    const queries = respondWith(`events/${eventId}/candidates`, { items: [bus], nextCursor: 'c2' })
    expect(await fetchEventCandidates(ledgerId, eventId, null)).toEqual({ items: [bus], nextCursor: 'c2' })
    await fetchEventCandidates(ledgerId, eventId, 'c2')
    expect(queries).toEqual(['?limit=50', '?limit=50&cursor=c2'])
  })

  it('검색은 기간과 관계없이 확정된 지출만 찾는다', async () => {
    const queries = respondWith('transactions/search', { items: [bus], nextCursor: null })
    expect(await searchExpenses(ledgerId, '공항', null)).toEqual({ items: [bus], nextCursor: null })
    await searchExpenses(ledgerId, '공항', 'c2')
    expect(queries).toEqual([`?q=${encodeURIComponent('공항')}&type=EXPENSE&status=POSTED`, `?q=${encodeURIComponent('공항')}&type=EXPENSE&status=POSTED&cursor=c2`])
  })

  it('소속이 없는 거래처럼 읽을 수 없는 쪽은 오류다', async () => {
    respondWith(`events/${eventId}/candidates`, { items: [{ ...bus, eventMode: undefined }], nextCursor: null })
    await expect(fetchEventCandidates(ledgerId, eventId, null)).rejects.toBeInstanceOf(ApiError)
  })
})
