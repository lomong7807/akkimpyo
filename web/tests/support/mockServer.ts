import { setupServer } from 'msw/node'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { afterAll, beforeAll, beforeEach, expect } from 'vitest'

/** 보낸 요청에 붙여, 가짜 서버가 그 요청의 핸들러를 고른 때를 알아본다. 핸들러에 닿기 전에 뗀다. */
const DISPATCH_HEADER = 'x-test-dispatch'

/** 보낸 요청이 핸들러를 고르기를 기다리는 한도(ms). 보통은 기다리지 않거나 몇 ms다. */
const DISPATCH_LIMIT_MS = 2_000

/** 우리 프록시와 서버가 모든 응답에 싣는 헤더(ADR 005 결정 7). 앱은 이것이 있는 응답을 받아야 연결이 있다고 본다(#234) */
const REQUEST_ID = 'X-Request-Id'

/**
 * 핸들러가 이 헤더를 달면 우리 서버를 거치지 않은 응답(포털 페이지 등)으로 보고 X-Request-Id를 붙이지 않는다. 앱에는 닿기 전에 뗀다.
 * 응답이 원래 X-Request-Id를 실었으면 그대로 둔다.
 */
export const NOT_OUR_SERVER = 'x-test-not-our-server'

/** 실제 서버처럼 X-Request-Id를 붙인다(qa #289). 붙이지 않을 응답은 NOT_OUR_SERVER로 고른다 */
function asOurServer(response: Response): Response {
  const headers = new Headers(response.headers)
  if (headers.has(NOT_OUR_SERVER)) headers.delete(NOT_OUR_SERVER)
  else if (headers.has(REQUEST_ID)) return response
  else headers.set(REQUEST_ID, 'req-test')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * 테스트 안의 가짜 서버. 준비하지 않은 요청은 실패로 본다. 응답에는 실제 서버처럼 X-Request-Id를 붙인다(NOT_OUR_SERVER로 뺀다).
 * 브라우저가 연결이 없다고 하는 동안(goOffline, startOffline)은 실제 브라우저처럼 모든 요청이 응답 없이 실패한다.
 *
 * 테스트가 끝나면 그 테스트의 핸들러를 비우는데, 그 전에 그 테스트에서 보낸 요청이 모두 핸들러를 고를 때까지 기다린다.
 * msw는 진짜 fetch(undici)를 소켓에서 가로채므로 fetch를 부른 뒤 핸들러를 고르기까지 실제 I/O를 몇 번 거친다. 그사이 다음
 * 테스트가 시작해 핸들러를 넣으면, 화면에서 빠진 앞 테스트의 앱이 끝 무렵 보낸 요청이 다음 테스트의 핸들러에 닿아 그 테스트의
 * 요청 기록에 섞인다(#260, 부하에서 WelcomeEntry '판단에 받은 계좌 목록을 안내가 다시 받지 않는다'). 응답은 기다리지 않는다.
 */
export function startMockServer() {
  const server = setupServer()
  /** 보냈지만 아직 핸들러를 고르지 않은 요청 */
  const undispatched = new Set<string>()
  /** 핸들러가 응답을 만들 때까지 끝나지 않은 요청(msw의 요청 번호) */
  const unanswered = new Set<string>()
  let sent = 0

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' })
    // 핸들러는 이 알림 바로 앞에 정해진다(msw의 요청 처리 순서)
    server.events.on('request:start', ({ request, requestId }) => {
      unanswered.add(requestId)
      const id = request.headers.get(DISPATCH_HEADER)
      if (id === null) return
      undispatched.delete(id)
      request.headers.delete(DISPATCH_HEADER)
    })
    const intercepted = globalThis.fetch
    globalThis.fetch = (input, init) => {
      // 브라우저가 연결이 없다고 하면(tests/support/connection) 실제 브라우저처럼 어떤 요청도 서버에 닿지 않는다
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      const id = String((sent += 1))
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      headers.set(DISPATCH_HEADER, id)
      undispatched.add(id)
      const response = intercepted(input, { ...init, headers })
      const done = () => void undispatched.delete(id)
      response.then(done, done)
      return response.then(asOurServer)
    }
  })

  // 테스트의 afterEach(화면 정리, 시계 정리)가 다 끝난 뒤에 비운다. 정리하며 보낸 요청도 그 테스트의 핸들러가 받는다
  beforeEach(({ onTestFinished }) =>
    onTestFinished(async () => {
      const started = performance.now()
      while (undispatched.size > 0) {
        if (performance.now() - started > DISPATCH_LIMIT_MS) {
          throw new Error(
            `보낸 요청 ${undispatched.size}개가 ${DISPATCH_LIMIT_MS}ms 안에 가짜 서버에 닿지 않았다: ${expect.getState().currentTestName}`,
          )
        }
        await nextTurn()
      }
      server.resetHandlers()
      // 끝까지 답하지 않는 요청(delayed를 답하지 않고 끝낸 테스트)을 다음 테스트가 세지 않게 한다. 순서를 섞으면 드러난다(#272)
      unanswered.clear()
    }),
  )
  for (const end of ['response:mocked', 'response:bypass', 'request:unhandled'] as const) {
    server.events.on(end, ({ requestId }) => void unanswered.delete(requestId))
  }
  server.events.on('unhandledException', ({ requestId }) => void unanswered.delete(requestId))
  afterAll(() => server.close())
  /** 보냈지만 핸들러를 고르지 못했거나 응답을 만들지 않은 요청 중 이 테스트에서 보낸 것의 수. 앞 동작이 시작한 요청이 다 끝났는지 볼 때 쓴다 */
  return Object.assign(server, { unanswered: () => undispatched.size + unanswered.size })
}
