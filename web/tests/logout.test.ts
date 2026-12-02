import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { delayed, startBackend, type Backend } from './support/backend'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import {
  account,
  answerRegardlessOfAbort,
  credentials,
  errorOf,
  openSignedInTab,
  openTab,
  pass,
  settle,
  settleResent,
  starts,
  stopClock,
  type Tab,
} from './support/sessionTab'
import { createFakeLocks, createStuckLocks, installLocks, removeLocks, SESSION_LOCK } from './support/webLocks'

const server = startMockServer()
let backend: Backend
let locks: ReturnType<typeof createFakeLocks>

beforeEach(() => {
  localStorage.clear()
  backend = startBackend(server)
  locks = createFakeLocks()
  installLocks(locks)
})

afterEach(() => {
  removeLocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** 다른 탭이 세션 잠금을 쥐고 있다. 돌려받은 함수를 부르면 놓는다. */
function holdLock() {
  const released = Promise.withResolvers<void>()
  void locks.request(SESSION_LOCK, {}, () => released.promise)
  return released.resolve
}

const steal = () => locks.request(SESSION_LOCK, { steal: true }, async () => {})

/** 로그아웃이 서버에 닿지 않은 기기 */
async function leavePendingLogout(tab: Tab) {
  backend.logoutResponse = () => HttpResponse.error()
  tab.logout()
  await vi.waitFor(() => expect(backend.requests.logout).toHaveLength(1))
  await settle()
  backend.logoutResponse = undefined
  backend.requests.logout.length = 0
  return tab.pendingLogout()!
}

describe('로그아웃 요청', () => {
  it('전용 헤더만 붙이고 본문과 Authorization은 보내지 않는다. 쿠키로 인증한다', async () => {
    const tab = await openSignedInTab()
    tab.logout()
    await vi.waitFor(() => expect(backend.requests.logout).toHaveLength(1))
    const [request] = backend.requests.logout
    expect(request.method).toBe('POST')
    expect(request.headers.get('X-Akkimpyo-Client')).toBe('web')
    expect(request.headers.has('Authorization')).toBe(false)
    expect(request.headers.has('Content-Type')).toBe(false)
    expect(request.credentials).toBe('same-origin')
    expect(await request.text()).toBe('')
  })

  it('답을 기다리지 않고 access token을 바로 버린다', async () => {
    backend.logoutResponse = delayed().respond
    const tab = await openSignedInTab()
    const ended = vi.fn()
    tab.onSessionEnded(ended)
    tab.logout()
    expect(ended).toHaveBeenCalledExactlyOnceWith('logged-out')
    await errorOf(tab.request('/me'))
    expect(backend.requests.me).toEqual(['만료'])
  })

  it('잠금을 얻어 보낸다. 다른 탭의 갱신이나 로그인과 겹치지 않는다', async () => {
    const tab = await openSignedInTab()
    const release = holdLock()
    tab.logout()
    await settle()
    expect(backend.requests.logout).toHaveLength(0)
    expect(tab.pendingLogout()).toBeTruthy()
    release()
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    expect(backend.requests.logout).toHaveLength(1)
  })

  it('204를 받으면 대기가 없어지고 값은 남는다', async () => {
    const tab = await openSignedInTab()
    tab.logout()
    const value = tab.logoutValue()
    expect(tab.pendingLogout()).toBe(value)
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    expect(tab.logoutValue()).toBe(value)
  })

  it('잠금 기능이 없는 브라우저에서도 보낸다', async () => {
    removeLocks()
    const tab = await openSignedInTab()
    tab.logout()
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    expect(backend.requests.logout).toHaveLength(1)
  })

  it.each<[string, () => Response]>([
    ['401', () => problem(401, 'UNAUTHENTICATED')],
    ['403', () => problem(403, 'ORIGIN_NOT_ALLOWED')],
    ['404', () => problem(404, 'NOT_FOUND')],
    ['429', () => problem(429, 'TOO_MANY_REQUESTS')],
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['502', () => new HttpResponse('<html>', { status: 502 })],
    ['연결 오류', () => HttpResponse.error()],
    ['본문 없는 200', () => new HttpResponse(null, { status: 200 })],
    ['JSON 200', () => HttpResponse.json({})],
    ['다른 주소로 보내는 302', () => new HttpResponse(null, { status: 302, headers: { Location: '/login' } })],
  ])('%s이면 실패다. 대기가 남고 다시 보내지 않으며 이 기기는 로그아웃돼 있다', async (_, respond) => {
    const tab = await openSignedInTab()
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    backend.logoutResponse = respond
    tab.logout()
    await vi.waitFor(() => expect(backend.requests.logout).toHaveLength(1))
    await settle()
    expect(backend.requests.logout).toHaveLength(1)
    expect(tab.pendingLogout()).toBe(tab.logoutValue())
    expect(await tab.restoreSession()).toBe(false)
    expect(backend.requests.refresh).toHaveLength(0)
    expect(unhandled).not.toHaveBeenCalled()
    process.off('unhandledRejection', unhandled)
  })

  it('5초 동안 답이 없으면 끊고 실패로 본다. 저절로 다시 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    const late = delayed()
    backend.logoutResponse = late.respond
    stopClock()
    tab.logout()
    await late.arrived
    await pass(4_999)
    expect(backend.requests.logout[0].signal.aborted).toBe(false)
    await pass(1)
    expect(backend.requests.logout[0].signal.aborted).toBe(true)
    await pass(60_000)
    expect(backend.requests.logout).toHaveLength(1)
    expect(tab.pendingLogout()).toBeTruthy()
  })

  it('실패한 뒤 잠금을 놓는다', async () => {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    let granted = false
    await locks.request(SESSION_LOCK, {}, async () => {
      granted = true
    })
    expect(granted).toBe(true)
  })

  it('앞 로그아웃의 204가 뒤 로그아웃의 대기를 없애지 않는다', async () => {
    const tab = await openSignedInTab()
    const slow = delayed()
    backend.logoutResponse = slow.respond
    tab.logout()
    await slow.arrived
    const other = await openTab()
    const second = other.recordLogout()
    slow.answer(new HttpResponse(null, { status: 204 }))
    await settle()
    expect(tab.pendingLogout()).toBe(second)
  })

  it('기다리는 사이 새 로그아웃이 생기면 앞의 것은 보내지 않는다', async () => {
    const [tab, other] = [await openSignedInTab(), await openSignedInTab()]
    const release = holdLock()
    tab.logout()
    other.logout()
    release()
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    await settle()
    expect(backend.requests.logout).toHaveLength(1)
  })
})

/* 새 로그인은 대기를 먼저 보내 끝낸다(#568). 그 뒤에 줄을 선 다시 보내기가 새 로그인의 쿠키를 끝내지 않는다. */
describe.each(starts)('기다리던 로그아웃은 새 로그인 뒤에 나가지 않는다: $name', (start) => {
  it.each([
    ['같은 탭', async (tab: Tab) => tab],
    ['다른 탭', async () => openTab()],
  ])('%s', async (_, tabOf) => {
    const tab = await openSignedInTab()
    const value = await leavePendingLogout(tab)
    const starting = await tabOf(tab)
    start.requests(backend).length = 0
    const release = holdLock()
    const started = start.send(starting)
    // 새 로그인 뒤에 줄을 선 로그아웃
    starting.resendLogout()
    tab.resendLogout()
    await settle()
    expect(start.requests(backend)).toHaveLength(0)
    release()
    await started
    // 새 로그인이 먼저 보낸 것 하나뿐이다
    expect(backend.requests.logout).toHaveLength(1)
    await settleResent()
    expect(start.requests(backend)).toHaveLength(1)
    expect(backend.requests.logout).toHaveLength(1)
    expect(tab.pendingLogout()).toBeUndefined()
    expect(tab.logoutValue()).toBe(value)
    await starting.request('/me')
    expect(backend.requests.me).toEqual([start.user])
  })
})

describe('탭을 바로 닫아도 요청이 나가게 하는 것(keepalive)은', () => {
  /** 부른 뒤부터 보낸 요청의 경로와 keepalive */
  function watchKeepalive() {
    const fetch = vi.spyOn(globalThis, 'fetch')
    return () => fetch.mock.calls.map(([path, init]) => [String(path).replace('/api/v1', ''), init?.keepalive === true])
  }

  it('사용자가 누른 로그아웃에만 준다', async () => {
    const sent = watchKeepalive()
    const tab = await openSignedInTab()
    backend.expireTokens()
    await tab.request('/me')
    await tab.signup(account)
    tab.logout()
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    expect(sent()).toEqual([
      ['/auth/login', false],
      ['/me', false],
      ['/auth/refresh', false],
      ['/me', false],
      ['/auth/signup', false],
      ['/auth/logout', true],
    ])
  })

  it('다시 보내는 로그아웃에는 주지 않는다', async () => {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    const sent = watchKeepalive()
    tab.resendLogout()
    await settleResent()
    expect(sent()).toEqual([['/auth/logout', false]])
  })
})

describe('다른 프로세스의 탭이 쓴 표시가 잠금보다 늦게 보여도', () => {
  /** 다음 잠금을 얻은 직후 `ms` 동안 이 탭에는 `snapshot`의 표시가 그대로 보인다. */
  function showStaleMarksAfterNextLock(ms: number, snapshot: Record<string, string> = { ...localStorage }) {
    installLocks({
      request: (name, options, callback) =>
        locks.request(name, options, () => {
          const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => snapshot[key] ?? null)
          setTimeout(() => read.mockRestore(), ms)
          return callback()
        }),
    })
  }

  /**
   * 다른 탭의 로그인이 잠금을 쥔 동안 다시 보내기가 줄을 섰다. 그 로그인은 대기를 먼저 보내 끝냈지만(#568), 다시 보내기의 탭에는
   * 끝내기 전의 표시가 보여 대기를 본다.
   */
  async function resendBehindLogin() {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    const stale: Record<string, string> = { ...localStorage }
    const login = delayed()
    backend.loginResponse = login.respond
    const other = await openTab()
    const signedIn = other.login(credentials)
    await login.arrived
    showStaleMarksAfterNextLock(20, stale)
    const waiting = await openTab()
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => stale[key] ?? null)
    waiting.resendLogout()
    read.mockRestore()
    login.answer(backend.issue('user-1'))
    await signedIn
    return { other }
  }

  it('다시 보내는 로그아웃은 다른 탭이 방금 한 로그인을 끝내지 않는다', async () => {
    const { other } = await resendBehindLogin()
    await settleResent()
    // 로그인이 먼저 보낸 것 하나뿐이다
    expect(backend.requests.logout).toHaveLength(1)
    expect(other.pendingLogout()).toBeUndefined()
    await other.request('/me')
    expect(backend.requests.me).toEqual(['user-1'])
  })
})

