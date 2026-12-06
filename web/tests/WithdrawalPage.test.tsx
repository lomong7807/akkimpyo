import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BAND_DELAY_MS } from '../src/features/connection/bandState'
import { delayed, ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { copyKeys, loginRecord, queueOf, seedLedgerCopy, seedPending } from './support/device'
import { untilOpened, untilUnshielded } from './support/dialog'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { passTime } from './support/testClock'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * M-05 회원 탈퇴(#509, P-104). 서버 계약은 #502·#506: GET /me/withdrawal 사전 검사(blockingLedgers, soloLedgers, lastDay),
 * POST /auth/withdrawal {password} → 200 {lastDay}. 400은 password의 REQUIRED·INCORRECT, 409는 다른 구성원이 있는 소유 장부다.
 * 성공하면 서버가 모든 로그인을 끊었으므로 로그아웃을 보내지 않고 기기 데이터만 지운다(F-016). 알림은 A-02 맨 위다.
 */

type Respond = () => Response | Promise<Response>
type Preview = { blockingLedgers: Ledger[]; soloLedgers: Ledger[]; lastDay: string }
type Ledger = { id: string; name: string; memberCount: number }

const LEDGER = ledgerIdOf('user-1')
const LAST_ACCOUNT = 'akkimpyo-last-account'
const NOW = Date.parse('2026-11-26T12:00:00+09:00')
const solo: Ledger = { id: LEDGER, name: '내 가계부', memberCount: 1 }
const shared: Ledger = { id: '1ed9e700-0000-4000-8000-000000000002', name: '우리집', memberCount: 3 }
const canApply: Preview = { blockingLedgers: [], soloLedgers: [solo], lastDay: '2026-12-26' }
const blocked: Preview = { blockingLedgers: [shared], soloLedgers: [solo], lastDay: '2026-12-26' }
const ended = '로그인이 풀렸어요. 다시 로그인해 주세요.'

const server = startMockServer()
let backend: Backend
let withdrawal: ReturnType<typeof startWithdrawal>

function startWithdrawal() {
  const state = {
    preview: canApply,
    previewResponse: undefined as Respond | undefined,
    response: undefined as Respond | undefined,
    previews: 0,
    requests: [] as { body: unknown; client: string | null }[],
  }
  server.use(
    http.get('/api/v1/me/withdrawal', ({ request }) => {
      state.previews += 1
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return state.previewResponse ? state.previewResponse() : HttpResponse.json(state.preview)
    }),
    http.post('/api/v1/auth/withdrawal', async ({ request }) => {
      state.requests.push({ body: await request.clone().json(), client: request.headers.get('X-Akkimpyo-Client') })
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      if (state.response) return state.response()
      backend.cookieUser = undefined
      backend.expireTokens()
      return HttpResponse.json({ lastDay: state.preview.lastDay })
    }),
  )
  return state
}

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  withdrawal = startWithdrawal()
  // 확인 창의 건수를 본다. 저절로 보내기가 대기열을 비우지 않게 서버가 받지 않는다
  server.use(http.post('/api/v1/ledgers/:ledgerId/transactions', () => problem(503, 'INTERNAL_ERROR')))
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(async () => {
  cleanup()
  await untilUnshielded()
  resetViewport()
  vi.unstubAllGlobals()
})

type Opened = Awaited<ReturnType<typeof openApp>>

const content = () => screen.getByRole('main')
const password = () => screen.getByLabelText<HTMLInputElement>('비밀번호')
const applyButton = () => screen.getAllByRole('button', { name: '탈퇴 신청' }).find((button) => !button.closest('dialog'))!
const dialog = () => screen.queryByRole('dialog', { name: '탈퇴를 신청할까요?' })
const inDialog = (name: string) => within(dialog()!).getAllByRole('button', { name }).at(-1)!
const itemsOf = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem').map((item) => item.textContent)
const blockedHeading = () => screen.findByRole('heading', { level: 2, name: '소유권을 넘기거나 장부를 삭제해야 탈퇴할 수 있어요.' })
const loginHeading = () => screen.findByRole('heading', { level: 1, name: '로그인' })
const path = ({ router }: Opened) => router.state.location.pathname

function errorOf(control: HTMLElement): string | undefined {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
  return ids.map((id) => document.getElementById(id)!).find((element) => element.querySelector('svg'))?.textContent
}

async function open(width = 390) {
  installMatchMedia(width)
  const opened = await openApp('/settings/withdrawal')
  await screen.findByLabelText('비밀번호')
  await act(async () => {})
  setViewportWidth(width)
  return opened
}

/** 비밀번호를 쓰고 (4)를 눌러 확인 창을 연다 */
async function ask({ user }: Opened, value = 'pass1234') {
  await user.type(password(), value)
  await user.click(applyButton())
  await untilOpened()
}

let made = 0
function pending() {
  made += 1
  const id = `0193a000-0000-7000-8000-${String(made).padStart(12, '0')}`
  const body = { id, type: 'EXPENSE' as const, occurredOn: '2026-11-26', occurredTime: null, accountId: 'a', categoryId: null, amount: 1000, payee: null, memo: null }
  return { userId: 'user-1', ledgerId: LEDGER, queuedAt: NOW, body }
}

describe('들어가는 길', () => {
  it('더보기 맨 아래 따로 떨어진 줄 "회원 탈퇴"(아이콘과 화살표)를 누르면 이 화면이고, 하단 탭은 더보기를 강조한다', async () => {
    installMatchMedia(390)
    const opened = await openApp('/more')
    const logout = await screen.findByRole('button', { name: '로그아웃' })
    const row = within(content()).getByRole('link', { name: '회원 탈퇴' })
    expect(logout.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.closest('ul')!.contains(logout)).toBe(false)
    expect(row.querySelectorAll('svg')).toHaveLength(2)
    await opened.user.click(row)
    await screen.findByLabelText('비밀번호')
    const bar = within(screen.getByRole('banner'))
    expect(bar.getByRole('heading', { level: 1, name: '회원 탈퇴' })).toBeTruthy()
    expect(bar.getByRole('button', { name: '뒤로' })).toBeTruthy()
    expect(path(opened)).toBe('/settings/withdrawal')
    const tabs = within(screen.getByRole('navigation', { name: '주 메뉴' })).getAllByRole('link')
    expect(tabs.filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent)).toEqual(['더보기'])
  })

  it('넓은 화면은 사이드바에 "회원 탈퇴"가 없고, "설정" → 설정 목록의 "회원 탈퇴"를 누르면 목록 옆 오른쪽 칸에 이 화면이다(#784)', async () => {
    installMatchMedia(1280)
    const opened = await openApp('/home')
    await screen.findByRole('link', { name: '설정', hidden: true })
    setViewportWidth(1280)
    const sidebar = within(screen.getByRole('navigation', { name: '주 메뉴' }))
    await opened.user.click(sidebar.getByRole('link', { name: '설정' }))
    expect(sidebar.queryByRole('link', { name: '회원 탈퇴' })).toBeNull()
    await opened.user.click(await within(content()).findByRole('link', { name: '회원 탈퇴' }))
    const pane = within(await screen.findByRole('region', { name: '회원 탈퇴' }))
    await pane.findByLabelText('비밀번호')
    setViewportWidth(1280)
    expect(path(opened)).toBe('/settings/withdrawal')
    expect(screen.getByRole('heading', { level: 1, name: '설정' })).toBeTruthy()
    expect(within(content()).getByRole('link', { name: '회원 탈퇴' }).getAttribute('aria-current')).toBe('page')
    const current = sidebar.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')
    expect(current.map((link) => link.textContent)).toEqual(['설정'])
    // 탈퇴 흐름은 그대로다: 들어오면 사전 검사를 한 번 묻는다
    expect(withdrawal.previews).toBe(1)
    expect(pane.getByRole('button', { name: '탈퇴 신청' })).toBeTruthy()
  })

  it('로그인하지 않았으면 로그인 화면으로 보내고, 로그인하면 이 화면으로 돌아오며 비밀번호 칸은 비어 있다', async () => {
    backend.cookieUser = undefined
    installMatchMedia(390)
    const opened = await openApp('/settings/withdrawal')
    await loginHeading()
    await opened.user.type(screen.getByLabelText('이메일'), 'name@example.com')
    await opened.user.type(screen.getByLabelText('비밀번호'), 'pass1234')
    await opened.user.click(screen.getByRole('button', { name: '로그인' }))
    await screen.findByRole('list', { name: '탈퇴하면' })
    expect(path(opened)).toBe('/settings/withdrawal')
    expect(password().value).toBe('')
  })

  it('지워진 계정처럼 서버가 401로 답하면 지금의 로그인 풀림 처리 그대로 로그인 화면에 알린다', async () => {
    installMatchMedia(390)
    const opened = await openApp('/more')
    await screen.findByRole('button', { name: '로그아웃' })
    backend.expireTokens()
    backend.cookieUser = undefined
    await opened.user.click(within(content()).getByRole('link', { name: '회원 탈퇴' }))
    await loginHeading()
    expect(screen.getByText(ended)).toBeTruthy()
  })
})

describe('사전 검사(들어올 때)', () => {
  it('탈퇴할 수 있으면 안내 5줄, 함께 삭제되는 장부, 비밀번호 칸과 위험 버튼 "탈퇴 신청"이다', async () => {
    await open()
    expect(itemsOf('탈퇴하면')).toEqual([
      '30일 뒤 계정이 영구 삭제돼요',
      '30일 안에 로그인하면 탈퇴가 취소돼요',
      '혼자 쓰는 장부는 함께 삭제돼요',
      '공유 장부에 적은 거래는 남고 이름은 "탈퇴한 사용자"로 보여요',
      '기다리는 동안 내가 만든 초대, 열람 링크, 문자 전송 주소는 쓸 수 없게 멈춰요',
    ])
    expect(itemsOf('함께 삭제되는 장부')).toEqual(['내 가계부'])
    expect(password().getAttribute('autocomplete')).toBe('current-password')
    expect(within(content()).getByText('본인 확인을 위해 비밀번호를 입력해 주세요')).toBeTruthy()
    expect(applyButton().className).toMatch(/danger/)
    expect(screen.queryByText(/소유권을 넘기거나/)).toBeNull()
  })

  it('혼자 쓰는 장부가 없으면 "함께 삭제되는 장부"가 없다', async () => {
    withdrawal.preview = { ...canApply, soloLedgers: [] }
    await open()
    expect(screen.queryByText('함께 삭제되는 장부')).toBeNull()
  })

  it('다른 구성원이 있는 소유 장부가 있으면 막힘 안내와 장부 줄(이름, 구성원 수)만 있고 비밀번호와 버튼이 없다', async () => {
    withdrawal.preview = blocked
    installMatchMedia(390)
    await openApp('/settings/withdrawal')
    await blockedHeading()
    expect(within(content()).getByText('다른 구성원이 있는 장부의 소유자예요.')).toBeTruthy()
    const rows = within(screen.getByRole('list', { name: '소유권을 넘기거나 장부를 삭제해야 탈퇴할 수 있어요.' })).getAllByRole('listitem')
    expect(rows.map((row) => [...row.children].map((part) => part.textContent))).toEqual([['우리집', '구성원 3명']])
    expect(rows[0].querySelector('a, button')).toBeNull()
    expect(screen.queryByLabelText('비밀번호')).toBeNull()
    expect(screen.queryByRole('button', { name: '탈퇴 신청' })).toBeNull()
  })

  it('받는 동안에는 비밀번호와 버튼이 없다', async () => {
    const answer = delayed()
    withdrawal.previewResponse = answer.respond
    installMatchMedia(390)
    await openApp('/settings/withdrawal')
    await answer.arrived
    await screen.findByRole('heading', { level: 1, name: '회원 탈퇴' })
    expect(screen.queryByLabelText('비밀번호')).toBeNull()
    expect(screen.queryByRole('button', { name: '탈퇴 신청' })).toBeNull()
    answer.answer(HttpResponse.json(canApply))
    await screen.findByLabelText('비밀번호')
  })

  it('서버 오류면 "불러오지 못했어요."와 "다시 시도"이고, 누르면 다시 받아 보인다', async () => {
    withdrawal.previewResponse = () => problem(500, 'INTERNAL_ERROR')
    installMatchMedia(390)
    const { user } = await openApp('/settings/withdrawal')
    await screen.findByText('불러오지 못했어요.')
    withdrawal.previewResponse = undefined
    await user.click(within(content()).getByRole('button', { name: '다시 시도' }))
    await screen.findByLabelText('비밀번호')
  })

  it('연결 오류면 버튼 없이 "연결되면 자동으로 불러올게요."다', async () => {
    withdrawal.previewResponse = () => HttpResponse.error()
    installMatchMedia(390)
    await openApp('/settings/withdrawal')
    expect(await screen.findByText('연결되면 자동으로 불러올게요.')).toBeTruthy()
    expect(within(content()).queryByRole('button')).toBeNull()
  })
})

describe('신청 전', () => {
  it('비밀번호가 비어 있으면 칸 아래 "비밀번호를 입력해 주세요"이고 확인 창을 열지 않는다', async () => {
    const { user } = await open()
    await user.click(applyButton())
    expect(errorOf(password())).toBe('비밀번호를 입력해 주세요')
    expect(document.activeElement).toBe(password())
    expect(dialog()).toBeNull()
    expect(withdrawal.requests).toEqual([])
  })

  it('확인 창: 제목, lastDay가 든 본문, "닫기"와 위험 버튼 "탈퇴 신청". "닫기"는 보내지 않는다', async () => {
    const opened = await open()
    await ask(opened)
    expect(within(dialog()!).getByText('12월 26일 (토)까지 로그인하면 탈퇴가 취소되고, 그 뒤 계정이 영구 삭제돼요.')).toBeTruthy()
    expect(inDialog('탈퇴 신청').className).toMatch(/danger/)
    expect(within(dialog()!).queryByText('연결되면 탈퇴를 신청할 수 있어요')).toBeNull()
    await opened.user.click(inDialog('닫기'))
    await waitFor(() => expect(dialog()).toBeNull())
    expect(withdrawal.requests).toEqual([])
    expect(password().value).toBe('pass1234')
  })

  it.each([
    ['서울 새해 첫날(UTC로는 아직 작년)', '2026-12-31T15:00:00Z', '2027-01-31', '1월 31일 (일)'],
    ['서울 작년 마지막 순간', '2026-12-31T14:59:59Z', '2027-01-30', '2027년 1월 30일'],
  ])('%s: 날짜는 서울의 오늘과 같은 해인지로 적는다', async (_, now, lastDay, shown) => {
    setDeviceClock(now)
    withdrawal.preview = { ...canApply, lastDay }
    const opened = await open()
    await ask(opened)
    expect(within(dialog()!).getByText(new RegExp(`^${shown.replace(/[()]/g, '\\$&')}까지 로그인하면 탈퇴가 취소되고, 그 뒤 계정이 영구 삭제돼요`))).toBeTruthy()
  })

  it('연결이 끊기면 띠가 보이고 (4)와 확인 창의 실행 버튼을 누를 수 없으며 창에 까닭이 있다', async () => {
    const opened = await open()
    await ask(opened)
    act(() => goOffline())
    expect(await within(dialog()!).findByText('연결되면 탈퇴를 신청할 수 있어요')).toBeTruthy()
    expect(inDialog('탈퇴 신청').getAttribute('aria-disabled')).toBe('true')
    await opened.user.click(inDialog('닫기'))
    await waitFor(() => expect(dialog()).toBeNull())
    // 띠는 연결이 끊기고 잠시 뒤에 나타난다(bandState)
    await passTime(BAND_DELAY_MS)
    expect(await screen.findByText('연결이 없어요. 새 거래 입력만 돼요.')).toBeTruthy()
    expect(applyButton().getAttribute('aria-disabled')).toBe('true')
  })
})

describe('신청하면', () => {
  it('보내지 않은 입력이 있으면 확인 창에 건수 줄이 더해지고, 성공하면 기기 데이터를 지우고 A-02에 lastDay를 알린다', async () => {
    await seedPending(pending())
    await seedPending(pending())
    await seedLedgerCopy('user-1', LEDGER, 'accounts', [], NOW)
    localStorage.setItem(LAST_ACCOUNT, JSON.stringify({ userId: 'user-1', ledgerId: LEDGER, accountId: 'x' }))
    const opened = await open()
    await ask(opened)
    expect(within(dialog()!).getByText(/보내지 않은 입력 2건은 이 기기에서 사라져요\.$/)).toBeTruthy()
    await opened.user.click(inDialog('탈퇴 신청'))
    await loginHeading()
    expect(withdrawal.requests).toEqual([{ body: { password: 'pass1234' }, client: 'web' }])
    expect(screen.getByText('탈퇴를 신청했어요. 12월 26일 (토)까지 로그인하면 취소돼요.')).toBeTruthy()
    expect(screen.queryByText(ended)).toBeNull()
    expect(path(opened)).toBe('/login')
    await waitFor(async () => expect(await queueOf()).toEqual([]))
    expect((await copyKeys()).filter(([owner]) => owner === 'user-1')).toEqual([])
    expect(await loginRecord()).toBeUndefined()
    expect(localStorage.getItem(LAST_ACCOUNT)).not.toBeNull()
    expect(screen.queryByLabelText<HTMLInputElement>('비밀번호')!.value).toBe('')
  })

  it('서버가 이미 모든 로그인을 끊었으므로 로그아웃을 보내지 않는다. 앱을 다시 열어도 보내지 않는다', async () => {
    const opened = await open()
    await ask(opened)
    await opened.user.click(inDialog('탈퇴 신청'))
    await loginHeading()
    cleanup()
    await openApp('/home')
    await loginHeading()
    await act(async () => {})
    expect(backend.requests.logout).toEqual([])
  })

  it('보내는 동안 실행 버튼은 처리 중이고 "닫기"는 누를 수 없다', async () => {
    const answer = delayed()
    withdrawal.response = answer.respond
    const opened = await open()
    await ask(opened)
    await opened.user.click(inDialog('탈퇴 신청'))
    await answer.arrived
    await waitFor(() => expect(inDialog('탈퇴 신청').getAttribute('aria-busy')).toBe('true'))
    expect(inDialog('닫기').getAttribute('aria-disabled')).toBe('true')
    answer.answer(HttpResponse.json({ lastDay: '2026-12-26' }))
    await loginHeading()
  })

  it('비밀번호가 맞지 않으면 창을 닫고 칸 아래 "비밀번호가 맞지 않아요"이며 값은 남고 로그인도 그대로다', async () => {
    withdrawal.response = () =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'password', code: 'INCORRECT', message: '개발자가 읽는 글' }] })
    const opened = await open()
    await ask(opened, 'wrong-pass')
    await opened.user.click(inDialog('탈퇴 신청'))
    await waitFor(() => expect(dialog()).toBeNull())
    expect(errorOf(password())).toBe('비밀번호가 맞지 않아요')
    expect(password().value).toBe('wrong-pass')
    expect(path(opened)).toBe('/settings/withdrawal')
  })

  it('그사이 다른 구성원이 있는 소유 장부가 생겼으면(409) 창을 닫고 막힘 안내를 보인다', async () => {
    withdrawal.response = () => {
      withdrawal.preview = blocked
      return problem(409, 'INVALID_STATE')
    }
    const opened = await open()
    await ask(opened)
    await opened.user.click(inDialog('탈퇴 신청'))
    await blockedHeading()
    expect(dialog()).toBeNull()
  })

  it.each([
    ['연결이 끊기면', () => HttpResponse.error(), '연결이 끊겨 탈퇴를 신청하지 못했어요. 연결되면 다시 시도해 주세요.'],
    ['서버 오류면', () => problem(500, 'INTERNAL_ERROR'), '문제가 생겨 탈퇴를 신청하지 못했어요. 잠시 후 다시 시도해 주세요.'],
  ])('%s 창 안에 실패 문구와 "다시 시도"이고 로그인은 그대로다', async (_, respond, text) => {
    withdrawal.response = respond
    const opened = await open()
    await ask(opened)
    await opened.user.click(inDialog('탈퇴 신청'))
    expect(await within(dialog()!).findByText(text)).toBeTruthy()
    expect(inDialog('다시 시도')).toBeTruthy()
    expect(path(opened)).toBe('/settings/withdrawal')
  })
})
