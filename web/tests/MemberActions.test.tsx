import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { readCssRule } from './support/cssRule'
import { goOffline, goOnline } from './support/connection'
import { untilOpened } from './support/dialog'
import { otherLedgerId, startLedgers } from './support/ledgers'
import { memberId, memberOf, startMembers, type Members } from './support/members'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/* L-05 (4)~(7) 권한 바꾸기(F-810), 소유권 넘기기(F-811), 내보내기(F-812)와 그 확인 창(#624). */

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
  members.items = [owner(), editor(), viewer()]
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  goOnline()
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const JIWOO = memberId(2)
const SEOYEON = memberId(3)
const owner = () => memberOf('user-1', '정민서', 'OWNER', 'minseo@example.com')
const editor = () => memberOf(JIWOO, '한지우', 'MEMBER', 'jiwoo@example.com')
const viewer = () => memberOf(SEOYEON, '이서연', 'VIEWER', 'seoyeon@example.com')

async function openMembers(ledgerId = ledgerIdOf('user-1')) {
  const opened = await openApp(`/ledgers/${ledgerId}/members`)
  await screen.findByRole('list', { name: '구성원' })
  return opened
}

/** 그 사람의 줄 */
function rowOf(name: string) {
  const list = screen.getByRole('list', { name: '구성원' })
  return within(within(list).getAllByRole('listitem').find((row) => within(row).queryByText(name))!)
}

/** 줄의 버튼을 눌러 확인 창을 연다 */
async function ask(user: Awaited<ReturnType<typeof openMembers>>['user'], name: string, button: string, title: string) {
  await user.click(rowOf(name).getByRole('button', { name: button }))
  await untilOpened()
  return within(screen.getByRole('dialog', { name: title }))
}

const closeIn = (dialog: ReturnType<typeof within>) =>
  dialog.getAllByRole('button', { name: '닫기' }).find((button) => button.textContent === '닫기')!

