import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountOf, accountsBody, startAccounts, type Accounts } from './support/accounts'
import { ledgerIdOf, meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport } from './support/viewport'

/*
 * 권한 경계(#622). 보기 전용에게는 쓰기 버튼을 숨기고(1.3, P-301), 서버가 403 FORBIDDEN이나 NO_LONGER_MEMBER로 거부하면
 * 지금 화면 대신 접근 권한 없음(N-02, F-906)을 보인다. 그 밖의 403은 N-02가 아니다.
 */

const server = startMockServer()
let backend: Backend
let accounts: Accounts

const HERE = ledgerIdOf('user-1')
const OTHER = '0e0e0e0e-0000-4000-8000-000000000002'
/** 거래 id(UUID v7). 모양이 틀린 id는 요청 없이 찾을 수 없음이다 */
const TX = '0193a000-0000-7000-8000-000000000001'
const ledgerGone = '이 장부를 볼 수 없어요.'
const actionDenied = '이 동작을 할 권한이 없어요.'

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  accounts = startAccounts(server, backend)
  accounts.items = [accountOf('비상금', 'BANK', 1000000)]
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

/** 내 정보가 주는 장부. 앞의 것이 지금 장부다 */
function answerLedgers(...ledgers: { id: string; name: string; role: string }[]) {
  backend.meResponse = () => HttpResponse.json({ ...meOf('user-1'), ledgers })
}

const here = (role: string) => ({ id: HERE, name: '우리 장부', role })
const other = { id: OTHER, name: '데이트 장부', role: 'OWNER' }

const heading = (name: string) => screen.queryByRole('heading', { level: 1, name })
const tabBar = () => screen.queryByRole('navigation', { name: '주 메뉴' })

