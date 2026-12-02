import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { delayed, ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { inviteOf, startInvites, type Invites } from './support/invites'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/* L-06 초대 만들기(#625, F-813). 소유자만 쓴다. 토큰과 코드는 메모리에만 둔다(ADR 009 결정 7) */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers
let invites: Invites

const HERE = ledgerIdOf('user-1')
const DATE = otherLedgerId(1)
const WORK = otherLedgerId(2)
const SHARED = otherLedgerId(3)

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
    { id: DATE, name: '데이트 장부', role: 'OWNER', memberCount: 2 },
    { id: WORK, name: '회사 동기', role: 'VIEWER', memberCount: 6 },
    { id: SHARED, name: '여행', role: 'MEMBER', memberCount: 3 },
  ]
  invites = startInvites(server, backend)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const notice = '이 장부의 모든 내역이 상대에게 보여요'
const editHelp = '거래와 계좌를 만들고 고칠 수 있어요'
const viewHelp = '보고 내보내기만 할 수 있어요'
const failed = '문제가 생겨 초대를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'
const lost = '연결이 끊겨 초대를 만들지 못했어요. 연결되면 다시 시도해 주세요.'
const offlineReason = '연결되면 초대를 만들 수 있어요'
const full = '구성원은 20명까지라 초대를 만들 수 없어요. 구성원이 줄면 다시 만들 수 있어요.'
const role = () => screen.getByRole('radiogroup', { name: '권한' })
const expiry = () => screen.getByRole('radiogroup', { name: '만료' })
const create = () => screen.getByRole('button', { name: '초대 만들기' })
const retry = () => screen.getByRole('button', { name: '다시 시도' })
const made = () => screen.findByText('이 화면을 닫은 뒤에는 대기 중인 초대에서 다시 복사할 수 있어요')

async function open(id = DATE) {
  const opened = await openApp(`/ledgers/${id}/invites/new`)
  await screen.findByRole('heading', { name: '초대 만들기' })
  await screen.findByRole('radiogroup', { name: '권한' })
  return opened
}

