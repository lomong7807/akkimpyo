import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountOf, accountsBody } from './support/accounts'
import { ledgerIdOf, meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { copyKeys, forgetUser } from './support/device'
import { untilOpened, untilUnshielded } from './support/dialog'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * 장부 전환기(B-02, 00-common 6.3, F-803)와 고른 장부의 기억(F-009). 장부 목록은 GET /api/v1/ledgers로 받고 기기에 남긴다.
 * 고른 장부는 사용자마다 기기에 장부 id만 남기고 로그아웃 때 내 정보 사본과 함께 지운다(architect #623).
 */

const server = startMockServer()
let backend: Backend

const HERE = ledgerIdOf('user-1')
const OTHER = '0e0e0e0e-0000-4000-8000-000000000002'
const TX = '0193a000-0000-7000-8000-000000000001'
const here = { id: HERE, name: '우리 장부', role: 'OWNER' }
const other = { id: OTHER, name: '데이트 장부', role: 'MEMBER' }
const count = { [HERE]: 3, [OTHER]: 2 }

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  answerLedgers(here, other)
  server.use(
    http.get('/api/v1/ledgers', () => {
      const { ledgers } = backend.meResponse ? { ledgers: [here, other] } : meOf('user-1')
      return HttpResponse.json({
        items: ledgers.map((ledger) => ({ ...ledger, memberCount: count[ledger.id] ?? 1, deletedAt: null, purgeAt: null })),
      })
    }),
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
  it('상단 바의 장부 이름을 누르면 내 장부를 권한과 구성원 수로 보이고, 지금 장부에 표시가 있다', async () => {
    const { user } = await openApp('/more')
    expect((await waitFor(() => switcher('우리 장부'))).getAttribute('aria-expanded')).toBe('false')
    await openPanel(user, () => switcher('우리 장부'))
    await waitFor(() => expect(within(panel()).getByText('소유자 · 3명')).toBeTruthy())
    expect(within(panel()).getByText('편집 가능 · 2명')).toBeTruthy()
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

  it('고른 장부를 기기에 기억해 다시 열면 그 장부로 열고, 로그아웃이 지우는 범위에 둔다(F-009)', async () => {
    const first = await openApp('/more')
    await openPanel(first.user, () => switcher('우리 장부'))
    await choose(first.user, /데이트 장부/)
    await waitFor(async () => expect(await copyKeys()).toContainEqual(['user-1', '', 'chosen']))
    expect(await copyKeys()).toContainEqual(['user-1', '', 'ledgers'])
    cleanup()
    await openApp('/more')
    await waitFor(() => expect(switcher('데이트 장부')).toBeTruthy())
    cleanup()
    await forgetUser('user-1')
    expect((await copyKeys()).filter(([userId]) => userId === 'user-1')).toEqual([])
  })

  it('기억한 장부에서 빠졌으면 가장 먼저 속한 장부로 연다', async () => {
    const first = await openApp('/more')
    await openPanel(first.user, () => switcher('우리 장부'))
    await choose(first.user, /데이트 장부/)
    await waitFor(async () => expect(await copyKeys()).toContainEqual(['user-1', '', 'chosen']))
    cleanup()
    answerLedgers(here)
    await openApp('/more')
    await waitFor(() => expect(switcher('우리 장부')).toBeTruthy())
  })

  it('목록을 받지 못하면(연결 끊김) 기기에 남긴 장부 목록으로 판을 보이고 장부도 바꾼다', async () => {
    const first = await openApp('/more')
    await openPanel(first.user, () => switcher('우리 장부'))
    await waitFor(() => within(panel()).getByText('편집 가능 · 2명'))
    await waitFor(async () => expect(await copyKeys()).toContainEqual(['user-1', '', 'ledgers']))
    cleanup()
    server.use(http.get('/api/v1/ledgers', () => HttpResponse.error()))
    const { user } = await openApp('/more')
    await openPanel(user, () => switcher('우리 장부'))
    await waitFor(() => within(panel()).getByText('편집 가능 · 2명'))
    await choose(user, /데이트 장부/)
    await waitFor(() => expect(switcher('데이트 장부')).toBeTruthy())
  })

  it('기기에 목록이 없으면 받는 동안 장부 줄 자리에 뼈대를 보인다', async () => {
    server.use(http.get('/api/v1/ledgers', () => new Promise<Response>(() => {})))
    const { user } = await openApp('/more')
    await openPanel(user, () => switcher('우리 장부'))
    await waitFor(() => expect(within(panel()).getByRole('status').textContent).toBe('불러오고 있어요.'))
    expect(within(panel()).queryByRole('button', { name: /데이트 장부/ })).toBeNull()
  })

  it('장부 줄 아래 구분선 뒤에 "장부 만들기"만 있고, 누르면 판을 닫고 장부 만들기(L-02)를 연다(designer #623)', async () => {
    const { user, router } = await openApp('/more')
    await openPanel(user, () => switcher('우리 장부'))
    await waitFor(() => row(/데이트 장부/))
    const buttons = within(panel()).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['우리 장부소유자 · 3명', '데이트 장부편집 가능 · 2명', '장부 만들기'])
    expect(within(panel()).getByRole('separator')).toBeTruthy()
    await user.click(buttons[2])
    expect(await screen.findByRole('heading', { name: '장부 만들기' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers/new')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '장부 바꾸기' })).toBeNull())
  })
})
