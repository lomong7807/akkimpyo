import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { Backend } from './backend'
import { problem } from './problem'

/** 서버가 주는 이벤트 하나(계약 3절, 서버 #611). 기간은 `YYYY-MM-DD HH:mm` 둘로 적는다 */
export function eventOf(name: string, start: string, end: string, extra: Record<string, unknown> = {}) {
  const [startDate, startTime] = start.split(' ')
  const [endDate, endTime] = end.split(' ')
  return { id: `id-${name}`, name, startDate, startTime, endDate, endTime, excludeRecurring: true, ...extra }
}

/** 이벤트 목록이 되는 가짜 서버. 이벤트가 없는 장부에서 시작한다. */
export function startEvents(server: SetupServer, backend: Backend) {
  const events = {
    items: [] as object[],
    /** 정해 두면 목록에 그 응답을 준다. */
    response: undefined as (() => Response | Promise<Response>) | undefined,
    /** 목록을 요청받은 장부 id */
    requests: [] as string[],
    /** 만들기로 받은 본문 */
    created: [] as Record<string, unknown>[],
    /** 정해 두면 만들기에 그 응답을 준다. 없으면 받은 값에 id를 붙여 목록에 넣고 201로 돌려준다 */
    createResponse: undefined as (() => Response | Promise<Response>) | undefined,
    /** 고치기로 받은 이벤트 id와 본문 */
    updated: [] as { id: string; body: Record<string, unknown> }[],
    /** 정해 두면 고치기에 그 응답을 준다. 없으면 목록의 그 이벤트를 받은 값으로 바꾸고 200으로 돌려준다 */
    updateResponse: undefined as (() => Response | Promise<Response>) | undefined,
    /** 지우기를 받은 이벤트 id */
    deleted: [] as string[],
    /** 정해 두면 지우기에 그 응답을 준다. 없으면 목록에서 빼고 204다 */
    deleteResponse: undefined as (() => Response | Promise<Response>) | undefined,
    /** 이벤트 id마다 상세(E3, 서버 #729). 없으면 목록의 이벤트에 빈 숫자를 붙여 주고, 목록에도 없으면 404다 */
    numbers: {} as Record<string, object>,
    /** 정해 두면 상세에 그 응답을 준다 */
    detailResponse: undefined as (() => Response | Promise<Response>) | undefined,
    /** 상세의 묶인 거래(membership=BOUND)와 제외한 거래(EXCLUDED). 서버 순서대로 둔다 */
    bound: [] as object[],
    excluded: [] as object[],
    /** 정해 두면 거래 목록 한 쪽에 이만큼만 주고 nextCursor를 붙인다 */
    pageSize: undefined as number | undefined,
    /** 받은 거래 목록 요청의 쿼리 */
    listQueries: [] as string[],
    /** 소속 바꾸기(PUT .../transactions/{id}/event)로 받은 거래 id와 본문 */
    changes: [] as { id: string; body: Record<string, unknown> }[],
    /** 정해 두면 소속 바꾸기에 그 응답을 준다. undefined를 돌려주면 아래 기본 응답이다. 응답을 늦추려면 Promise를 준다 */
    changeResponse: undefined as ((id: string, body: Record<string, unknown>) => Response | Promise<Response> | undefined) | undefined,
    /** 자동으로 되돌린 거래가 다시 속할 이벤트 */
    autoEvent: null as { id: string; name: string } | null,
    /** 거래 넣기 판의 기본 목록(GET .../candidates). 서버 순서(날짜 역순)대로 둔다 */
    candidates: [] as object[],
    /** 검색어마다 검색(GET /transactions/search)이 줄 거래 */
    found: {} as Record<string, object[]>,
    /** 받은 후보와 검색 요청의 경로와 쿼리 */
    pickQueries: [] as string[],
  }
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/events', ({ request, params }) => {
      events.requests.push(String(params.ledgerId))
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return events.response ? events.response() : HttpResponse.json({ items: events.items })
    }),
    http.post('/api/v1/ledgers/:ledgerId/events', async ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const body = (await request.json()) as Record<string, unknown>
      events.created.push(body)
      if (events.createResponse) return events.createResponse()
      const event = { id: `id-new-${events.created.length}`, ...body }
      events.items = [event, ...events.items]
      return HttpResponse.json(event, { status: 201 })
    }),
    http.put('/api/v1/ledgers/:ledgerId/events/:eventId', async ({ request, params }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const id = String(params.eventId)
      const body = (await request.json()) as Record<string, unknown>
      events.updated.push({ id, body })
      if (events.updateResponse) return events.updateResponse()
      const event = { id, ...body }
      events.items = events.items.map((item) => ((item as { id: string }).id === id ? event : item))
      return HttpResponse.json(event)
    }),
    http.get('/api/v1/ledgers/:ledgerId/events/:eventId', ({ request, params }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      if (events.detailResponse) return events.detailResponse()
      const event = events.items.find((item) => (item as { id: string }).id === params.eventId)
      const empty = event && { totalAmount: 0, days: 1, ...event, dailyAverage: 0, outOfPeriodCount: 0, categories: [] }
      const found = events.numbers[String(params.eventId)] ?? empty
      return found ? HttpResponse.json(found) : problem(404, 'NOT_FOUND')
    }),
    http.get('/api/v1/ledgers/:ledgerId/events/:eventId/transactions', ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const url = new URL(request.url)
      events.listQueries.push(url.search)
      const items = url.searchParams.get('membership') === 'EXCLUDED' ? events.excluded : events.bound
      const from = Number(url.searchParams.get('cursor') ?? 0)
      const size = events.pageSize ?? items.length
      const next = from + size < items.length ? String(from + size) : null
      return HttpResponse.json({ items: items.slice(from, from + size), nextCursor: next })
    }),
    http.get('/api/v1/ledgers/:ledgerId/events/:eventId/candidates', ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return pageOf(request, events.candidates)
    }),
    http.get('/api/v1/ledgers/:ledgerId/transactions/search', ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return pageOf(request, events.found[new URL(request.url).searchParams.get('q') ?? ''] ?? [])
    }),
    http.put('/api/v1/ledgers/:ledgerId/transactions/:transactionId/event', async ({ request, params }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const id = String(params.transactionId)
      const body = (await request.json()) as Record<string, unknown>
      events.changes.push({ id, body })
      const answered = events.changeResponse?.(id, body)
      if (answered) return answered
      const item = [...events.bound, ...events.excluded, ...events.candidates, ...Object.values(events.found).flat()].find((each) => (each as { id: string }).id === id) as
        | { version: number }
        | undefined
      if (!item) return problem(404, 'NOT_FOUND')
      const mode = body.eventMode
      const event = mode === 'EXCLUDED' ? null : mode === 'AUTO' ? events.autoEvent : { id: body.eventId, name: '넣은 이벤트' }
      return HttpResponse.json({ ...item, version: item.version + 1, eventMode: mode, event })
    }),
    http.delete('/api/v1/ledgers/:ledgerId/events/:eventId', ({ request, params }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      events.deleted.push(String(params.eventId))
      if (events.deleteResponse) return events.deleteResponse()
      events.items = events.items.filter((item) => (item as { id: string }).id !== params.eventId)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  /** pageSize만큼 자른 한 쪽. 커서는 다음 줄의 순번이다 */
  function pageOf(request: Request, items: object[]) {
    const url = new URL(request.url)
    events.pickQueries.push(`${url.pathname.split('/').at(-1)}${url.search}`)
    const from = Number(url.searchParams.get('cursor') ?? 0)
    const size = events.pageSize ?? items.length
    const next = from + size < items.length ? String(from + size) : null
    return HttpResponse.json({ items: items.slice(from, from + size), nextCursor: next })
  }
  return events
}

export type Events = ReturnType<typeof startEvents>
