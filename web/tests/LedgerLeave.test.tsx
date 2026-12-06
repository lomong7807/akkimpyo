import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { seedPending } from './support/device'
import { untilOpened } from './support/dialog'
import { watchDownloads } from './support/download'
import { noTransactions, startExports } from './support/exports'
import { startInvites } from './support/invites'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * L-04 장부 설정의 구성원 줄(3), 장부 나가기(7), 소유자가 나갈 수 없는 이유(8), 나가기 확인 창(11)(12)(14)(#624, F-808, F-809).
 * 창 안의 보내지 않은 입력 줄(12)과 "나가기 전에 엑셀로 내보내기"(13)도 여기서 본다.
 */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers

const HERE = ledgerIdOf('user-1')
const DATE = otherLedgerId(1)
const WORK = otherLedgerId(2)

beforeEach(() => {
  setDeviceClock('2026-12-02T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  ledgers = startLedgers(server, backend)
  ledgers.items = [
    { id: HERE, name: '우리 장부', role: 'OWNER', memberCount: 2 },
    { id: DATE, name: '데이트 장부', role: 'OWNER', memberCount: 2 },
    { id: WORK, name: '회사 동기', role: 'VIEWER', memberCount: 6 },
  ]
  // 소유자의 장부 설정은 초대 목록을 받는다. 초대는 없다
  startInvites(server, backend)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const LAST = '마지막 장부는 나갈 수 없어요. 다른 장부를 만들거나 참여한 뒤 나갈 수 있어요.'
const leaveButton = () => screen.queryByRole('button', { name: '장부 나가기' })
const dialog = () => screen.getByRole('dialog', { name: "'회사 동기'에서 나갈까요?" })

async function open(id = WORK) {
  const opened = await openApp(`/ledgers/${id}`)
  await screen.findByRole('heading', { name: '장부 설정' })
  await screen.findByRole('link', { name: /^구성원\s*\d+명/ })
  return opened
}

async function openDialog(id = WORK) {
  const opened = await open(id)
  await opened.user.click(leaveButton()!)
  await untilOpened()
  return opened
}

describe('L-04 (3) 구성원 줄', () => {
  it.each([
    ['편집 가능·보기 전용', WORK, '6명'],
    ['소유자', DATE, '2명'],
  ])('%s에게 "구성원"과 오른쪽 인원이 보이고 그 장부의 구성원 목록(L-05)으로 간다', async (_, id, count) => {
    await open(id)
    const link = screen.getByRole('link', { name: /^구성원\s*\d+명/ })
    expect(link.textContent).toContain(count)
    expect(link.getAttribute('href')).toBe(`/ledgers/${id}/members`)
  })
})

describe('L-04 (7)(8) 장부 나가기와 나갈 수 없는 이유', () => {
  it('편집 가능·보기 전용에게는 "장부 나가기"가 있고 소유자에게는 없다', async () => {
    await open(WORK)
    expect(leaveButton()).not.toBeNull()
    cleanup()
    await open(DATE)
    expect(leaveButton()).toBeNull()
  })

  it('내 마지막 장부이면 버튼 대신 보조 글자다(P-307)', async () => {
    ledgers.items = [{ id: WORK, name: '회사 동기', role: 'VIEWER', memberCount: 6 }]
    await open(WORK)
    expect(screen.getByText(LAST)).toBeTruthy()
    expect(leaveButton()).toBeNull()
  })

  it('소유자는 다른 구성원이 있으면 소유권을 넘긴 뒤 나갈 수 있다고 하고 구성원 목록으로 가는 줄이 있다', async () => {
    await open(DATE)
    expect(screen.getByText('소유권을 넘긴 뒤 나갈 수 있어요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '구성원 목록' }).getAttribute('href')).toBe(`/ledgers/${DATE}/members`)
  })

  it.each([
    ['다른 장부가 있으면 삭제를 권한다', false, '혼자 쓰는 장부는 나갈 수 없어요. 그만 쓰려면 장부를 삭제해 주세요.'],
    ['마지막 장부이면 뒤 문장이 없다', true, '혼자 쓰는 장부는 나갈 수 없어요'],
  ])('혼자 쓰는 장부의 소유자: %s(P-306)', async (_, last, text) => {
    ledgers.items = [{ id: DATE, name: '데이트 장부', role: 'OWNER', memberCount: 1 }, ...(last ? [] : ledgers.items.slice(2))]
    await open(DATE)
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '구성원 목록' })).toBeNull()
  })

  it('연결이 없으면 "장부 나가기"가 비활성이다', async () => {
    await open(WORK)
    act(() => goOffline())
    await waitFor(() => expect(leaveButton()!.hasAttribute('disabled') || leaveButton()!.getAttribute('aria-disabled') === 'true').toBe(true))
  })
})

describe('L-04 (11)(12)(14) 나가기 확인 창', () => {
  it('제목, 안내, 닫기와 위험 버튼 "나가기"이고 첫 초점은 닫기다', async () => {
    await openDialog()
    expect(dialog().textContent).toContain('내가 적은 거래는 장부에 남아요. 나가면 이 장부를 볼 수 없어요.')
    expect(dialog().textContent).not.toContain('보내지 않은 입력')
    expect(within(dialog()).getByRole('button', { name: '나가기' })).toBeTruthy()
    await waitFor(() => expect(document.activeElement?.textContent).toBe('닫기'))
  })

  it('나가면 홈으로 가고 토스트를 띄우며 목록에서 그 장부가 빠진다', async () => {
    const { user, router } = await openDialog()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(ledgers.left).toEqual([WORK])
    await waitFor(() => expect(toastRegion().textContent).toContain("'회사 동기'에서 나왔어요"))
  })

  it('지금 장부에서 나가면 이 기기에서 고른 다른 장부로 바꾼다', async () => {
    installMatchMedia(1280)
    ledgers.items = [ledgers.items[2], ledgers.items[0], ledgers.items[1]]
    const { user, router } = await open()
    setViewportWidth(1280)
    await screen.findByRole('button', { name: '장부 바꾸기, 지금 회사 동기' })
    await user.click(leaveButton()!)
    await untilOpened()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    await screen.findByRole('button', { name: '장부 바꾸기, 지금 우리 장부' })
  })

  it.each([
    ['그사이 소유권을 넘겨받았으면', 'OWNER_MUST_TRANSFER', '소유자는 바로 나갈 수 없어요. 소유권을 넘긴 뒤 나갈 수 있어요.'],
    ['그사이 이 장부가 마지막이 됐으면', 'LAST_LEDGER', LAST],
  ])('%s 창의 버튼 위에 알리고 "나가기"를 숨기며, 닫으면 다시 불러온다', async (_, code, text) => {
    ledgers.leaveResponse = () => problem(409, code)
    const { user } = await openDialog()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(within(dialog()).getByText(text)).toBeTruthy())
    expect(within(dialog()).queryByRole('button', { name: '나가기' })).toBeNull()
    expect(within(dialog()).queryByRole('button', { name: '다시 시도' })).toBeNull()
    const before = ledgers.listRequests
    await user.click(within(dialog()).getAllByRole('button', { name: '닫기' }).find((b) => b.textContent === '닫기')!)
    await waitFor(() => expect(ledgers.listRequests).toBeGreaterThan(before))
  })

  it('서버 오류면 창에 문구와 "다시 시도"를 보인다', async () => {
    ledgers.leaveResponse = () => HttpResponse.json({}, { status: 500 })
    const { user } = await openDialog()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(dialog().textContent).toContain('문제가 생겨 나가지 못했어요. 잠시 후 다시 시도해 주세요.'))
    expect(within(dialog()).getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })

  it('지금 장부가 아닌 장부에서 그사이 내보내졌으면(403 NO_LONGER_MEMBER) 창을 닫고 그 자리에 "이 장부를 볼 수 없어요."와 "장부 목록으로"다(#711)', async () => {
    ledgers.leaveResponse = () => {
      ledgers.items = ledgers.items.filter(({ id }) => id !== WORK)
      return problem(403, 'NO_LONGER_MEMBER')
    }
    const { user, router } = await openDialog()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    expect(await screen.findByText('이 장부를 볼 수 없어요.')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '이 장부를 볼 수 없어요.' })))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.textContent).not.toContain('나가지 못했어요')
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
    expect(screen.queryByRole('button', { name: '다른 장부로 가기' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '장부 목록으로' }))
    expect(await screen.findByRole('button', { name: /우리 장부/ })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers')
    expect(screen.queryByRole('button', { name: /회사 동기/ })).toBeNull()
  })

  it('지금 장부에서 그사이 내보내졌으면 창을 닫고 다른 화면처럼 앱 전체의 N-02다(#711)', async () => {
    ledgers.items = [ledgers.items[2], ledgers.items[0], ledgers.items[1]]
    ledgers.leaveResponse = () => problem(403, 'NO_LONGER_MEMBER')
    const { user } = await openDialog()
    await user.click(within(dialog()).getByRole('button', { name: '나가기' }))
    expect(await screen.findByRole('button', { name: '다른 장부로 가기' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.textContent).not.toContain('나가지 못했어요')
  })

  it('창이 열린 채 연결이 끊기면 "나가기"와 (13)이 비활성이고 각각 그 위에 이유를 보인다', async () => {
    await openDialog()
    act(() => goOffline())
    await waitFor(() => expect(dialog().textContent).toContain('연결되면 나갈 수 있어요'))
    expect(dialog().textContent).toContain('연결되면 내려받을 수 있어요')
    expect(exportButton().getAttribute('aria-disabled') === 'true' || exportButton().hasAttribute('disabled')).toBe(true)
  })

  it('이 기기에 이 장부의 보내지 않은 입력이 있으면 그 건수를 한 줄 덧붙인다(F-808)', async () => {
    ledgers.items[2] = { ...ledgers.items[2], role: 'MEMBER' }
    // 저절로 보내기가 쌓인 입력을 지우지 않게 서버가 받지 않는다
    server.use(http.post('/api/v1/ledgers/:ledgerId/transactions', () => problem(503, 'INTERNAL_ERROR')))
    for (const [n, ledgerId] of [[1, WORK], [2, WORK], [3, HERE]] as const) {
      await seedPending({
        userId: 'user-1',
        ledgerId,
        queuedAt: Date.parse('2026-12-02T11:00:00+09:00'),
        body: { id: `01900000-0000-7000-8000-00000000000${n}`, type: 'EXPENSE', occurredOn: '2026-12-02', occurredTime: '08:00', accountId: HERE, categoryId: null, amount: 1000, payee: '점심', memo: null },
      })
    }
    await openDialog()
    await waitFor(() => expect(dialog().textContent).toContain('이 기기에서 보내지 않은 입력 2건은 보낼 수 없게 돼요.'))
  })
})

const exportButton = () => within(dialog()).getByRole('button', { name: '나가기 전에 엑셀로 내보내기' })

describe('L-04 (13) 나가기 전에 엑셀로 내보내기', () => {
  it('K-01을 열지 않고 이 장부의 전체 기간 엑셀을 바로 내려받고, 창은 남은 채 버튼 아래에 알린다', async () => {
    const exports = startExports(server, backend)
    const downloads = watchDownloads()
    const { user } = await openDialog()
    await user.click(exportButton())
    await waitFor(() => expect(within(dialog()).getByText('파일을 내려받았어요')).toBeTruthy())
    expect(exports.requests.map(({ ledgerId, query }) => [ledgerId, query])).toEqual([[WORK, { format: 'xlsx' }]])
    expect(downloads.saved).toHaveLength(1)
    expect(within(dialog()).getByRole('button', { name: '나가기' })).toBeTruthy()
  })

  it('거래가 없으면 "내보낼 거래가 없어요"다', async () => {
    const exports = startExports(server, backend)
    exports.response = noTransactions
    const { user } = await openDialog()
    await user.click(exportButton())
    await waitFor(() => expect(within(dialog()).getByText('내보낼 거래가 없어요')).toBeTruthy())
  })

  it('서버 오류면 버튼 바로 위에 문구와 "다시 시도"를 보이고, 다시 시도하면 다시 받는다', async () => {
    const exports = startExports(server, backend)
    exports.response = () => HttpResponse.json({}, { status: 500 })
    const { user } = await openDialog()
    await user.click(exportButton())
    await waitFor(() => expect(dialog().textContent).toContain('문제가 생겨 내려받지 못했어요. 잠시 후 다시 시도해 주세요.'))
    exports.response = undefined
    await user.click(within(dialog()).getByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(within(dialog()).getByText('파일을 내려받았어요')).toBeTruthy())
    expect(exports.requests).toHaveLength(2)
  })
})
