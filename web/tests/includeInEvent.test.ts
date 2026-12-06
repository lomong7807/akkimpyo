import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventTransaction } from '../src/features/events/eventTransactions'
import { resultTextOf } from '../src/features/events/includeInEvent'
import { ledgerIdOf, startBackend } from './support/backend'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import { expenseOf } from './support/transactionList'
import { credentials } from './support/sessionTab'
import { id } from './support/transactionScreen'

/* 거래 넣기(F-408, 계약 3절). 고른 거래마다 차례로 PUT .../event(직접 포함)를 보내고 결과를 넣음·못 넣음·먼저 고침으로 나눈다. */

const server = startMockServer()

beforeEach(() => {
  startBackend(server)
  localStorage.clear()
  sessionStorage.clear()
})

/** 로그인한 탭에서 넣는다. 쓰기는 토큰의 사용자가 시작한 사용자와 같아야 보낸다 */
async function includeAll(...[, eventId, items]: Parameters<typeof import('../src/features/events/includeInEvent').includeAll>) {
  vi.resetModules()
  const session = await import('../src/api/session')
  await session.login(credentials)
  const { includeAll: include } = await import('../src/features/events/includeInEvent')
  return include(ledgerId, eventId, items, 'user-1')
}

const ledgerId = ledgerIdOf('user-1')
const here = { id: '01900000-0000-7000-8000-00000000e001', name: '제주 여행' }
const other = { id: '01900000-0000-7000-8000-00000000e002', name: '주말 등산' }

const itemOf = (payee: string) =>
  expenseOf({ occurredOn: '2026-11-22', payee, amount: 12000, categoryId: id.traffic, accountId: id.card }, { eventMode: 'AUTO', event: null }) as EventTransaction
const [bus, cafe, taxi] = [itemOf('공항버스'), itemOf('카페'), itemOf('택시')]

/** 받은 요청. 처리기가 undefined를 돌려주면 넣은 거래를 준다 */
function answer(respond: (item: EventTransaction) => Response | undefined = () => undefined) {
  const sent: { id: string; body: unknown }[] = []
  server.use(
    http.put(`/api/v1/ledgers/${ledgerId}/transactions/:id/event`, async ({ request, params }) => {
      const item = [bus, cafe, taxi].find((each) => each.id === params.id)!
      sent.push({ id: item.id, body: await request.json() })
      return respond(item) ?? HttpResponse.json({ ...item, version: item.version + 1, eventMode: 'INCLUDED', event: here })
    }),
  )
  return sent
}

const staleWith = (current: object) => problem(409, 'STALE_VERSION', { current })

describe('includeAll', () => {
  it('고른 차례대로 고를 때의 version으로 직접 포함을 보낸다', async () => {
    const sent = answer()
    expect(await includeAll(ledgerId, here.id, [bus, cafe], undefined)).toEqual({ done: [bus.id, cafe.id], failed: [], lost: false, stale: [] })
    expect(sent).toEqual([
      { id: bus.id, body: { version: bus.version, eventMode: 'INCLUDED', eventId: here.id } },
      { id: cafe.id, body: { version: cafe.version, eventMode: 'INCLUDED', eventId: here.id } },
    ])
  })

  it('서버 오류는 그 거래만 못 넣고 다음을 보낸다. 연결이 끊기면 남은 것은 보내지 않는다', async () => {
    const sent = answer((item) => (item === bus ? problem(500, 'INTERNAL_ERROR') : HttpResponse.error()))
    expect(await includeAll(ledgerId, here.id, [bus, cafe, taxi], undefined)).toEqual({
      done: [],
      failed: [bus.id, cafe.id, taxi.id],
      lost: true,
      stale: [],
    })
    expect(sent.map((each) => each.id)).toEqual([bus.id, cafe.id])
  })

  it('먼저 고친 거래는 최신과 함께 알리고, 최신이 휴지통이면 최신 없이 알린다', async () => {
    const moved = { ...cafe, version: 2, event: other }
    answer((item) => (item === cafe ? staleWith(moved) : staleWith({ ...taxi, version: 2, deletedAt: '2026-11-26T03:00:00Z' })))
    expect(await includeAll(ledgerId, here.id, [cafe, taxi], undefined)).toEqual({
      done: [],
      failed: [],
      lost: false,
      stale: [{ id: cafe.id, current: moved }, { id: taxi.id, current: undefined }],
    })
  })

  it('응답만 잃은 요청을 다시 보내 최신이 이미 이 이벤트에 있으면 넣은 것으로 센다(qa #630)', async () => {
    answer((item) => staleWith({ ...item, version: 2, eventMode: 'INCLUDED', event: here }))
    expect(await includeAll(ledgerId, here.id, [bus], undefined)).toEqual({ done: [bus.id], failed: [], lost: false, stale: [] })
  })
})

describe('resultTextOf(designer #630, 00-common 4.3)', () => {
  const stale = [{ id: 'x' }]
  it.each([
    [{ done: ['a', 'b'], failed: [], lost: false, stale: [] }, { toast: '2건을 넣었어요' }],
    [{ done: ['a'], failed: [], lost: false, stale }, { toast: '1건을 넣었어요. 1건은 다른 기기에서 먼저 고쳐 넣지 못했어요.' }],
    [{ done: [], failed: [], lost: false, stale }, { message: '1건은 다른 기기에서 먼저 고쳐 넣지 못했어요.' }],
    [
      { done: ['a'], failed: ['b', 'c'], lost: true, stale: [] },
      { message: '1건을 넣었어요. 연결이 끊겨 2건은 넣지 못했어요. 연결되면 다시 시도해 주세요.' },
    ],
    [
      { done: [], failed: ['b'], lost: false, stale },
      { message: '문제가 생겨 넣지 못했어요. 잠시 후 다시 시도해 주세요. 1건은 다른 기기에서 먼저 고쳐 넣지 못했어요.' },
    ],
  ])('%j → %j', (result, words) => {
    expect(resultTextOf(result)).toEqual(words)
  })
})
