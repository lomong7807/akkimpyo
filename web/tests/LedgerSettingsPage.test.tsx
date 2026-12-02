import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CaretRight, EnvelopeSimple, UserPlus } from '../src/components/icons'
import { delayed, ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { inviteOf, startInvites, type Invites } from './support/invites'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * L-04 장부 설정(#623, F-804)과 L-01의 "장부 설정"(4). 이름 바꾸기와 초대 만들기(4)·대기 중인 초대(5) 줄(#625)을 본다. 구성원(3)과
 * 나가기(7)(8)는 LedgerLeave.test.tsx, 열람 링크(6)는 계약 밖, 삭제(9)는 W6 #614다. 그사이 바뀐 경우는
 * designer 결정(2026-12-02, #102)이다.
 */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers
let invites: Invites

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
  invites = startInvites(server, backend)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const failed = '문제가 생겨 저장하지 못했어요. 잠시 후 다시 시도해 주세요.'
const lost = '연결이 끊겨 저장하지 못했어요. 연결되면 다시 시도해 주세요.'
const name = () => screen.getByLabelText<HTMLInputElement>('장부 이름')
const save = () => screen.getByRole('button', { name: '저장' })
const sidebar = () => screen.getByRole('navigation', { name: '주 메뉴' }).parentElement!
/** 장부 목록의 줄. 이름으로 시작해 사이드바의 장부 전환기("장부 바꾸기, 지금 …")와 다르다 */
const row = (ledger: string) => screen.getByRole('button', { name: new RegExp(`^${ledger}`) }).closest('li')!

/** 주소로 장부 설정을 연다. 소유자면 이름 칸이 채워질 때까지 기다린다 */
async function open(id = DATE) {
  const opened = await openApp(`/ledgers/${id}`)
  await screen.findByRole('heading', { name: '장부 설정' })
  return opened
}

async function openOwned(id = DATE) {
  const opened = await open(id)
  await screen.findByLabelText('장부 이름')
  return opened
}

/** 장부 목록을 열고 그 장부 줄의 "장부 설정"을 누른다 */
async function openFromList(ledger: string, width = 390) {
  installMatchMedia(width)
  const opened = await openApp('/ledgers')
  await screen.findByRole('navigation', { name: '주 메뉴' })
  setViewportWidth(width)
  await opened.user.click(within(await waitFor(() => row(ledger))).getByRole('link', { name: '장부 설정' }))
  await screen.findByRole('heading', { name: '장부 설정' })
  return opened
}

describe('L-01 (4) 장부 설정', () => {
  it('줄마다 오른쪽 아래에 "장부 설정"이 있고, 누르면 장부를 바꾸지 않고 그 장부의 장부 설정을 연다', async () => {
    const { router } = await openFromList('데이트 장부')
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}`)
    expect((await screen.findByLabelText<HTMLInputElement>('장부 이름')).value).toBe('데이트 장부')
    expect(toastRegion().textContent).toBe('')
  })

  it('넓은 화면은 목록 오른쪽 칸에 열고 지금 장부는 그대로다', async () => {
    await openFromList('회사 동기', 1280)
    expect(await screen.findByText('회사 동기', { selector: 'dd' })).toBeTruthy()
    expect(row('우리 장부')).toBeTruthy()
    expect(within(sidebar()).getByRole('button', { name: '장부 바꾸기, 지금 우리 장부' })).toBeTruthy()
  })
})

describe('L-04 (4) 초대 만들기 줄', () => {
  const pathOf = (svg: string) => / d="([^"]+)"/.exec(svg)![1]

  it('소유자에게는 구성원 줄과 같은 묶음 바로 아래에 user-plus 아이콘의 "초대 만들기" 줄이 있다(designer 결정 2026-12-02)', async () => {
    await openOwned()
    const link = screen.getByRole('link', { name: '초대 만들기' })
    const members = screen.getByRole('link', { name: /^구성원\s*\d+명/ })
    expect(link.closest('li')!.previousElementSibling).toBe(members.closest('li'))
    const [icon, caret] = link.querySelectorAll('svg')
    expect(icon.querySelector('path')!.getAttribute('d')).toBe(pathOf(UserPlus))
    expect(caret.querySelector('path')!.getAttribute('d')).toBe(pathOf(CaretRight))
    expect(icon.parentElement!.className).toBe(members.querySelector('svg')!.parentElement!.className)
  })

  it('누르면 그 장부의 초대 만들기(L-06)를 연다', async () => {
    const { user, router } = await openOwned()
    await user.click(screen.getByRole('link', { name: '초대 만들기' }))
    expect(await screen.findByRole('radiogroup', { name: '권한' })).toBeTruthy()
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}/invites/new`)
  })

  it.each([
    ['편집 가능', 'MEMBER'],
    ['보기 전용', 'VIEWER'],
  ])('%s에게는 없고 구성원 줄만 있다', async (_, role) => {
    ledgers.items[2].role = role
    await open(WORK)
    await screen.findByRole('link', { name: /^구성원\s*\d+명/ })
    expect(screen.queryByRole('link', { name: '초대 만들기' })).toBeNull()
    expect(screen.queryByRole('link', { name: /^대기 중인 초대/ })).toBeNull()
    expect(invites.listRequests).toBe(0)
  })
})

describe('L-04 (5) 대기 중인 초대 줄', () => {
  const pathOf = (svg: string) => / d="([^"]+)"/.exec(svg)![1]
  const pending = () => screen.getByRole('link', { name: /^대기 중인 초대/ })

  it('소유자에게는 초대 만들기 줄 아래 envelope-simple 아이콘의 줄이고 오른쪽은 개수다. 누르면 L-07이다', async () => {
    invites.byLedger.set(DATE, [inviteOf(1), inviteOf(2)])
    const { user, router } = await openOwned()
    await waitFor(() => expect(pending().textContent).toBe('대기 중인 초대2개'))
    const create = screen.getByRole('link', { name: '초대 만들기' })
    expect(pending().closest('li')!.previousElementSibling).toBe(create.closest('li'))
    const icon = pending().querySelector('svg')!
    expect(icon.querySelector('path')!.getAttribute('d')).toBe(pathOf(EnvelopeSimple))
    expect(icon.parentElement!.className).toBe(create.querySelector('svg')!.parentElement!.className)
    await user.click(pending())
    expect(await screen.findByRole('list', { name: '대기 중인 초대' })).toBeTruthy()
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}/invites`)
  })

  it('초대를 만들고 닫으면 다시 받기 전에도 개수에 더해져 있다', async () => {
    const { user } = await openOwned()
    await waitFor(() => expect(pending().textContent).toBe('대기 중인 초대없음'))
    await user.click(screen.getByRole('link', { name: '초대 만들기' }))
    await user.click(await screen.findByRole('button', { name: '초대 만들기' }))
    await screen.findByText('초대 코드')
    const later = delayed()
    invites.listResponse = later.respond
    await user.click(screen.getByRole('button', { name: '닫기' }))
    await waitFor(() => expect(pending().textContent).toBe('대기 중인 초대1개'))
  })

  it('없으면 "없음", 받기 전이나 받지 못하면 오른쪽 글자가 없다', async () => {
    await openOwned()
    await waitFor(() => expect(pending().textContent).toBe('대기 중인 초대없음'))
    cleanup()
    invites.listResponse = () => problem(500, 'INTERNAL_ERROR')
    await openOwned()
    await waitFor(() => expect(invites.listRequests).toBeGreaterThan(1))
    expect(pending().textContent).toBe('대기 중인 초대')
  })
})

describe('L-04 장부 설정', () => {
  it('소유자에게는 지금 이름이 채워진 "장부 이름"과 도움말, 오른쪽 "저장"이 있다', async () => {
    await openOwned()
    expect(name().value).toBe('데이트 장부')
    expect(screen.getByText('1~30자')).toBeTruthy()
    expect(save().closest('form')).toBe(name().closest('form'))
  })

  it.each([
    ['편집 가능', 'MEMBER'],
    ['보기 전용', 'VIEWER'],
  ])('%s에게는 "장부 이름"과 이름 글자만 있다', async (_, role) => {
    ledgers.items[2].role = role
    await open(WORK)
    expect(await screen.findByText('회사 동기', { selector: 'dd' })).toBeTruthy()
    expect(screen.getByText('장부 이름')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
  })

  it('목록을 받는 동안 이름 칸 모양의 뼈대를 보인다', async () => {
    const answer = delayed()
    ledgers.listResponse = answer.respond
    await open()
    await answer.arrived
    expect(await screen.findByText('불러오고 있어요.')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('바뀐 값이 없으면 저장해도 보내지 않는다(앞뒤 공백만 다른 것도 같다)', async () => {
    const { user } = await openOwned()
    await user.click(save())
    await user.type(name(), '  ')
    await user.click(save())
    expect(ledgers.renamed).toEqual([])
    expect(toastRegion().textContent).toBe('')
  })

  it('앞뒤 공백을 지운 이름으로 바꾸고 토스트를 띄우며, 지금 장부면 전환기와 목록에도 새 이름이 보인다', async () => {
    const { user } = await openFromList('우리 장부', 1280)
    const field = await screen.findByLabelText<HTMLInputElement>('장부 이름')
    await user.clear(field)
    await user.type(field, ' 우리집 살림 ')
    await user.click(save())
    // 같은 화면: 저장해도 장부 설정에 머문다
    await waitFor(() => expect(toastRegion().textContent).toBe('장부 이름을 바꿨어요'))
    expect(ledgers.renamed).toEqual([[HERE, { name: '우리집 살림' }]])
    await waitFor(() => expect(within(sidebar()).getByRole('button', { name: '장부 바꾸기, 지금 우리집 살림' })).toBeTruthy())
    expect(row('우리집 살림')).toBeTruthy()
    expect(name().value).toBe('우리집 살림')
  })

  it.each([
    ['비어 있으면', '   ', '장부 이름을 입력해 주세요'],
    ['31자면', '가'.repeat(31), '30자까지 쓸 수 있어요'],
  ])('%s 보내지 않고 문구를 보인다', async (_, value, message) => {
    const { user } = await openOwned()
    await user.clear(name())
    await user.type(name(), value)
    await user.click(save())
    expect(await screen.findByText(message)).toBeTruthy()
    expect(ledgers.renamed).toEqual([])
  })

  it('두 번 눌러도 한 번만 보낸다', async () => {
    const answer = delayed()
    ledgers.renameResponse = answer.respond
    const { user } = await openOwned()
    await user.type(name(), '2')
    await user.dblClick(save())
    await answer.arrived
    expect(save().getAttribute('aria-disabled')).toBe('true')
    expect(ledgers.renamed).toHaveLength(1)
  })

  it('불러온 뒤 연결이 없으면 저장은 비활성이고 누르면 보내지 않는다. 띠가 보이므로 이유 줄은 없다', async () => {
    const { user } = await openOwned()
    act(() => goOffline())
    await user.type(name(), '2')
    expect(save().getAttribute('aria-disabled')).toBe('true')
    await user.click(save())
    expect(ledgers.renamed).toEqual([])
    expect(screen.queryByText('연결되면 저장할 수 있어요')).toBeNull()
  })

  it('연결이 없을 때 열면 내용 자리에 불러오지 못했다고 보인다', async () => {
    const opened = await openApp('/more')
    await screen.findByRole('button', { name: '로그아웃' })
    act(() => goOffline())
    await act(() => opened.router.navigate(`/ledgers/${DATE}`))
    expect(await screen.findByText('불러오지 못했어요.')).toBeTruthy()
    expect(screen.getByText('연결되면 자동으로 불러올게요.')).toBeTruthy()
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), failed],
    ['연결 끊김', () => HttpResponse.error(), lost],
  ])('%s면 도움말 아래에 문구와 "다시 시도"를 보이고 이름이 남는다', async (_, respond, message) => {
    ledgers.renameResponse = respond
    const { user } = await openOwned()
    await user.type(name(), '2')
    await user.click(save())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(message)
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy()
    const help = screen.getByText('1~30자')
    expect(help.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(name().value).toBe('데이트 장부2')
  })

  it('저장 사이 소유권을 넘겼으면 N-02 없이 다시 불러와 이름 글자로 보인다', async () => {
    ledgers.renameResponse = () => {
      ledgers.items[1].role = 'MEMBER'
      return problem(403, 'FORBIDDEN')
    }
    const { user } = await openOwned()
    await user.type(name(), '2')
    await user.click(save())
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(screen.getByText('데이트 장부', { selector: 'dd' })).toBeTruthy()
    expect(screen.queryByText('이 동작을 할 권한이 없어요.')).toBeNull()
  })

  it('지금 장부가 아닌 장부에서 그사이 내보내졌으면 그 자리에 "이 장부를 볼 수 없어요."와 "장부 목록으로"를 보인다', async () => {
    ledgers.renameResponse = () => {
      ledgers.items.splice(1, 1)
      return problem(403, 'NO_LONGER_MEMBER')
    }
    const { user, router } = await openOwned()
    await user.type(name(), '2')
    await user.click(save())
    expect(await screen.findByText('이 장부를 볼 수 없어요.')).toBeTruthy()
    expect(screen.getByText('장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '이 장부를 볼 수 없어요.' })))
    expect(screen.queryByRole('button', { name: '다른 장부로 가기' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '장부 목록으로' }))
    expect(await screen.findByRole('button', { name: /우리 장부/ })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers')
    expect(screen.queryByRole('button', { name: /데이트 장부/ })).toBeNull()
  })

  it('지금 장부에서 그사이 내보내졌으면 다른 화면처럼 앱 전체의 N-02를 보인다', async () => {
    ledgers.renameResponse = () => problem(403, 'NO_LONGER_MEMBER')
    const { user } = await openOwned(HERE)
    await user.type(name(), '2')
    await user.click(save())
    expect(await screen.findByRole('button', { name: '다른 장부로 가기' })).toBeTruthy()
  })

  it.each([
    ['목록에 없는 장부', otherLedgerId(9)],
    ['UUID 모양이 아닌 주소', 'abc'],
  ])('%s면 찾을 수 없음(N-01)이다', async (_, id) => {
    await openApp(`/ledgers/${id}`)
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })

  it('저장할 때 로그인이 풀려 있으면 이름을 기기에 남기고, 같은 계정으로 다시 로그인하면 이 장부의 장부 설정에 채운다', async () => {
    const { user, router } = await openOwned()
    await user.clear(name())
    await user.type(name(), '여행')
    backend.expireTokens()
    backend.cookieUser = undefined
    await user.click(save())
    await screen.findByText('쓰던 내용은 이 기기에 남아 있어요.')
    backend.loginUser = 'user-1'
    await user.type(await screen.findByLabelText('이메일'), 'name@example.com')
    await user.type(screen.getByLabelText('비밀번호'), 'pass1234')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(name().value).toBe('여행'))
    expect(router.state.location.pathname).toBe(`/ledgers/${DATE}`)
    expect(ledgers.renamed).toEqual([])
  })
})
