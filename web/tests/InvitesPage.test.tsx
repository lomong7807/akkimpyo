import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { untilOpened } from './support/dialog'
import { deviceStorageText, inviteOf, startInvites, type Invites } from './support/invites'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/* L-07 대기 중인 초대 목록(#625, F-814, F-815). 소유자만 쓴다. 토큰과 코드는 메모리에만 둔다(ADR 009 결정 7) */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers
let invites: Invites

const HERE = ledgerIdOf('user-1')
const DATE = otherLedgerId(1)
const SHARED = otherLedgerId(3)
const first = () => inviteOf(1, { expiresAt: '2026-12-09T05:30:00Z', joinedCount: 2 })
const second = () => inviteOf(2, { role: 'VIEWER', expiresAt: '2027-01-01T03:00:00Z' })

beforeEach(() => {
  // 수요일 정오
  setDeviceClock('2026-12-02T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  ledgers = startLedgers(server, backend)
  ledgers.items = [
    { id: HERE, name: '우리 장부', role: 'OWNER', memberCount: 2 },
    { id: DATE, name: '데이트 장부', role: 'OWNER', memberCount: 3 },
    { id: SHARED, name: '여행', role: 'MEMBER', memberCount: 3 },
  ]
  invites = startInvites(server, backend)
  invites.byLedger.set(DATE, [first(), second()])
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  goOnline()
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const list = () => screen.getByRole('list', { name: '대기 중인 초대' })
const rows = () => within(list()).getAllByRole('listitem')
const rowOf = (code: string) => within(rows().find((row) => within(row).queryByText(code))!)

async function open(id = DATE) {
  const opened = await openApp(`/ledgers/${id}/invites`)
  await screen.findByRole('heading', { name: '대기 중인 초대' })
  return opened
}

async function openList() {
  const opened = await open()
  await screen.findByRole('list', { name: '대기 중인 초대' })
  return opened
}

async function askCancel(user: Awaited<ReturnType<typeof open>>['user'], code: string) {
  await user.click(rowOf(code).getByRole('button', { name: '초대 취소' }))
  await untilOpened()
  return within(screen.getByRole('dialog', { name: '이 초대를 취소할까요?' }))
}

const closeIn = (dialog: ReturnType<typeof within>) =>
  dialog.getAllByRole('button', { name: '닫기' }).find((button) => button.textContent === '닫기')!

describe('L-07 초대 줄', () => {
  it('서버 순서(만료가 가까운 순)로 권한과 초대 취소, 코드, 만료(다른 해면 연도), 들어온 인원, 복사 버튼 둘이다', async () => {
    await openList()
    expect(rows().map((row) => row.textContent)).toEqual([
      '편집 가능초대 취소코드 TESTC00112월 9일 (수) 14:30 만료2명 들어옴링크 복사코드 복사',
      '보기 전용초대 취소코드 TESTC0022027년 1월 1일 12:00 만료0명 들어옴링크 복사코드 복사',
    ])
    expect(rowOf('TESTC001').getByRole('button', { name: '초대 취소' }).className).toMatch(/_textDanger_/)
  })

  it.each([
    ['서울의 하루 마지막 분', '2026-12-09T14:59:00Z', '12월 9일 (수) 23:59 만료'],
    ['서울의 다음 날 0시', '2026-12-09T15:00:00Z', '12월 10일 (목) 00:00 만료'],
  ])('만료 시각은 기기 시간대로 적는다: %s', async (_, expiresAt, text) => {
    invites.byLedger.set(DATE, [inviteOf(1, { expiresAt })])
    await openList()
    expect(rowOf('TESTC001').getByText(text)).toBeTruthy()
  })

  it('만료 시각이 지금이면 빼고 1밀리초 뒤면 둔다. 연 채 만료 시각이 지나면 그 줄을 뺀다', async () => {
    invites.byLedger.set(DATE, [
      inviteOf(1, { expiresAt: '2026-12-02T03:00:00.000Z' }),
      inviteOf(2, { expiresAt: '2026-12-02T03:00:00.001Z' }),
      inviteOf(3, { expiresAt: '2027-01-01T03:00:00Z' }),
    ])
    await openList()
    expect(screen.queryByText('TESTC001')).toBeNull()
    expect(rowOf('TESTC002')).toBeTruthy()
    setDeviceClock('2026-12-02T12:00:01+09:00')
    await waitFor(() => expect(screen.queryByText('TESTC002')).toBeNull())
    expect(rowOf('TESTC003')).toBeTruthy()
  })

  it('"링크 복사"와 "코드 복사"는 그 초대의 링크(# 뒤 토큰)와 코드를 복사하고 "복사했어요"다', async () => {
    const { user } = await openList()
    await user.click(rowOf('TESTC002').getByRole('button', { name: '링크 복사' }))
    expect(await navigator.clipboard.readText()).toBe(`${location.origin}/invite#${second().token}`)
    await waitFor(() => expect(toastRegion().textContent).toBe('복사했어요'))
    await user.click(await rowOf('TESTC002').findByRole('button', { name: '코드 복사' }))
    expect(await navigator.clipboard.readText()).toBe('TESTC002')
  })

  it('클립보드를 쓸 수 없으면 링크는 그 줄에만 펼쳐 모두 선택하고, 코드는 보이는 코드를 선택한다(designer 결정)', async () => {
    const { user } = await openList()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('막힘', 'NotAllowedError'))
    const link = (n: 1 | 2) => `${location.origin}/invite#${(n === 1 ? first() : second()).token}`
    expect(screen.queryByText(link(1))).toBeNull()
    await user.click(rowOf('TESTC001').getByRole('button', { name: '링크 복사' }))
    await waitFor(() => expect(toastRegion().textContent).toBe('길게 눌러 복사해 주세요'))
    expect(rowOf('TESTC001').getByText(link(1))).toBeTruthy()
    expect(window.getSelection()!.toString()).toBe(link(1))
    await user.click(await rowOf('TESTC002').findByRole('button', { name: '링크 복사' }))
    await waitFor(() => expect(window.getSelection()!.toString()).toBe(link(2)))
    expect(screen.queryByText(link(1))).toBeNull()
    await user.click(await rowOf('TESTC002').findByRole('button', { name: '코드 복사' }))
    await waitFor(() => expect(window.getSelection()!.toString()).toBe('TESTC002'))
  })

  it('토큰과 코드는 주소와 기기 저장소에 남지 않는다', async () => {
    const { router } = await openList()
    expect(JSON.stringify(router.state.location)).not.toMatch(/TestToken|TESTC/)
    expect(await deviceStorageText()).not.toMatch(/TestToken|TESTC/)
  })
})

describe('L-07 초대 취소(5)', () => {
  it('확인 창의 글, 첫 초점은 "닫기". 취소하면 줄을 빼고 토스트다', async () => {
    const { user } = await openList()
    const dialog = await askCancel(user, 'TESTC001')
    expect(dialog.getByText('링크와 코드를 바로 쓸 수 없게 돼요. 이미 들어온 구성원은 그대로예요.')).toBeTruthy()
    expect(document.activeElement).toBe(closeIn(dialog))
    await user.click(dialog.getByRole('button', { name: '초대 취소' }))
    expect(await within(toastRegion()).findByText('초대를 취소했어요')).toBeTruthy()
    expect(invites.canceled).toEqual([[DATE, first().id]])
    expect(screen.queryByText('TESTC001')).toBeNull()
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), '문제가 생겨 초대를 취소하지 못했어요. 잠시 후 다시 시도해 주세요.'],
    ['연결 끊김', () => Response.error(), '연결이 끊겨 초대를 취소하지 못했어요. 연결되면 다시 시도해 주세요.'],
  ])('%s면 버튼 바로 위에 문구, 실행 버튼은 "다시 시도"다', async (_, respond, text) => {
    invites.cancelResponse = respond
    const { user } = await openList()
    const dialog = await askCancel(user, 'TESTC001')
    await user.click(dialog.getByRole('button', { name: '초대 취소' }))
    expect((await dialog.findByRole('alert')).textContent).toBe(text)
    expect(dialog.getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })

  it('그사이 쓸 수 없게 됐으면(409) "이미 쓸 수 없는 초대예요"이고 실행 버튼을 숨긴다. "닫기"는 그 줄을 뺀다', async () => {
    const { user } = await openList()
    invites.byLedger.set(DATE, [second()])
    const dialog = await askCancel(user, 'TESTC001')
    await user.click(dialog.getByRole('button', { name: '초대 취소' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('이미 쓸 수 없는 초대예요')
    expect(dialog.queryByRole('button', { name: /초대 취소|다시 시도/ })).toBeNull()
    await user.click(closeIn(dialog))
    await waitFor(() => expect(screen.queryByText('TESTC001')).toBeNull())
  })

  it('연결이 없으면 "초대 취소"는 비활성이고 복사는 된다. 창이 열린 채 끊기면 실행 버튼 위에 이유다', async () => {
    const { user } = await openList()
    const dialog = await askCancel(user, 'TESTC001')
    goOffline()
    expect(await dialog.findByText('연결되면 초대를 취소할 수 있어요')).toBeTruthy()
    expect(dialog.getByRole('button', { name: '초대 취소' }).getAttribute('aria-disabled')).toBe('true')
    await user.click(closeIn(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rowOf('TESTC002').getByRole('button', { name: '초대 취소' }).getAttribute('aria-disabled')).toBe('true')
    await user.click(rowOf('TESTC002').getByRole('button', { name: '코드 복사' }))
    expect(await navigator.clipboard.readText()).toBe('TESTC002')
  })

  it('그사이 소유자가 아니게 됐으면(403) N-02 "이 동작을 할 권한이 없어요."다', async () => {
    invites.cancelResponse = () => problem(403, 'FORBIDDEN')
    const { user } = await openList()
    const dialog = await askCancel(user, 'TESTC001')
    await user.click(dialog.getByRole('button', { name: '초대 취소' }))
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
  })
})

describe('L-07 상태와 권한', () => {
  it('없으면 "대기 중인 초대가 없어요"와 "초대 만들기"(L-06)다', async () => {
    invites.byLedger.set(DATE, [])
    const { user, router } = await open()
    expect(await screen.findByText('대기 중인 초대가 없어요')).toBeTruthy()
    await user.click(screen.getByRole('link', { name: '초대 만들기' }))
    expect(await screen.findByRole('radiogroup', { name: '권한' })).toBeTruthy()
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}/invites/new`)
  })

  it('받다가 소유자가 아니게 됐으면(403) N-02 "이 동작을 할 권한이 없어요."다', async () => {
    invites.listResponse = () => problem(403, 'FORBIDDEN')
    await open()
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
  })

  it('불러오지 못하면 "불러오지 못했어요."와 "다시 시도"다', async () => {
    invites.listResponse = () => problem(500, 'INTERNAL_ERROR')
    await open()
    expect(await screen.findByText('불러오지 못했어요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })

  it('편집 가능 구성원이 주소로 열면 N-02, 내 장부가 아니면 "찾을 수 없어요."다', async () => {
    await openApp(`/ledgers/${SHARED}/invites`)
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
    expect(invites.listRequests).toBe(0)
    cleanup()
    await openApp(`/ledgers/${otherLedgerId(9)}/invites`)
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })
})
