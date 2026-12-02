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
  }
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/events', ({ request, params }) => {
      events.requests.push(String(params.ledgerId))
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return events.response ? events.response() : HttpResponse.json({ items: events.items })
    }),
  )
  return events
}

export type Events = ReturnType<typeof startEvents>
