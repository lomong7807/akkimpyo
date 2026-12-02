import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountOf, accountsBody } from './support/accounts'
import { ledgerIdOf, meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { untilOpened, untilUnshielded } from './support/dialog'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * 장부 전환기(B-02, 00-common 6.3, F-803).
 */

const server = startMockServer()
let backend: Backend

const HERE = ledgerIdOf('user-1')
const OTHER = '0e0e0e0e-0000-4000-8000-000000000002'
const TX = '0193a000-0000-7000-8000-000000000001'
const here = { id: HERE, name: '우리 장부', role: 'OWNER' }
const other = { id: OTHER, name: '데이트 장부', role: 'MEMBER' }

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  answerLedgers(here, other)
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/accounts', ({ params }) =>
      accountsBody(accountOf(params.ledgerId === HERE ? '우리 통장' : '데이트 통장', 'BANK', 1000)),
    ),
  )
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

function answerLedgers(...ledgers: { id: string; name: string; role: string }[]) {
  backend.meResponse = () => HttpResponse.json({ ...meOf('user-1'), ledgers })
}

const switcher = (name: string) => within(screen.getByRole('banner')).getByRole('button', { name: `장부 바꾸기, 지금 ${name}` })
const panel = () => screen.getByRole('dialog', { name: '장부 바꾸기' })
const row = (name: RegExp) => within(panel()).getByRole('button', { name })
const sidebar = () => screen.getByRole('navigation', { name: '주 메뉴' }).parentElement!

/** 판을 열고 다 열릴 때까지 기다린다. 따로 싣는 화면이 틀을 바꿔 그리면 버튼도 새로 그려지므로 그때마다 다시 찾는다 */
async function openPanel(user: { click: (element: Element) => Promise<void> }, button: () => HTMLElement) {
  await waitFor(async () => {
    if (button().getAttribute('aria-expanded') !== 'true') await user.click(button())
    expect(document.querySelector('dialog[open]')).not.toBeNull()
  })
  await untilOpened()
}

/** 판에서 장부를 고르고 닫힌 뒤의 덮개를 걷는다 */
async function choose(user: { click: (element: Element) => Promise<void> }, name: RegExp) {
  await user.click(await waitFor(() => row(name)))
  await untilUnshielded()
}

const wideSwitcher = (name: string) => within(sidebar()).getByRole('button', { name: `장부 바꾸기, 지금 ${name}` })

describe('장부 전환기(B-02)', () => {
  it('상단 바의 장부 이름을 누르면 내 장부를 권한과 함께 보이고, 지금 장부에 표시가 있다', async () => {
    const { user } = await openApp('/more')
    expect((await waitFor(() => switcher('우리 장부'))).getAttribute('aria-expanded')).toBe('false')
    await openPanel(user, () => switcher('우리 장부'))
    await waitFor(() => expect(within(panel()).getByText('소유자')).toBeTruthy())
    expect(within(panel()).getByText('편집 가능')).toBeTruthy()
    expect(row(/우리 장부/).getAttribute('aria-current')).toBe('true')
    expect(row(/데이트 장부/).getAttribute('aria-current')).toBeNull()
    expect(switcher('우리 장부').getAttribute('aria-expanded')).toBe('true')
    // 전환기는 이름을 줄이므로 판에서는 전체 이름을 줄을 바꿔 보인다(6.3 (1))
    const name = getComputedStyle(within(row(/우리 장부/)).getByText('우리 장부'))
    expect([name.whiteSpace, name.overflowWrap]).toEqual(['', 'anywhere'])
  })

  it('넓은 화면은 사이드바 맨 위에 있고, 고르면 판을 닫고 같은 화면을 그 장부로 다시 불러오며 화면 읽기에 알린다', async () => {
    installMatchMedia(1280)
    const { user, router } = await openApp('/accounts')
    await screen.findByText('우리 통장')
    setViewportWidth(1280)
    await openPanel(user, () => wideSwitcher('우리 장부'))
    await choose(user, /데이트 장부/)
    await screen.findByText('데이트 통장')
    expect(wideSwitcher('데이트 장부')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: '장부 바꾸기' })).toBeNull()
    expect(screen.getByText('데이트 장부 장부로 바꿨어요').getAttribute('role')).toBe('status')
    expect(router.state.location.pathname).toBe('/accounts')
  })

  it('항목 화면이었으면 바꾼 뒤 지금 탭의 첫 화면으로 간다', async () => {
    installMatchMedia(1280)
    server.use(http.get('/api/v1/ledgers/:ledgerId/transactions/:id', () => problem(404, 'NOT_FOUND')))
    const { user, router } = await openApp(`/transactions/${TX}`)
    await screen.findByRole('navigation', { name: '주 메뉴' })
    setViewportWidth(1280)
    await openPanel(user, () => wideSwitcher('우리 장부'))
    await choose(user, /데이트 장부/)
    await waitFor(() => expect(router.state.location.pathname).toBe('/transactions'))
    await waitFor(() => expect(wideSwitcher('데이트 장부')).toBeTruthy())
  })
})
