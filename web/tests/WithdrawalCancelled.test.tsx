import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startBackend, type Backend } from './support/backend'
import { startMockServer } from './support/mockServer'
import { addScreens, openApp } from './support/openApp'
import { recordDom } from './support/recordDom'
import { passTime } from './support/testClock'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

// 탈퇴 유예 중 로그인이 탈퇴를 취소했다고 알리는 토스트(A-02, F-019, #510). 서버 계약은 #505(PR #540)

vi.stubGlobal('scrollTo', vi.fn())

const server = startMockServer()
let backend: Backend

beforeEach(() => {
  backend = startBackend(server)
  // 홈은 폭에 따라 구역 순서를 바꾼다(useWideScreen, #526). jsdom에는 matchMedia가 없어 휴대폰 폭으로 흉내 낸다
  installMatchMedia(390)
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.restoreAllMocks()
})

const notice = '탈퇴 신청이 취소됐어요'
const secret = '로그인한 사람만 보는 내용'

const open = (path: string) => openApp(path, addScreens([{ path: '/secret', element: <main>{secret}</main> }]))
const home = () => screen.findByRole('heading', { level: 1, name: '홈' })

async function logIn(user: Awaited<ReturnType<typeof open>>['user']) {
  await user.type(await screen.findByLabelText('이메일'), 'name@example.com')
  await user.type(screen.getByLabelText('비밀번호'), 'pass1234')
  await user.click(screen.getByRole('button', { name: '로그인' }))
}

/** 응답이 다 오고 화면이 바뀔 만큼 기다린다. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

const toastShows = () => vi.waitFor(() => expect(toastRegion().textContent).toBe(notice))

/** 토스트가 사라질 때까지(4초) 시간을 보낸다. */
async function toastGone() {
  await passTime(5000)
  await vi.waitFor(() => expect(toastRegion().textContent).toBe(''))
}

describe('로그인이 탈퇴 유예를 취소했으면', () => {
  beforeEach(() => {
    backend.withdrawalCancelled = true
  })

  it('도착한 홈에서 "탈퇴 신청이 취소됐어요"를 토스트로 알린다', async () => {
    const { user } = await open('/login')
    await logIn(user)
    await home()
    await toastShows()
  })

  it('원래 가려던 화면으로 돌아가면 그 화면에서 알린다', async () => {
    const { router, user } = await open('/secret')
    await logIn(user)
    await screen.findByText(secret)
    expect(router.state.location.pathname).toBe('/secret')
    await toastShows()
  })

  it('알린 뒤 다른 화면에 갔다 뒤로 돌아오거나, 로그인 주소를 열어 홈으로 돌아와도 다시 알리지 않는다', async () => {
    const { router, user } = await open('/login')
    await logIn(user)
    await home()
    await toastShows()
    await toastGone()
    const dom = recordDom()
    await router.navigate('/secret')
    await screen.findByText(secret)
    await router.navigate(-1)
    await home()
    // 로그인한 채 /login을 열면 로그인한 화면의 문이 내려갔다가 /home으로 다시 선다
    await router.navigate('/login')
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    await home()
    await settle()
    expect(dom.sawText(notice)).toBe(false)
  })

  it('알린 뒤 새로고침하면 다시 알리지 않는다', async () => {
    const { user } = await open('/login')
    await logIn(user)
    await home()
    await toastShows()
    cleanup()
    const dom = recordDom()
    await open('/home')
    await home()
    await settle()
    expect(dom.sawText(notice)).toBe(false)
  })
})

it('로그인이 탈퇴를 취소하지 않았으면 알리지 않는다', async () => {
  const dom = recordDom()
  const { user } = await open('/login')
  await logIn(user)
  await home()
  await settle()
  expect(dom.sawText(notice)).toBe(false)
})
