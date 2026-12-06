import { http, HttpResponse } from 'msw'
import { describe, expect, it, onTestFailed, vi } from 'vitest'
import { startMockServer } from './support/mockServer'

/*
 * 가짜 서버(tests/support/mockServer.ts)는 테스트마다 따로다(8절 6). 앞 테스트가 끝까지 답하지 않은 요청이 다음 테스트의
 * `unanswered()`에 남으면, 순서를 섞었을 때 그 수가 0이 되기를 기다리는 테스트가 실패한다(#272, 시드 7에서 TransactionSave
 * '다음 입력은 새 id다'). 묶음의 첫 테스트가 그 요청을 남기고 둘째 테스트가 그 뒤를 본다. 그래서 묶음 안의 순서를 섞지 않는다.
 */

const server = startMockServer()

/** it.fails로 둔 테스트가 낸 오류. 바라던 까닭으로 실패했는지 다음 테스트가 본다 */
let errors: string[] = []

function keepErrors() {
  errors = []
  onTestFailed(({ task }) => {
    errors = (task.result?.errors ?? []).map(({ message }) => message)
  })
}

describe('답하지 않은 요청은 그 테스트에서 끝난다(#272)', { shuffle: false }, () => {
  it('답하지 않는 요청을 남긴다', async () => {
    server.use(http.get('/api/never', () => new Promise<never>(() => {})))
    void fetch(new URL('/api/never', location.origin))
    await vi.waitFor(() => expect(server.unanswered()).toBe(1))
  })

  it('다음 테스트는 앞 테스트의 요청을 세지 않는다', () => {
    expect(server.unanswered()).toBe(0)
  })
})

describe('핸들러 없는 요청은 실패로 답하고, 보낸 테스트를 실패시킨다(#713)', { shuffle: false }, () => {
  const SENDER = '핸들러 없는 요청은 실패로 답하고, 보낸 테스트를 실패시킨다(#713) > 핸들러 없는 요청을 보낸다'
  let failure: unknown
  let printed: unknown[][] = []

  it.fails('핸들러 없는 요청을 보낸다', async () => {
    keepErrors()
    // msw가 콘솔에 남기는 오류는 받아서 본다. 테스트 로그에 그 문구가 남지 않게 한다
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      failure = await fetch(new URL('/api/missing?month=2026-11', location.origin)).then(
        () => undefined,
        (error: unknown) => error,
      )
    } finally {
      printed = consoleError.mock.calls
      consoleError.mockRestore()
    }
  })

  it('요청은 실제 네트워크로 나가지 않고 실패했고, 보낸 테스트가 그 요청을 담아 실패했다', () => {
    // 실제 네트워크로 나갔으면 접속 실패(ECONNREFUSED)가 까닭으로 온다. 가짜 서버가 끊으면 msw의 'error' 전략이 까닭이다
    expect(String((failure as Error | undefined)?.cause)).toContain('"error" strategy')
    expect(printed).toEqual([[expect.stringContaining('intercepted a request without a matching request handler')]])
    expect(errors).toEqual([
      `핸들러 없는 요청을 보냈다: GET /api/missing?month=2026-11 (${SENDER}). 핸들러를 더하고, 실패가 뜻이면 HttpResponse.error() 등으로 답한다`,
    ])
  })

  it('다음 테스트는 앞 테스트의 요청으로 실패하지 않는다', async () => {
    server.use(http.get('/api/ok', () => new Response(null, { status: 204 })))
    expect((await fetch(new URL('/api/ok', location.origin))).status).toBe(204)
  })
})

describe('테스트가 끝난 뒤 앱이 보내는 요청은 다음 테스트의 핸들러와 기록에 닿지 않는다(#757)', { shuffle: false }, () => {
  const FIRST = '테스트가 끝난 뒤 앱이 보내는 요청은 다음 테스트의 핸들러와 기록에 닿지 않는다(#757) > 끝난 뒤에 요청을 보낼 일을 남긴다'
  /** 각 테스트의 핸들러가 받은 요청 */
  const seen = { first: [] as string[], next: [] as string[] }
  /** 화면에서 빠진 앱이 기다리던 일(동적 import 등). 다음 테스트가 끝낸다 */
  let release: () => void = () => {}
  let late: Promise<string[]> = Promise.resolve([])

  it('끝난 뒤에 요청을 보낼 일을 남긴다', () => {
    server.use(
      http.get('/api/late', ({ request }) => {
        seen.first.push(new URL(request.url).search)
        return HttpResponse.text('앞 테스트')
      }),
    )
    // 홈의 최근 한 달처럼, 기다리던 것이 끝나면 요청을 보낸다. 이 테스트에 핸들러가 없는 요청도 하나 보낸다
    const waiting = new Promise<void>((resolve) => (release = resolve))
    late = waiting.then(() =>
      Promise.all(
        ['/api/late?n=1', '/api/late-missing'].map((path) =>
          fetch(new URL(path, location.origin)).then(
            (response) => response.text(),
            () => '실패',
          ),
        ),
      ),
    )
  })

  // 앞 테스트에 핸들러가 없는 늦은 요청은 이 테스트가 끝날 때 앞 테스트의 이름으로 알린다. 그래서 이 테스트가 실패한다
  it.fails('다음 테스트가 핸들러를 넣은 뒤 앞 테스트의 앱이 요청을 보낸다', async () => {
    keepErrors()
    const handler = ({ request }: { request: Request }) => {
      seen.next.push(new URL(request.url).pathname)
      return HttpResponse.text('다음 테스트')
    }
    server.use(http.get('/api/late', handler), http.get('/api/late-missing', handler))
    release()
    expect(await late).toEqual(['앞 테스트', '실패'])
    // 앞 테스트의 요청은 이 테스트가 기다리는 요청 수에 들지 않는다
    expect(server.unanswered()).toBe(0)
  })

  it('늦은 요청은 앞 테스트의 핸들러가 받았고, 핸들러 없는 늦은 요청은 앞 테스트의 이름으로 알렸다', () => {
    expect(seen).toEqual({ first: ['?n=1'], next: [] })
    expect(errors).toEqual([
      `핸들러 없는 요청을 보냈다: GET /api/late-missing (${FIRST}). 핸들러를 더하고, 실패가 뜻이면 HttpResponse.error() 등으로 답한다`,
    ])
  })
})
