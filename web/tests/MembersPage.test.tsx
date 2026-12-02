import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { otherLedgerId, startLedgers } from './support/ledgers'
import { memberId, memberOf, startMembers, type Members } from './support/members'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport } from './support/viewport'

/* L-05 구성원 목록(F-809, #624). 권한 바꾸기·소유권 넘기기·내보내기는 다음 PR이 더한다. */

const server = startMockServer()
let backend: Backend
let members: Members

beforeEach(() => {
  setDeviceClock('2026-12-02T03:00:00Z', 'Asia/Seoul')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  members = startMembers(server, backend)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const LEDGER = ledgerIdOf('user-1')
const path = (ledgerId = LEDGER) => `/ledgers/${ledgerId}/members`
const owner = memberOf('user-1', '정민서', 'OWNER', 'minseo@example.com')
const editor = memberOf(memberId(2), '한지우', 'MEMBER', 'jiwoo@example.com')
const viewer = memberOf(memberId(3), '이서연', 'VIEWER', 'seoyeon@example.com')

async function openMembers(ledgerId = LEDGER) {
  const opened = await openApp(path(ledgerId))
  await screen.findByRole('heading', { level: 1, name: '구성원' })
  return opened
}

/** 구성원 줄(휴대폰 배치) */
async function rows() {
  const list = await screen.findByRole('list', { name: '구성원' })
  return within(list).getAllByRole('listitem')
}

describe('구성원 목록(L-05)', () => {
  it('서버가 준 순서(소유자, 들어온 순)로 이름과 권한을 보이고 내 줄에 "나" 배지를 단다', async () => {
    members.items = [owner, editor, viewer]
    await openMembers()
    const [first, second, third] = await rows()
    expect(within(first).getByText('정민서')).toBeTruthy()
    expect(within(first).getByText('나')).toBeTruthy()
    expect(within(first).getByText('소유자')).toBeTruthy()
    expect(within(second).getByText('한지우')).toBeTruthy()
    expect(within(second).getByText('편집 가능')).toBeTruthy()
    expect(within(second).queryByText('나')).toBeNull()
    expect(within(third).getByText('이서연')).toBeTruthy()
    expect(within(third).getByText('보기 전용')).toBeTruthy()
  })

  it('소유자에게는 이름 아래 보조 글자로 이메일을 보인다', async () => {
    members.items = [owner, editor]
    await openMembers()
    const [first, second] = await rows()
    expect(within(first).getByText('minseo@example.com')).toBeTruthy()
    expect(within(second).getByText('jiwoo@example.com')).toBeTruthy()
  })

  it('소유자가 아니면 이메일을 보이지 않는다(서버가 이메일을 주더라도)', async () => {
    members.items = [
      memberOf(memberId(9), '정민서', 'OWNER', 'minseo@example.com'),
      memberOf('user-1', '한지우', 'MEMBER', 'jiwoo@example.com'),
    ]
    await openMembers()
    const [first, second] = await rows()
    expect(within(second).getByText('나')).toBeTruthy()
    expect(screen.queryByText('minseo@example.com')).toBeNull()
    expect(screen.queryByText('jiwoo@example.com')).toBeNull()
    expect(within(first).getByText('소유자')).toBeTruthy()
  })

  it('나 혼자면 내 줄 아래 "아직 다른 구성원이 없어요"와 소유자의 "초대 만들기"(L-06)다', async () => {
    members.items = [owner]
    await openMembers()
    expect(await rows()).toHaveLength(1)
    expect(screen.getByText('아직 다른 구성원이 없어요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '초대 만들기' }).getAttribute('href')).toBe(`/ledgers/${LEDGER}/invites/new`)
  })

  it('소유자가 아니면 데이터 없음 상태에도 "초대 만들기"가 없다', async () => {
    members.items = [memberOf('user-1', '정민서', 'MEMBER')]
    await openMembers()
    await screen.findByText('아직 다른 구성원이 없어요')
    expect(screen.queryByRole('link', { name: '초대 만들기' })).toBeNull()
  })

  it('주소의 장부를 받는다. 지금 장부가 아니어도 된다', async () => {
    const other = '0e0e0e0e-0000-4000-8000-000000000001'
    members.items = [memberOf(memberId(9), '정민서', 'OWNER'), memberOf('user-1', '한지우', 'VIEWER')]
    await openMembers(other)
    await rows()
    expect(members.requests).toEqual([other])
  })

  it('받지 못하면 "불러오지 못했어요."와 "다시 시도"다. 다시 시도하면 목록을 보인다', async () => {
    members.items = [owner, editor]
    members.response = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openMembers()
    expect(await screen.findByText('불러오지 못했어요.')).toBeTruthy()
    members.response = undefined
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await rows()).toHaveLength(2)
  })

  it('장부를 찾을 수 없으면(404) 찾을 수 없음이다', async () => {
    members.response = () => problem(404, 'NOT_FOUND')
    await openApp(path())
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })

  it('지금 장부에서 내가 빠졌으면(403 NO_LONGER_MEMBER) 다른 화면처럼 앱 전체의 N-02 "이 장부를 볼 수 없어요."다', async () => {
    members.response = () => problem(403, 'NO_LONGER_MEMBER')
    await openApp(path())
    expect(await screen.findByText('이 장부를 볼 수 없어요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '다른 장부로 가기' })).toBeTruthy()
  })

  it('지금 장부가 아닌 장부에서 내가 빠졌으면(403 NO_LONGER_MEMBER) 화면 안에 N-02 문구와 "장부 목록으로"다(#711)', async () => {
    const ledgers = startLedgers(server, backend)
    const other = otherLedgerId(1)
    ledgers.items.push({ id: other, name: '데이트 장부', role: 'OWNER', memberCount: 2 })
    members.response = () => {
      ledgers.items = ledgers.items.filter(({ id }) => id !== other)
      return problem(403, 'NO_LONGER_MEMBER')
    }
    const { user, router } = await openMembers(other)
    expect(await screen.findByText('이 장부를 볼 수 없어요.')).toBeTruthy()
    expect(screen.getByText('장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: '구성원' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '이 장부를 볼 수 없어요.' }))
    expect(screen.queryByRole('button', { name: '다른 장부로 가기' })).toBeNull()
    expect(screen.queryByText('불러오지 못했어요.')).toBeNull()
    await user.click(screen.getByRole('button', { name: '장부 목록으로' }))
    expect(await screen.findByRole('button', { name: /user-1의 장부/ })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers')
    expect(screen.queryByRole('button', { name: /데이트 장부/ })).toBeNull()
  })

  it('주소의 장부 id가 UUID 모양이 아니면 요청 없이 찾을 수 없음이다', async () => {
    await openApp(path('not-a-ledger'))
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
    expect(members.requests).toEqual([])
  })
})

describe('구성원 목록 넓은 화면(L-05)', () => {
  beforeEach(() => installMatchMedia(1280))

  it('소유자에게는 이름, 이메일, 권한 열의 표다', async () => {
    members.items = [owner, editor]
    await openMembers()
    const table = await screen.findByRole('table', { name: '구성원' })
    const heads = within(table).getAllByRole('columnheader').map((cell) => cell.textContent)
    expect(heads).toEqual(['이름', '이메일', '권한'])
    const [, first, second] = within(table).getAllByRole('row')
    expect(within(first).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['정민서나', 'minseo@example.com', '소유자'])
    expect(within(second).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['한지우', 'jiwoo@example.com', '편집 가능'])
  })

  it('소유자가 아니면 이메일 열이 없다', async () => {
    members.items = [memberOf(memberId(9), '정민서', 'OWNER'), memberOf('user-1', '한지우', 'MEMBER')]
    await openMembers()
    const table = await screen.findByRole('table', { name: '구성원' })
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['이름', '권한'])
  })

  it('지금 장부가 아닌 장부에서 내가 빠졌으면 오른쪽 칸 없이 화면 안의 안내만이다(#711)', async () => {
    members.response = () => problem(403, 'NO_LONGER_MEMBER')
    await openMembers(otherLedgerId(1))
    expect(await screen.findByRole('button', { name: '장부 목록으로' })).toBeTruthy()
    expect(screen.queryByText('구성원을 고르면 여기에서 권한을 바꿀 수 있어요')).toBeNull()
    expect(screen.queryByRole('button', { name: '다른 장부로 가기' })).toBeNull()
  })
})