describe('L-06 초대 만들기', () => {
  it('열면 안내, 기본으로 고른 "편집 가능"과 그 보조 글자, "7일", 맨 아래 "초대 만들기"가 있고 하단 탭이 없다', async () => {
    await open()
    expect(screen.getByText(notice)).toBeTruthy()
    expect(within(role()).getByRole('radio', { checked: true }).textContent).toBe('편집 가능')
    expect(within(expiry()).getByRole('radio', { checked: true }).textContent).toBe('7일')
    expect(within(expiry()).getAllByRole('radio').map(({ textContent }) => textContent)).toEqual(['1일', '7일', '30일'])
    // 보조 글자는 고른 칸의 것 한 줄이고 권한 선택이 그 글자를 설명으로 읽는다
    expect(document.getElementById(role().getAttribute('aria-describedby')!)!.textContent).toBe(editHelp)
    expect(screen.queryByText(viewHelp)).toBeNull()
    expect(create().getAttribute('aria-disabled')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '주 메뉴' })).toBeNull()
  })

  it('"보기 전용"을 고르면 보조 글자가 그 칸의 것으로 바뀐다', async () => {
    const { user } = await open()
    await user.click(within(role()).getByRole('radio', { name: '보기 전용' }))
    expect(document.getElementById(role().getAttribute('aria-describedby')!)!.textContent).toBe(viewHelp)
    expect(screen.queryByText(editHelp)).toBeNull()
  })

  it('기본값으로 만들면 토스트 없이 권한, 만료를 보이고 고르기와 "초대 만들기"가 사라진다', async () => {
    const { user } = await open()
    await user.click(create())
    await made()
    expect(invites.created).toEqual([[DATE, { role: 'MEMBER', expiresInDays: 7 }]])
    expect(screen.getByText(notice)).toBeTruthy()
    expect(screen.getByText('권한: 편집 가능')).toBeTruthy()
    expect(screen.getByText('만료: 12월 9일 (수) 12:00')).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByRole('button', { name: '초대 만들기' })).toBeNull()
    expect(toastRegion().textContent).toBe('')
  })

  it('고른 권한과 만료로 만들고, 해를 넘기는 만료는 연도를 붙인다', async () => {
    const { user } = await open()
    await user.click(within(role()).getByRole('radio', { name: '보기 전용' }))
    await user.click(within(expiry()).getByRole('radio', { name: '30일' }))
    await user.click(create())
    await made()
    expect(invites.created).toEqual([[DATE, { role: 'VIEWER', expiresInDays: 30 }]])
    expect(screen.getByText('권한: 보기 전용')).toBeTruthy()
    expect(screen.getByText('만료: 2027년 1월 1일 12:00')).toBeTruthy()
  })

  it.each([
    ['서울의 하루 마지막 분', '2026-12-09T14:59:00Z', '만료: 12월 9일 (수) 23:59'],
    ['서울의 다음 날 0시', '2026-12-09T15:00:00Z', '만료: 12월 10일 (목) 00:00'],
  ])('만료 일시는 기기의 시간대로 보인다: %s', async (_, expiresAt, text) => {
    invites.createResponse = () => HttpResponse.json(inviteOf(1, { expiresAt }), { status: 201 })
    const { user } = await open()
    await user.click(create())
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('두 번 눌러도 한 번만 보내고, 보내는 동안 권한과 만료를 바꿀 수 없다', async () => {
    const answer = delayed()
    invites.createResponse = answer.respond
    const { user } = await open()
    await user.dblClick(create())
    await answer.arrived
    expect(create().getAttribute('aria-disabled')).toBe('true')
    expect(role().getAttribute('aria-readonly')).toBe('true')
    expect(expiry().getAttribute('aria-readonly')).toBe('true')
    await user.click(within(role()).getByRole('radio', { name: '보기 전용' }))
    expect(within(role()).getByRole('radio', { checked: true }).textContent).toBe('편집 가능')
    expect(invites.created).toHaveLength(1)
  })

  it('연결이 없으면 고를 수 있지만 "초대 만들기"는 비활성이고 바로 위에 이유를 보인다. 돌아오면 지운다', async () => {
    const { user } = await open()
    act(() => goOffline())
    await user.click(within(role()).getByRole('radio', { name: '보기 전용' }))
    expect(within(role()).getByRole('radio', { checked: true }).textContent).toBe('보기 전용')
    expect(create().getAttribute('aria-disabled')).toBe('true')
    expect((create().previousElementSibling as HTMLElement).textContent).toBe(offlineReason)
    await user.click(create())
    expect(invites.created).toEqual([])
    act(() => goOnline())
    expect(screen.queryByText(offlineReason)).toBeNull()
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), failed],
    ['연결 끊김', () => HttpResponse.error(), lost],
  ])('%s면 "초대 만들기" 바로 위에 문구와 "다시 시도"를 보이고, 다시 시도로 만든다', async (_, respond, message) => {
    invites.createResponse = respond
    const { user } = await open()
    await user.click(within(expiry()).getByRole('radio', { name: '1일' }))
    await user.click(create())
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    invites.createResponse = undefined
    // 끊겨 실패하면 앱이 연결 없음으로 알고 "다시 시도"를 막는다. 연결이 돌아오면 누를 수 있다
    act(() => goOnline())
    await waitFor(() => expect(retry().getAttribute('aria-disabled')).toBeNull())
    await user.click(retry())
    await made()
    expect(invites.created.map(([, body]) => body)).toEqual([
      { role: 'MEMBER', expiresInDays: 1 },
      { role: 'MEMBER', expiresInDays: 1 },
    ])
  })

  it('구성원이 20명이면 "초대 만들기" 바로 위에 까닭을 보이고 버튼은 그대로 누를 수 있다', async () => {
    invites.createResponse = () => problem(409, 'MEMBER_LIMIT_REACHED')
    const { user } = await open()
    await user.click(create())
    const message = await screen.findByRole('alert')
    expect(message.textContent).toBe(full)
    expect(create().previousElementSibling).toBe(message)
    expect(create().getAttribute('aria-disabled')).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
  })

  it('그사이 소유자가 아니게 됐으면 N-02 "이 동작을 할 권한이 없어요."를 보인다', async () => {
    invites.createResponse = () => problem(403, 'FORBIDDEN')
    const { user } = await open()
    await user.click(create())
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
  })

  it.each([
    ['편집 가능', SHARED],
    ['보기 전용', WORK],
  ])('%s 구성원이 주소로 열면 만들기 대신 N-02를 보인다', async (_, id) => {
    await openApp(`/ledgers/${id}/invites/new`)
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: '권한' })).toBeNull()
  })

  it.each([
    ['내 장부가 아닌 id', otherLedgerId(9)],
    ['UUID가 아닌 주소', 'not-a-ledger'],
  ])('%s면 찾을 수 없음을 보인다', async (_, id) => {
    await openApp(`/ledgers/${id}/invites/new`)
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })

  it('만든 뒤 "닫기"는 묻지 않고 그 장부의 장부 설정으로 간다', async () => {
    const { user, router } = await open()
    await user.click(within(role()).getByRole('radio', { name: '보기 전용' }))
    await user.click(create())
    await made()
    await user.click(screen.getByRole('button', { name: '닫기' }))
    await screen.findByRole('heading', { name: '장부 설정' })
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}`)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