describe('다시 보내는 로그아웃이 표시를 읽기까지 기다리는 동안', () => {
  it('잠금을 빼앗기면 보내지 않고 대기를 남긴다', async () => {
    const tab = await openSignedInTab()
    const value = await leavePendingLogout(tab)
    tab.resendLogout()
    await steal()
    await settleResent()
    expect(backend.requests.logout).toHaveLength(0)
    expect(tab.pendingLogout()).toBe(value)
  })

  it('로그인은 그 잠금이 끝난 뒤에 나가고, 로그아웃은 그보다 먼저 끝난다', async () => {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    tab.resendLogout()
    await tab.login(credentials)
    expect(backend.requests.logout).toHaveLength(1)
    await tab.request('/me')
    expect(backend.requests.me).toEqual(['user-1'])
  })
})

it('사용자가 누른 로그아웃은 잠금을 얻으면 기다리지 않고 보낸다', async () => {
  const tab = await openSignedInTab()
  stopClock()
  tab.logout()
  await pass(0)
  expect(backend.requests.logout).toHaveLength(1)
})

describe('닿지 못한 로그아웃을 다시 보내기', () => {
  it('대기가 없으면 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    tab.resendLogout()
    await settleResent()
    expect(backend.requests.logout).toHaveLength(0)
  })

  it('보내서 204를 받으면 대기가 없어진다', async () => {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    const opened = await openTab()
    opened.resendLogout()
    await vi.waitFor(() => expect(opened.pendingLogout()).toBeUndefined())
    expect(backend.requests.logout).toHaveLength(1)
    expect(backend.requests.logout[0].headers.has('Authorization')).toBe(false)
  })

  it('실패하면 되풀이하지 않고 대기가 남는다', async () => {
    const tab = await openSignedInTab()
    const value = await leavePendingLogout(tab)
    backend.logoutResponse = () => problem(500, 'INTERNAL_ERROR')
    tab.resendLogout()
    await settleResent()
    expect(backend.requests.logout).toHaveLength(1)
    expect(tab.pendingLogout()).toBe(value)
  })

  it('함께 불러도 한 번만 보내고, 끝난 뒤에는 다시 보낼 수 있다', async () => {
    const tab = await openSignedInTab()
    await leavePendingLogout(tab)
    backend.logoutResponse = () => problem(500, 'INTERNAL_ERROR')
    tab.resendLogout()
    tab.resendLogout()
    await settleResent()
    expect(backend.requests.logout).toHaveLength(1)
    tab.resendLogout()
    await settleResent()
    expect(backend.requests.logout).toHaveLength(2)
  })

  it('탭 여러 개가 함께 보내도 하나가 끝나면 나머지는 보내지 않는다', async () => {
    await leavePendingLogout(await openSignedInTab())
    const tabs = [await openTab(), await openTab(), await openTab()]
    tabs.forEach((tab) => tab.resendLogout())
    await vi.waitFor(() => expect(tabs[0].pendingLogout()).toBeUndefined())
    await settleResent()
    expect(backend.requests.logout).toHaveLength(1)
  })
})