describe('구성원 줄의 버튼(L-05 (4)~(7))', () => {
  it('소유자에게: 내 줄에는 없고, 편집 가능 줄은 바꾸기·넘기기·내보내기, 보기 전용 줄은 넘기기 대신 까닭이다', async () => {
    await openMembers()
    expect(rowOf('정민서').queryAllByRole('button')).toEqual([])
    expect(rowOf('한지우').getAllByRole('button').map((button) => button.textContent)).toEqual(['권한 바꾸기', '소유권 넘기기', '내보내기'])
    expect(rowOf('이서연').getAllByRole('button').map((button) => button.textContent)).toEqual(['권한 바꾸기', '내보내기'])
    expect(rowOf('이서연').getByText('소유권을 넘기려면 먼저 편집 가능으로 바꿔 주세요')).toBeTruthy()
  })

  it('보기 전용 줄은 [권한 바꾸기] … [내보내기]를 한 줄에 두고, 넘길 수 없는 까닭은 그 아래 줄 전체 폭이다(designer #707)', async () => {
    await openMembers()
    const remove = rowOf('이서연').getByRole('button', { name: '내보내기' })
    const reason = rowOf('이서연').getByText('소유권을 넘기려면 먼저 편집 가능으로 바꿔 주세요')
    expect(remove.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(readCssRule('src/features/members/Members.module.css', '.reason')).toContain(' flex-basis: 100%;')
  })

  it('소유자가 아니면 버튼이 없다', async () => {
    members.items = [memberOf(memberId(9), '정민서', 'OWNER'), memberOf('user-1', '한지우', 'MEMBER'), viewer()]
    await openMembers()
    expect(screen.queryAllByRole('button', { name: /권한 바꾸기|소유권 넘기기|내보내기/ })).toEqual([])
  })

  it('연결이 없으면 바꾸기·넘기기·내보내기가 비활성이다', async () => {
    await openMembers()
    goOffline()
    await waitFor(() => expect(rowOf('한지우').getByRole('button', { name: '권한 바꾸기' }).getAttribute('aria-disabled')).toBe('true'))
    expect(rowOf('한지우').getByRole('button', { name: '소유권 넘기기' }).getAttribute('aria-disabled')).toBe('true')
    expect(rowOf('한지우').getByRole('button', { name: '내보내기' }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('권한 바꾸기(L-05 (4))', () => {
  it('편집 가능을 보기 전용으로 바꾼다. 첫 초점은 "바꾸기"이고, 성공하면 권한 글자와 토스트다', async () => {
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    expect(
      dialog.getByText('거래를 보고 내보내기만 할 수 있게 돼요. 이 사람의 기기에서 보내지 않은 입력은 보낼 수 없게 돼요.'),
    ).toBeTruthy()
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: '바꾸기' }))
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(members.roleChanges).toEqual([{ id: JIWOO, body: { role: 'VIEWER' } }])
    expect(within(toastRegion()).getByText('한지우 님을 보기 전용으로 바꿨어요')).toBeTruthy()
    expect(rowOf('한지우').getByText('보기 전용')).toBeTruthy()
    expect(rowOf('한지우').queryByRole('button', { name: '소유권 넘기기' })).toBeNull()
  })

  it('보기 전용을 편집 가능으로 바꾸는 창의 글이다', async () => {
    const { user } = await openMembers()
    const dialog = await ask(user, '이서연', '권한 바꾸기', '이서연 님을 편집 가능으로 바꿀까요?')
    expect(dialog.getByText('거래, 계좌, 카테고리를 만들고 고칠 수 있게 돼요')).toBeTruthy()
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    expect(await within(toastRegion()).findByText('이서연 님을 편집 가능으로 바꿨어요')).toBeTruthy()
    expect(members.roleChanges).toEqual([{ id: SEOYEON, body: { role: 'MEMBER' } }])
  })

  it('요청 중 연결이 끊기면 버튼 위에 문구, 실행 버튼은 "다시 시도"다', async () => {
    members.roleResponse = () => Response.error()
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('연결이 끊겨 권한을 바꾸지 못했어요. 연결되면 다시 시도해 주세요.')
    expect(dialog.getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })

  it('창이 열린 채 연결이 끊기면 실행 버튼이 비활성이고 그 위에 "연결되면 권한을 바꿀 수 있어요"다', async () => {
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    goOffline()
    expect(await dialog.findByText('연결되면 권한을 바꿀 수 있어요')).toBeTruthy()
    expect(dialog.getByRole('button', { name: '바꾸기' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('대상이 그사이 나갔으면(404) "이미 장부를 나간 구성원이에요"이고 실행 버튼을 숨긴다. "닫기"는 목록을 다시 받는다', async () => {
    members.roleResponse = () => problem(404, 'NOT_FOUND')
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('이미 장부를 나간 구성원이에요')
    expect(dialog.queryByRole('button', { name: /바꾸기|다시 시도/ })).toBeNull()
    members.items = [owner(), viewer()]
    await user.click(closeIn(dialog))
    await waitFor(() => expect(screen.queryByText('한지우')).toBeNull())
  })

  it('내가 그사이 소유자가 아니게 됐으면(403) N-02 "이 동작을 할 권한이 없어요."다', async () => {
    members.roleResponse = () => problem(403, 'FORBIDDEN')
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
  })
})

describe('소유권 넘기기(L-05 (5))', () => {
  it('넘기면 토스트를 띄우고 소유자가 아닌 사람의 모양으로 다시 그린다', async () => {
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '소유권 넘기기', '한지우 님에게 소유권을 넘길까요?')
    expect(
      dialog.getByText(
        '넘기면 나는 편집 가능이 돼요. 구성원 관리, 초대, 열람 링크, 장부 삭제는 한지우 님이 하게 돼요. 지금 있는 초대와 열람 링크는 모두 쓸 수 없게 되고, 필요하면 한지우 님이 새로 만들어요.',
      ),
    ).toBeTruthy()
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: '넘기기' }))
    await user.click(dialog.getByRole('button', { name: '넘기기' }))
    expect(await within(toastRegion()).findByText('한지우 님이 소유자가 됐어요')).toBeTruthy()
    expect(members.transfers).toEqual([{ userId: JIWOO }])
    await waitFor(() => expect(screen.queryAllByRole('button', { name: /권한 바꾸기|소유권 넘기기|내보내기/ })).toEqual([]))
    expect(rowOf('정민서').getByText('편집 가능')).toBeTruthy()
    expect(screen.queryByText('jiwoo@example.com')).toBeNull()
  })

  it('받을 사람이 그사이 보기 전용이 됐으면(409) "편집 가능 구성원에게만 넘길 수 있어요"이고 "넘기기"를 숨긴다', async () => {
    members.transferResponse = () => problem(409, 'INVALID_STATE')
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '소유권 넘기기', '한지우 님에게 소유권을 넘길까요?')
    await user.click(dialog.getByRole('button', { name: '넘기기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('편집 가능 구성원에게만 넘길 수 있어요')
    expect(dialog.queryByRole('button', { name: /넘기기|다시 시도/ })).toBeNull()
  })

  it('받을 사람이 이미 장부 20개를 가졌으면(409 LEDGER_LIMIT_REACHED) 그 까닭과 다음 일이고, "넘기기"를 숨기고 목록은 그대로다(#761)', async () => {
    members.transferResponse = () => problem(409, 'LEDGER_LIMIT_REACHED')
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '소유권 넘기기', '한지우 님에게 소유권을 넘길까요?')
    await user.click(dialog.getByRole('button', { name: '넘기기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe(
      '한지우 님은 이미 장부 20개를 가지고 있어 넘길 수 없어요. 다른 구성원을 골라 주세요.',
    )
    expect(dialog.queryByRole('button', { name: /넘기기|다시 시도/ })).toBeNull()
    expect(document.activeElement).toBe(closeIn(dialog))
    await user.click(closeIn(dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rowOf('정민서').getByText('소유자')).toBeTruthy()
    expect(rowOf('한지우').getByRole('button', { name: '소유권 넘기기' })).toBeTruthy()
  })

  it('받을 사람이 그사이 나갔으면(400 userId NOT_FOUND) "이미 장부를 나간 구성원이에요"다', async () => {
    members.transferResponse = () =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'userId', code: 'NOT_FOUND', message: '' }] })
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '소유권 넘기기', '한지우 님에게 소유권을 넘길까요?')
    await user.click(dialog.getByRole('button', { name: '넘기기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('이미 장부를 나간 구성원이에요')
  })
})

describe('내보내기(L-05 (7))', () => {
  it('확인 창이 남는 것과 다시 받는 법을 알리고, 첫 초점은 "닫기"다. 내보내면 줄을 빼고 토스트다', async () => {
    const { user } = await openMembers()
    const dialog = await ask(user, '이서연', '내보내기', '이서연 님을 내보낼까요?')
    expect(
      dialog.getByText(
        '이서연 님이 적은 거래는 장부에 남아요. 내보내면 이 장부를 볼 수 없게 돼요. 내보낸 사람은 지금 있는 초대로 다시 들어올 수 없어요. 다시 받으려면 초대를 새로 만들어야 해요.',
      ),
    ).toBeTruthy()
    expect(document.activeElement).toBe(closeIn(dialog))
    await user.click(dialog.getByRole('button', { name: '내보내기' }))
    expect(await within(toastRegion()).findByText('이서연 님을 내보냈어요')).toBeTruthy()
    expect(members.removed).toEqual([SEOYEON])
    expect(screen.queryByText('이서연')).toBeNull()
  })

  it('서버 오류면 "문제가 생겨 내보내지 못했어요."와 "다시 시도"다', async () => {
    members.removeResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openMembers()
    const dialog = await ask(user, '이서연', '내보내기', '이서연 님을 내보낼까요?')
    await user.click(dialog.getByRole('button', { name: '내보내기' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('문제가 생겨 내보내지 못했어요. 잠시 후 다시 시도해 주세요.')
    expect(dialog.getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })
})

describe('그사이 그 장부에서 내가 빠졌으면(403 NO_LONGER_MEMBER, #711)', () => {
  const ACTIONS = [
    ['권한 바꾸기', 'roleResponse', '한지우', '한지우 님을 보기 전용으로 바꿀까요?', '바꾸기'],
    ['소유권 넘기기', 'transferResponse', '한지우', '한지우 님에게 소유권을 넘길까요?', '넘기기'],
    ['내보내기', 'removeResponse', '이서연', '이서연 님을 내보낼까요?', '내보내기'],
  ] as const

  it.each(ACTIONS)('지금 장부가 아닌 장부에서 %s: 창을 닫고 화면 안에 N-02 문구와 "장부 목록으로"다', async (button, response, name, title, run) => {
    const other = otherLedgerId(1)
    const ledgers = startLedgers(server, backend)
    ledgers.items.push({ id: other, name: '데이트 장부', role: 'OWNER', memberCount: 3 })
    members[response] = () => {
      ledgers.items = ledgers.items.filter(({ id }) => id !== other)
      members.response = () => problem(403, 'NO_LONGER_MEMBER')
      return problem(403, 'NO_LONGER_MEMBER')
    }
    const { user, router } = await openMembers(other)
    const dialog = await ask(user, name, button, title)
    await user.click(dialog.getByRole('button', { name: run }))
    expect(await screen.findByText('이 장부를 볼 수 없어요.')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '이 장부를 볼 수 없어요.' })))
    expect(screen.getByRole('heading', { level: 1, name: '구성원' })).toBeTruthy()
    expect(screen.queryByRole('list', { name: '구성원' })).toBeNull()
    expect(screen.queryByRole('button', { name: '다른 장부로 가기' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '장부 목록으로' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/ledgers'))
  })

  it('지금 장부에서는 다른 화면처럼 앱 전체의 N-02다', async () => {
    members.roleResponse = () => problem(403, 'NO_LONGER_MEMBER')
    const { user } = await openMembers()
    const dialog = await ask(user, '한지우', '권한 바꾸기', '한지우 님을 보기 전용으로 바꿀까요?')
    await user.click(dialog.getByRole('button', { name: '바꾸기' }))
    expect(await screen.findByRole('button', { name: '다른 장부로 가기' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '장부 목록으로' })).toBeNull()
  })
})

describe('넓은 화면의 오른쪽 칸(L-05)', () => {
  beforeEach(() => installMatchMedia(1280))

  it('소유자: 고르기 전에는 안내, 줄을 고르면 그 사람의 이름·이메일·권한과 버튼이다', async () => {
    const { user } = await openApp(`/ledgers/${ledgerIdOf('user-1')}/members`)
    const table = await screen.findByRole('table', { name: '구성원' })
    expect(screen.getByText('구성원을 고르면 여기에서 권한을 바꿀 수 있어요')).toBeTruthy()
    await user.click(within(table).getByRole('button', { name: '한지우' }))
    const pane = within(await screen.findByRole('region', { name: '한지우' }))
    expect(pane.getByText('jiwoo@example.com')).toBeTruthy()
    expect(pane.getByText('편집 가능')).toBeTruthy()
    expect(pane.getAllByRole('button').map((button) => button.textContent)).toEqual(['권한 바꾸기', '소유권 넘기기', '내보내기'])
  })

  it('소유자가 아니면 오른쪽 칸이 없고 줄을 고를 수 없다', async () => {
    members.items = [memberOf(memberId(9), '정민서', 'OWNER'), memberOf('user-1', '한지우', 'MEMBER')]
    await openApp(`/ledgers/${ledgerIdOf('user-1')}/members`)
    const table = await screen.findByRole('table', { name: '구성원' })
    expect(within(table).queryAllByRole('button')).toEqual([])
    expect(screen.queryByText('구성원을 고르면 여기에서 권한을 바꿀 수 있어요')).toBeNull()
  })
})
