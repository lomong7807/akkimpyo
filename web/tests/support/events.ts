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
    http.delete('/api/v1/ledgers/:ledgerId/events/:eventId', ({ request, params }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      events.deleted.push(String(params.eventId))
      if (events.deleteResponse) return events.deleteResponse()
      events.items = events.items.filter((item) => (item as { id: string }).id !== params.eventId)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return events
}

export type Events = ReturnType<typeof startEvents>