/*
 * 연결 없이 로그아웃한 기기는 다음 연결 때 다른 요청보다 먼저 서버의 토큰을 폐기한다(P-106, F-016, #568).
 * 새 로그인은 쿠키를 바꾸므로 그 앞에서 폐기를 끝낸다. 로그아웃의 답(쿠키 지움)이 새 로그인의 쿠키보다 늦게 오면 새 로그인이 지워진다.
 */
describe.each(starts)('로그아웃 대기가 있는 기기의 $name', (start) => {
  /** 지난번에 연결 없이 로그아웃했고 서버에는 그 로그인이 남았다 */
  async function openPendingTab() {
    const tab = await openTab()
    backend.cookieUser = 'user-1'
    return { tab, value: tab.recordLogout() }
  }

  it('로그아웃을 먼저 보내 답을 받은 뒤에 보낸다. 새 로그인의 쿠키는 남는다', async () => {
    const { tab } = await openPendingTab()
    const revoke = delayed()
    backend.logoutResponse = revoke.respond
    const started = start.send(tab)
    await revoke.arrived
    await settle()
    expect(start.requests(backend)).toHaveLength(0)
    backend.cookieUser = undefined
    revoke.answer(new Response(null, { status: 204 }))
    await started
    expect(backend.requests.logout).toHaveLength(1)
    expect(start.requests(backend)).toHaveLength(1)
    expect(tab.pendingLogout()).toBeUndefined()
    expect(backend.cookieUser).toBe(start.user)
    await tab.request('/me')
    expect(backend.requests.me).toEqual([start.user])
  })

  it.each<[string, () => Response, string]>([
    ['연결 오류', () => HttpResponse.error(), 'connection'],
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), 'server'],
  ])('로그아웃이 실패하면(%s) 보내지 않고 그 오류로 끝난다. 대기가 남는다', async (_, respond, kind) => {
    const { tab, value } = await openPendingTab()
    backend.logoutResponse = respond
    expect(await errorOf(start.send(tab))).toMatchObject({ name: 'ApiError', kind })
    expect(start.requests(backend)).toHaveLength(0)
    expect(tab.pendingLogout()).toBe(value)
    expect(tab.currentUserId()).toBeUndefined()
  })

  it('다시 하면 로그아웃부터 다시 보내고 들어간다', async () => {
    const { tab } = await openPendingTab()
    backend.logoutResponse = () => problem(500, 'INTERNAL_ERROR')
    await errorOf(start.send(tab))
    backend.logoutResponse = undefined
    await start.send(tab)
    expect(backend.requests.logout).toHaveLength(2)
    expect(start.requests(backend)).toHaveLength(1)
    expect(tab.pendingLogout()).toBeUndefined()
    expect(tab.currentUserId()).toBe(start.user)
  })

  it('로그아웃을 보내는 동안 잠금을 빼앗기면 보내지 않고, 늦게 온 204로 대기를 없애지 않는다', async () => {
    const { tab, value } = await openPendingTab()
    const answer = answerRegardlessOfAbort('/auth/logout')
    const error = errorOf(start.send(tab))
    const signal = await answer.arrived
    await steal()
    expect(await error).toMatchObject({ name: 'ApiError', kind: 'timeout' })
    expect(signal.aborted).toBe(true)
    answer.with(new Response(null, { status: 204 }))
    await settle()
    expect(start.requests(backend)).toHaveLength(0)
    expect(tab.pendingLogout()).toBe(value)
  })

  it('대기가 없으면 로그아웃을 보내지 않는다', async () => {
    const tab = await openTab()
    await start.send(tab)
    expect(backend.requests.logout).toHaveLength(0)
  })

  it('잠금을 기다리는 동안 다른 탭이 새로 로그아웃하면 그 대기는 보내지 않고 남긴다. 그 탭이 로그인 뒤에 보낸다', async () => {
    const { tab } = await openPendingTab()
    const release = holdLock()
    const error = errorOf(start.send(tab))
    const other = await openTab()
    const value = other.recordLogout()
    release()
    expect(await error).toMatchObject({ name: 'ApiError', kind: 'timeout' })
    expect(backend.requests.logout).toHaveLength(0)
    expect(tab.pendingLogout()).toBe(value)
  })
})

