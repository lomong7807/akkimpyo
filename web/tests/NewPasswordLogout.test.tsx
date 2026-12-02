import { cleanup, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { loadDeviceHelpers, loginRecord, queueOf, seedPending } from './support/device'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia } from './support/viewport'

/*
 * 새 비밀번호 설정(A-06)이 성공하면 이 기기도 로그아웃한다(P-107, #563). 로그아웃과 같은 길로 확인 창 없이 하되, 보내지 않은
 * 입력은 지우지 않는다(00-common 4.1 쓰던 중 로그인이 풀린 경우).
 */

vi.stubGlobal('scrollTo', vi.fn())

const server = startMockServer()
let backend: Backend

beforeEach(() => {
  backend = startBackend(server)
  // 로그인한 채 "로그인"을 누르면 홈으로 간다. 홈은 폭에 따라 구역 순서를 바꾸므로 휴대폰 폭으로 흉내 낸다(useWideScreen)
  installMatchMedia(390)
  server.use(
    http.post('/api/v1/auth/password-reset/check', () => new HttpResponse(null, { status: 204 })),
    http.post('/api/v1/auth/password-reset/confirm', () => new HttpResponse(null, { status: 204 })),
  )
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
})

/** 메일 링크의 주소. 링크 값은 가짜다 */
const LINK = '/password-reset/new#token=fake-link-value-for-test'
const changed = '비밀번호를 바꿨어요. 모든 기기에서 로그아웃됐어요. 새 비밀번호로 다시 로그인해 주세요.'
const ended = '로그인이 풀렸어요. 다시 로그인해 주세요.'

type Opened = Awaited<ReturnType<typeof openApp>>
const addressOf = ({ router }: Opened) => router.state.location.pathname
const loginHeading = () => screen.findByRole('heading', { level: 1, name: '로그인' })

/** 메일 링크를 새 탭으로 연다. 로그인한 기기면 이 탭이 로그인 상태를 되찾아 기기에 로그인 기록이 남은 뒤에 돌려준다 */
async function openLink({ signedIn }: { signedIn: boolean }) {
  await loadDeviceHelpers()
  backend.cookieUser = signedIn ? 'user-1' : undefined
  const opened = await openApp(LINK)
  if (signedIn) await waitFor(async () => expect(await loginRecord()).toBeDefined())
  return opened
}

async function changePassword({ user }: Opened) {
  await user.click(await screen.findByLabelText('새 비밀번호'))
  await user.paste('pass1234')
  await user.click(screen.getByLabelText('새 비밀번호 확인'))
  await user.paste('pass1234')
  await user.click(screen.getByRole('button', { name: '비밀번호 바꾸기' }))
  await screen.findByText(changed)
}

async function pressLogin({ user }: Opened) {
  await user.click(screen.getByRole('link', { name: '로그인' }))
  await loginHeading()
}

/** user-1이 이 기기에 남긴 보내지 않은 입력 */
const pendingInput = {
  userId: 'user-1',
  ledgerId: ledgerIdOf('user-1'),
  queuedAt: Date.parse('2026-12-01T12:00:00+09:00'),
  body: {
    id: '0193a000-0000-7000-8000-000000000001',
    type: 'EXPENSE' as const,
    occurredOn: '2026-12-01',
    occurredTime: null,
    accountId: 'user-1-account',
    categoryId: null,
    amount: 5000,
    payee: '보내지 않은 입력',
    memo: null,
  },
}

describe('로그인한 기기에서 새 비밀번호를 설정하면(A-06, #563)', () => {
  it('"로그인"을 누르면 알림 없이 로그인 화면(A-02)이다', async () => {
    const opened = await openLink({ signedIn: true })
    await changePassword(opened)
    await pressLogin(opened)
    expect(addressOf(opened)).toBe('/login')
    expect(screen.queryByText(ended)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('로그아웃처럼 서버에 로그아웃을 보내고 로그인 기록을 지운다. 다시 열어도 로그인 화면이다', async () => {
    const opened = await openLink({ signedIn: true })
    await changePassword(opened)
    await waitFor(() => expect(backend.requests.logout).toHaveLength(1))
    expect(await loginRecord()).toBeUndefined()

    // 가짜 서버는 재설정으로 쿠키를 끝내지 않는다. 이 기기가 다른 계정으로 로그인해 있던 때와 같다
    cleanup()
    const reopened = await openApp('/home')
    await loginHeading()
    expect(addressOf(reopened)).toBe('/login')
  })

  it('보내지 않은 입력은 지우지 않는다(00-common 4.1)', async () => {
    await loadDeviceHelpers()
    await seedPending(pendingInput)
    const opened = await openLink({ signedIn: true })
    await changePassword(opened)
    await waitFor(() => expect(backend.requests.logout).toHaveLength(1))
    await pressLogin(opened)
    expect((await queueOf('user-1')).map(({ id }) => id)).toEqual([pendingInput.body.id])
  })

  it('로그아웃이 서버에 닿지 않으면 로그아웃처럼 대기를 남긴다. 다시 열면 갱신하지 않고 로그아웃부터 다시 보낸다(#568)', async () => {
    const opened = await openLink({ signedIn: true })
    backend.logoutResponse = () => problem(500, 'INTERNAL_ERROR')
    await changePassword(opened)
    await pressLogin(opened)
    await waitFor(() => expect(backend.requests.logout).toHaveLength(1))

    cleanup()
    backend.logoutResponse = undefined
    backend.requests.refresh.length = 0
    const reopened = await openApp('/home')
    await loginHeading()
    expect(addressOf(reopened)).toBe('/login')
    await waitFor(() => expect(backend.requests.logout).toHaveLength(2))
    expect(backend.requests.refresh).toHaveLength(0)
    expect(backend.cookieUser).toBeUndefined()
  })
})

describe('로그인하지 않은 기기에서 새 비밀번호를 설정하면(A-06)', () => {
  it('결과 문구를 보이고 "로그인"을 누르면 알림 없이 로그인 화면(A-02)이다', async () => {
    const opened = await openLink({ signedIn: false })
    await changePassword(opened)
    await pressLogin(opened)
    expect(addressOf(opened)).toBe('/login')
    expect(screen.queryByText(ended)).toBeNull()
  })
})