describe('보기 전용의 쓰기 버튼(1.3)', () => {
  it('계좌 목록에 "추가"가 없고 계좌 줄은 수정으로 가지 않는다(G-01)', async () => {
    answerLedgers(here('VIEWER'))
    await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    expect(screen.queryByRole('link', { name: '추가' })).toBeNull()
    expect(screen.queryByRole('link', { name: /비상금/ })).toBeNull()
    expect(screen.getByText('비상금')).toBeTruthy()
  })

  it('계좌가 없으면 버튼 없이 "아직 계좌가 없어요"만 보인다(G-01 데이터 없음)', async () => {
    answerLedgers(here('VIEWER'))
    accounts.items = []
    await openApp('/accounts')
    await screen.findByText('아직 계좌가 없어요')
    expect(screen.queryByRole('link', { name: '계좌 추가' })).toBeNull()
    expect(screen.queryByRole('link', { name: '추가' })).toBeNull()
  })

  it('넓은 화면에서 고를 수 없는 계좌의 오른쪽 칸 안내가 없다(G-01 넓은 화면, designer #669)', async () => {
    installMatchMedia(1280)
    answerLedgers(here('VIEWER'))
    await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    expect(screen.queryByText('계좌를 고르면 여기에 자세히 보여요')).toBeNull()
  })

  it('편집 가능은 넓은 화면에 오른쪽 칸 안내가 그대로다', async () => {
    installMatchMedia(1280)
    answerLedgers(here('MEMBER'))
    await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    expect(screen.getByText('계좌를 고르면 여기에 자세히 보여요')).toBeTruthy()
  })

  it('편집 가능은 "추가"와 수정으로 가는 줄이 있다', async () => {
    answerLedgers(here('MEMBER'))
    await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    expect(screen.getByRole('link', { name: '추가' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /비상금.*수정/ })).toBeTruthy()
  })

  it.each([
    ['거래 입력(D-04)', '/transactions/new'],
    ['거래 수정(D-04)', `/transactions/${TX}/edit`],
    ['계좌 추가(G-02)', '/accounts/new'],
    ['계좌 수정(G-02)', '/accounts/id-비상금/edit'],
    ['고쳐서 보내기(D-04 (33))', `/pending/${TX}/edit`],
  ])('주소로 연 %s은 입력 칸 없이 N-02이고 하단 탭이 보인다. "돌아가기"는 이전 기록이 없어 홈이다', async (_, path) => {
    answerLedgers(here('VIEWER'))
    const { user, router } = await openApp(path)
    await waitFor(() => expect(heading(actionDenied)).not.toBeNull())
    expect(screen.getByText('권한이 바뀌었을 수 있어요. 필요하면 장부 소유자에게 요청해 주세요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(tabBar()).not.toBeNull()
    // 보기 전용이므로 하단 탭에 거래 입력 칸이 없다(F-102)
    expect(screen.queryByRole('link', { name: '거래 입력' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '돌아가기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    await screen.findByRole('heading', { level: 1, name: '홈' })
    expect(heading(actionDenied)).toBeNull()
  })
})

describe('권한이 모자란 동작(403 FORBIDDEN)', () => {
  it('저장이 거부되면 N-02이고 내 정보를 다시 받는다. "돌아가기"는 이전 화면을 새 권한으로 보인다(N-02 (4))', async () => {
    // 앱 안에서 쌓은 방문 기록이 있다(useGoBack). 테스트의 라우터는 메모리 기록이라 브라우저 기록의 순번을 직접 둔다
    window.history.replaceState({ idx: 1 }, '')
    answerLedgers(here('MEMBER'))
    const { user, router } = await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    await user.click(screen.getByRole('link', { name: '추가' }))
    await user.click(await screen.findByLabelText('이름'))
    await user.paste('급여통장')
    await user.click(screen.getByLabelText('시작 잔액'))
    await user.keyboard('350000')
    // 그사이 보기 전용이 됐다
    answerLedgers(here('VIEWER'))
    accounts.addResponse = () => problem(403, 'FORBIDDEN')
    const asked = backend.requests.me.length
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(heading(actionDenied)).not.toBeNull())
    // 전체 화면 입력을 가렸어도 하단 탭이 보인다
    expect(tabBar()).not.toBeNull()
    await waitFor(() => expect(backend.requests.me.length).toBeGreaterThan(asked))
    await user.click(screen.getByRole('button', { name: '돌아가기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounts'))
    await screen.findByText('모든 계좌 합계')
    expect(heading(actionDenied)).toBeNull()
    expect(screen.queryByRole('link', { name: '추가' })).toBeNull()
  })

  it('거부된 화면을 아직 쓸 수 있으면 "돌아가기"가 적던 입력을 그대로 보인다', async () => {
    answerLedgers(here('MEMBER'))
    const { user, router } = await openApp('/accounts')
    await screen.findByText('모든 계좌 합계')
    await user.click(screen.getByRole('link', { name: '추가' }))
    await user.click(await screen.findByLabelText('이름'))
    await user.paste('급여통장')
    await user.click(screen.getByLabelText('시작 잔액'))
    await user.keyboard('350000')
    accounts.addResponse = () => problem(403, 'FORBIDDEN')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(heading(actionDenied)).not.toBeNull())
    await user.click(screen.getByRole('button', { name: '돌아가기' }))
    await waitFor(() => expect(heading(actionDenied)).toBeNull())
    expect(router.state.location.pathname).toBe('/accounts/new')
    expect(screen.getByLabelText<HTMLInputElement>('이름').value).toBe('급여통장')
  })

  it('다른 화면으로 가면 N-02를 걷는다', async () => {
    answerLedgers(here('MEMBER'))
    const { user } = await openApp('/accounts/new')
    await user.click(await screen.findByLabelText('이름'))
    await user.paste('급여통장')
    await user.click(screen.getByLabelText('시작 잔액'))
    await user.keyboard('350000')
    accounts.addResponse = () => problem(403, 'FORBIDDEN')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(heading(actionDenied)).not.toBeNull())
    await user.click(within(tabBar()!).getByRole('link', { name: '홈' }))
    await waitFor(() => expect(heading(actionDenied)).toBeNull())
  })

  it('다른 403(FORBIDDEN, NO_LONGER_MEMBER가 아닌 것)은 N-02가 아니다', async () => {
    answerLedgers(here('MEMBER'))
    const { user } = await openApp('/accounts/new')
    await user.click(await screen.findByLabelText('이름'))
    await user.paste('급여통장')
    await user.click(screen.getByLabelText('시작 잔액'))
    await user.keyboard('350000')
    accounts.addResponse = () => problem(403, 'ORIGIN_NOT_ALLOWED')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(accounts.added).toHaveLength(1))
    await screen.findByRole('alert')
    expect(heading(actionDenied)).toBeNull()
    expect(heading(ledgerGone)).toBeNull()
    expect(screen.getByLabelText('이름')).toBeTruthy()
  })
})

describe('장부를 볼 수 없음(403 NO_LONGER_MEMBER)', () => {
  /** 지금 장부(HERE)의 계좌 조회는 403 NO_LONGER_MEMBER다 */
  function loseHere() {
    server.use(
      http.get('/api/v1/ledgers/:ledgerId/accounts', ({ params }) =>
        params.ledgerId === HERE ? problem(403, 'NO_LONGER_MEMBER') : accountsBody(accountOf('데이트 통장', 'BANK', 50000)),
      ),
    )
  }

  it('조회가 거부되면 N-02이고, "다른 장부로 가기"는 내 정보를 다시 받아 남은 장부로 같은 화면을 보인다(N-02 (2))', async () => {
    answerLedgers(here('OWNER'), other)
    loseHere()
    const { user, router } = await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    expect(screen.getByText('장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.')).toBeTruthy()
    expect(tabBar()).not.toBeNull()
    answerLedgers(other)
    await user.click(screen.getByRole('button', { name: '다른 장부로 가기' }))
    await screen.findByText('데이트 통장')
    expect(heading(ledgerGone)).toBeNull()
    expect(router.state.location.pathname).toBe('/accounts')
  })

  it('항목 화면(거래 상세)이었으면 바꾼 뒤 지금 탭의 첫 화면으로 간다', async () => {
    answerLedgers(here('OWNER'), other)
    server.use(http.get('/api/v1/ledgers/:ledgerId/transactions/:id', () => problem(403, 'NO_LONGER_MEMBER')))
    const { user, router } = await openApp(`/transactions/${TX}`)
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    answerLedgers(other)
    await user.click(screen.getByRole('button', { name: '다른 장부로 가기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/transactions'))
    await screen.findByRole('heading', { level: 1, name: '내역' })
    expect(heading(ledgerGone)).toBeNull()
  })

  it.each([
    ['서버 오류', [other], () => problem(500, 'INTERNAL_ERROR'), '문제가 생겨 다른 장부로 가지 못했어요. 잠시 후 다시 시도해 주세요.'],
    ['기기에 다른 장부가 없을 때 연결 끊김', [], () => HttpResponse.error(), '연결이 끊겨 다른 장부로 가지 못했어요. 연결되면 다시 시도해 주세요.'],
  ])('내 정보를 받지 못하면(%s) 문구와 "다시 시도"를 보이고, 다시 시도가 되면 남은 장부로 간다', async (_, others, failure, text) => {
    answerLedgers(here('OWNER'), ...others)
    loseHere()
    const { user } = await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    backend.meResponse = failure
    await user.click(screen.getByRole('button', { name: '다른 장부로 가기' }))
    expect((await screen.findByRole('alert')).textContent).toBe(text)
    answerLedgers(other)
    // 연결이 끊겨 실패했으면 연결이 돌아올 때까지 다시 시도를 누를 수 없다
    act(() => goOnline())
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    await screen.findByText('데이트 통장')
    expect(heading(ledgerGone)).toBeNull()
  })

  it('장부 전환기는 장부 이름 대신 "장부 고르기"를 보이고, 판에는 볼 수 없게 된 장부를 빼고 보인다(N-02 (1))', async () => {
    answerLedgers(here('OWNER'), other)
    // 판은 서버의 장부 목록을 받는다. 내 정보처럼 볼 수 없게 된 장부가 아직 있어도 판에서 뺀다
    const listed = [here('OWNER'), other].map((ledger) => ({ ...ledger, memberCount: 1, deletedAt: null, purgeAt: null }))
    server.use(http.get('/api/v1/ledgers', () => HttpResponse.json({ items: listed })))
    loseHere()
    const { user } = await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    const switcher = within(screen.getByRole('banner')).getByRole('button', { name: '장부 고르기' })
    expect(switcher.textContent).toBe('장부 고르기')
    await user.click(switcher)
    const panel = await screen.findByRole('dialog', { name: '장부 바꾸기' })
    // 장부 줄 뒤에는 장부 만들기(L-02) 줄이 있다
    await waitFor(() =>
      expect(within(panel).getAllByRole('button').map((row) => row.textContent)).toEqual(['데이트 장부소유자 · 1명', '장부 만들기']),
    )
  })

  it('받다 연결이 끊기면 기기에 있는 다른 장부로 간다', async () => {
    answerLedgers(here('OWNER'), other)
    loseHere()
    const { user, router } = await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    backend.meResponse = () => HttpResponse.error()
    await user.click(screen.getByRole('button', { name: '다른 장부로 가기' }))
    await screen.findByText('데이트 통장')
    expect(heading(ledgerGone)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(router.state.location.pathname).toBe('/accounts')
  })

  it('연결이 없으면 내 정보를 받지 않고 기기에 있는 다른 장부로 가고, 다른 장부가 없으면 누를 수 없다', async () => {
    answerLedgers(here('OWNER'), other)
    loseHere()
    const first = await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    await act(async () => {})
    act(() => goOffline())
    const asked = backend.requests.me.length
    await first.user.click(screen.getByRole('button', { name: '다른 장부로 가기' }))
    await waitFor(() => expect(heading(ledgerGone)).toBeNull())
    expect(backend.requests.me.length).toBe(asked)
    cleanup()
    act(() => goOnline())
    answerLedgers(here('OWNER'))
    await openApp('/accounts')
    await waitFor(() => expect(heading(ledgerGone)).not.toBeNull())
    await act(async () => {})
    act(() => goOffline())
    await waitFor(() => expect(screen.getByRole('button', { name: '다른 장부로 가기' }).getAttribute('aria-disabled')).toBe('true'))
    act(() => goOnline())
  })
})