describe('잠금을 15초 동안 얻지 못하면', () => {
  it('사용자가 누른 로그아웃은 잠금을 빼앗아 보낸다', async () => {
    const tab = await openSignedInTab()
    const stuck = createStuckLocks()
    installLocks(stuck)
    const frozenTabLost = errorOf(stuck.frozenTab)
    stopClock()
    tab.logout()
    await pass(14_999)
    expect(backend.requests.logout).toHaveLength(0)
    await pass(1)
    expect(await frozenTabLost).toMatchObject({ name: 'AbortError' })
    expect(backend.requests.logout).toHaveLength(1)
    expect(tab.pendingLogout()).toBeUndefined()
  })

  it('빼앗은 뒤에도 대기가 자기 값이 아니면 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    installLocks(createStuckLocks())
    stopClock()
    tab.logout()
    await pass(14_000)
    tab.settleLogout(tab.logoutValue())
    await pass(2_000)
    expect(backend.requests.logout).toHaveLength(0)
  })

  it('다시 보내는 로그아웃은 빼앗지 않고 대기를 남긴다', async () => {
    const tab = await openSignedInTab()
    const value = await leavePendingLogout(tab)
    const stuck = createStuckLocks()
    installLocks(stuck)
    const lost = vi.fn()
    stuck.frozenTab.catch(lost)
    stopClock()
    tab.resendLogout()
    await pass(60_000)
    expect(lost).not.toHaveBeenCalled()
    expect(backend.requests.logout).toHaveLength(0)
    expect(tab.pendingLogout()).toBe(value)
  })
})

