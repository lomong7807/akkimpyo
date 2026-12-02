import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { startMockServer } from './support/mockServer'

/*
 * 가짜 서버(tests/support/mockServer.ts)는 테스트마다 따로다(8절 6). 앞 테스트가 끝까지 답하지 않은 요청이 다음 테스트의
 * `unanswered()`에 남으면, 순서를 섞었을 때 그 수가 0이 되기를 기다리는 테스트가 실패한다(#272, 시드 7에서 TransactionSave
 * '다음 입력은 새 id다'). 묶음의 첫 테스트가 그 요청을 남기고 둘째 테스트가 그 뒤를 본다. 그래서 묶음 안의 순서를 섞지 않는다.
 */

const server = startMockServer()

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