describe('로그아웃이 잠금을 빼앗기면', () => {
  it('요청을 끊고, 늦게 온 204로 대기를 없애지 않는다', async () => {
    const tab = await openSignedInTab()
    const answer = answerRegardlessOfAbort('/auth/logout')
    tab.logout()
    const signal = await answer.arrived
    await steal()
    await settle()
    expect(signal.aborted).toBe(true)
    answer.with(new Response(null, { status: 204 }))
    await settle()
    expect(tab.pendingLogout()).toBe(tab.logoutValue())
  })
})

describe('https가 아닌 주소(개발 때의 LAN 주소)에서도', () => {
  // 브라우저는 안전한 주소에서만 crypto.randomUUID와 Web Locks를 준다
  beforeEach(() => {
    removeLocks()
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    expect('randomUUID' in crypto).toBe(false)
  })

  it('로그인하고 로그아웃한다', async () => {
    const tab = await openSignedInTab()
    await tab.request('/me')
    expect(backend.requests.me).toEqual(['user-1'])
    const ended = vi.fn()
    tab.onSessionEnded(ended)
    tab.logout()
    expect(ended).toHaveBeenCalledExactlyOnceWith('logged-out')
    await vi.waitFor(() => expect(tab.pendingLogout()).toBeUndefined())
    expect(backend.requests.logout).toHaveLength(1)
  })

  it('다른 탭이 그 로그아웃을 안다', async () => {
    const [tab, other] = [await openSignedInTab(), await openSignedInTab()]
    const ended = vi.fn()
    other.onSessionEnded(ended)
    tab.logout()
    other.noticeLogout()
    expect(ended).toHaveBeenCalledExactlyOnceWith('logged-out')
  })
})

describe('저장소를 쓸 수 없어도', () => {
  it.each<[string, () => void]>([
    [
      '막힘',
      () =>
        vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
          throw new DOMException('막힘', 'SecurityError')
        }),
    ],
    [
      '가득 참',
      () =>
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('가득 참', 'QuotaExceededError')
        }),
    ],
  ])('%s: 이 탭은 로그아웃되고 요청을 보낸다. 닿지 못하면 이 탭은 되찾지 않는다', async (_, block) => {
    block()
    const tab = await openSignedInTab()
    const ended = vi.fn()
    tab.onSessionEnded(ended)
    backend.logoutResponse = () => HttpResponse.error()
    tab.logout()
    expect(ended).toHaveBeenCalledExactlyOnceWith('logged-out')
    await vi.waitFor(() => expect(backend.requests.logout).toHaveLength(1))
    await settle()
    expect(await tab.restoreSession()).toBe(false)
    expect(backend.requests.refresh).toHaveLength(0)
    await errorOf(tab.request('/me'))
    expect(backend.requests.me).toEqual(['만료'])
  })
})
