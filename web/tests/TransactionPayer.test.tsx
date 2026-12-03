import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { untilOpened } from './support/dialog'
import { memberId, memberOf, type MemberItem } from './support/members'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import {
  accountField,
  errorOf,
  memo,
  moreButton,
  openForm,
  pick,
  resetGlobals,
  saveAmount,
  saveButton,
  settle,
  typeRadio,
  type User,
} from './support/transactionScreen'
import { deviceNow, lunch, openEdit, startEditServer, type Item } from './support/transactionEdit'
import { resetViewport } from './support/viewport'

/*
 * 결제한 사람 고르기(D-04 (11), F-205, P-313, #628). 구성원이 둘 이상인 장부의 지출·수입에만 "더 보기" 아래 메모 다음에 있고,
 * 고르지 않으면 입력한 사람이다(paidBy를 보내지 않는다). 판은 지금 구성원이고 내가 맨 위에 "나" 표시다(0.8).
 * 칸이 보이는 때, 거부 문구와 칸 동작은 designer #628 Q1~Q4다. 나간 사람의 이름은 #696의 거래 응답 값을 쓴다.
 */

const server = startMockServer()
let started: ReturnType<typeof startEditServer>

const ME = 'user-1의 이름'
const partner = memberOf(memberId(2), '박서준', 'OWNER')
const viewer = memberOf(memberId(3), '이하늘', 'VIEWER')
/** 서버 순서: 소유자 먼저, 나머지는 들어온 순. 나는 편집 가능이다 */
const household: MemberItem[] = [partner, memberOf('user-1', ME, 'MEMBER'), viewer]
const NOT_MEMBER = '지금 구성원이 아니에요. 다른 사람으로 바꾸면 다시 고를 수 없어요.'
const NOT_ALLOWED = '고른 사람이 이 장부의 구성원이 아니에요. 다른 사람을 골라 주세요.'

beforeEach(() => {
  deviceNow()
  vi.stubGlobal('scrollTo', vi.fn())
  started = startEditServer(server)
  started.members.items = [...household]
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

const payerField = (label = '결제한 사람') =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${label}( |$)`) })
const queryPayer = () => screen.queryByRole('button', { name: /^(결제한|받은) 사람( |$)/ })
/** 칸의 값 글자 */
const valueOf = (field: HTMLElement) => field.textContent
/** 칸에 이어진 도움말과 오류의 글자 */
const describedText = (control: HTMLElement) =>
  (control.getAttribute('aria-describedby')?.split(' ') ?? []).map((each) => document.getElementById(each)?.textContent ?? '')
const lastBody = () => started.transactions.sent.at(-1)!.body
const lastUpdate = () => started.detail.requests.update.at(-1)!.body as Record<string, unknown>

async function openNew() {
  const opened = await openForm()
  await waitFor(() => expect(started.members.requests).toHaveLength(1))
  await opened.user.click(moreButton())
  return opened
}

async function untilPayer(label?: string) {
  return waitFor(() => payerField(label))
}

async function openPicker(user: User, field: HTMLElement) {
  await user.click(field)
  await untilOpened()
  return within(screen.getByRole('listbox')).getAllByRole('option')
}

describe('새 입력(D-04 (11))', () => {
  it('구성원이 둘 이상이면 "더 보기" 아래 메모 다음에 "결제한 사람"이 있고 처음 값은 나다', async () => {
    await openNew()
    const field = await untilPayer()
    expect(valueOf(field)).toBe(ME)
    const folded = document.getElementById(moreButton().getAttribute('aria-controls')!)!
    expect(folded.contains(field)).toBe(true)
    expect(memo().compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('판은 지금 구성원(보기 전용 포함)이고 내가 맨 위에 "나" 표시와 함께 있다. 나머지는 서버 순서다', async () => {
    const { user } = await openNew()
    const options = await openPicker(user, await untilPayer())
    await waitFor(() => expect(options.map((option) => option.textContent)).toEqual([`${ME}나`, '박서준', '이하늘']))
    expect(within(options[0]).getByText('나')).toBeTruthy()
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    // 칸의 값에는 "나" 표시가 없다(designer Q1)
    expect(screen.getByRole('listbox').getAttribute('aria-label')).toBe('결제한 사람')
  })

  it('다른 사람을 고르면 칸에 그 이름이 보이고 paidBy로 보낸다', async () => {
    const { user } = await openNew()
    await pick(user, await untilPayer(), '이하늘')
    expect(valueOf(payerField())).toBe('이하늘')
    await saveAmount(user)
    await waitFor(() => expect(started.transactions.sent).toHaveLength(1))
    expect(lastBody().paidBy).toBe(viewer.id)
  })

  it('고르지 않으면 paidBy를 보내지 않는다(서버가 입력한 사람으로 둔다)', async () => {
    const { user } = await openNew()
    await untilPayer()
    await saveAmount(user)
    await waitFor(() => expect(started.transactions.sent).toHaveLength(1))
    expect('paidBy' in lastBody()).toBe(false)
  })

  it('수입과 환불·돌려받음은 "받은 사람"이다', async () => {
    const { user } = await openNew()
    await untilPayer()
    await user.click(screen.getByRole('radio', { name: '환불' }))
    expect(payerField('받은 사람')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: '돌려받음' }))
    expect(payerField('받은 사람')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: '일반 지출' }))
    expect(payerField('결제한 사람')).toBeTruthy()
    await user.click(typeRadio('수입'))
    expect(payerField('받은 사람')).toBeTruthy()
  })

  it('이체에는 칸이 없고 골랐던 사람도 보내지 않는다', async () => {
    const { user } = await openNew()
    await pick(user, await untilPayer(), '박서준')
    await user.click(typeRadio('이체'))
    expect(queryPayer()).toBeNull()
    await pick(user, accountField('받는 계좌'), '신한카드')
    await saveAmount(user)
    await waitFor(() => expect(started.transactions.sent).toHaveLength(1))
    expect('paidBy' in lastBody()).toBe(false)
  })

  it('구성원이 나 혼자인 장부에는 칸이 없다', async () => {
    started.members.items = [memberOf('user-1', ME, 'OWNER')]
    await openNew()
    await settle()
    expect(memo()).toBeTruthy()
    expect(queryPayer()).toBeNull()
  })

  it('구성원 목록을 받지 못하면 칸을 숨기고 나로 저장한다(designer Q2)', async () => {
    started.members.response = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openNew()
    await settle()
    expect(queryPayer()).toBeNull()
    await saveAmount(user)
    await waitFor(() => expect(started.transactions.sent).toHaveLength(1))
    expect('paidBy' in lastBody()).toBe(false)
  })

  describe('서버가 고른 사람을 거부함(400 paidBy NOT_ALLOWED, designer Q3)', () => {
    beforeEach(() => {
      started.transactions.response = () =>
        problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'paidBy', code: 'NOT_ALLOWED', message: '개발자가 읽는 글' }] })
    })

    it('칸 아래에 문구를 보이고 고른 이름을 둔다. 접혀 있었으면 펼쳐 초점을 옮기고 구성원 목록을 다시 받는다', async () => {
      const { user } = await openNew()
      await pick(user, await untilPayer(), '박서준')
      await user.click(moreButton())
      expect(moreButton().getAttribute('aria-expanded')).toBe('false')
      // 그사이 박서준이 나가 나 혼자 남았다
      started.members.items = [memberOf('user-1', ME, 'OWNER')]
      await saveAmount(user)
      await waitFor(() => expect(errorOf(payerField())).toBe(NOT_ALLOWED))
      expect(valueOf(payerField())).toBe('박서준')
      expect(moreButton().getAttribute('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(payerField())
      await waitFor(() => expect(started.members.requests).toHaveLength(2))
      expect(screen.queryByRole('alert')).toBeNull()
      expect(document.body.textContent).not.toContain('개발자가 읽는')
    })

    it('다시 고르면 문구가 사라지고 고른 사람으로 보낸다. 나 혼자 남아도 칸은 남는다', async () => {
      const { user } = await openNew()
      await pick(user, await untilPayer(), '박서준')
      started.members.items = [memberOf('user-1', ME, 'OWNER')]
      await saveAmount(user)
      await waitFor(() => expect(errorOf(payerField())).toBe(NOT_ALLOWED))
      await waitFor(() => expect(started.members.requests).toHaveLength(2))
      const options = await openPicker(user, payerField())
      expect(options.map((option) => option.textContent)).toEqual([`${ME}나`])
      await user.click(options[0])
      await act(async () => {})
      expect(valueOf(payerField())).toBe(ME)
      expect(errorOf(payerField())).toBeUndefined()
      started.transactions.response = undefined
      await user.click(saveButton())
      await waitFor(() => expect(started.transactions.sent).toHaveLength(2))
      expect(lastBody().paidBy).toBe('user-1')
    })
  })
})

describe('수정(D-04 수정, #696)', () => {
  async function openSaved(changes: object) {
    const item: Item = lunch(changes)
    started.put(item)
    const opened = await openEdit(item)
    await waitFor(() => expect(started.members.requests).toHaveLength(1))
    return { ...opened, item }
  }

  async function saveMemo(user: User) {
    await user.click(memo())
    await user.keyboard('!')
    await user.click(saveButton())
    await waitFor(() => expect(started.detail.requests.update).toHaveLength(1))
  }

  it('저장된 사람이 보이고 다른 사람으로 바꿔 보낼 수 있다', async () => {
    const { user } = await openSaved({ paidBy: { id: partner.id, displayName: partner.displayName } })
    expect(valueOf(await untilPayer())).toBe('박서준')
    expect(describedText(payerField())).not.toContain(NOT_MEMBER)
    await user.click((await openPicker(user, payerField()))[0])
    await act(async () => {})
    expect(valueOf(payerField())).toBe(ME)
    await user.click(saveButton())
    await waitFor(() => expect(started.detail.requests.update).toHaveLength(1))
    expect(lastUpdate().paidBy).toBe('user-1')
  })

  it('저장된 사람이 지금 구성원이 아니면 거래의 이름과 도움말을 보이고, 바꾸지 않으면 그 사람 그대로 보낸다', async () => {
    started.members.items = [memberOf('user-1', ME, 'OWNER')]
    const { user } = await openSaved({ paidBy: { id: memberId(9), displayName: '최나간' } })
    expect(valueOf(await untilPayer())).toBe('최나간')
    await waitFor(() => expect(describedText(payerField())).toContain(NOT_MEMBER))
    const options = await openPicker(user, payerField())
    expect(options.map((option) => option.textContent)).toEqual([`${ME}나`])
    await user.keyboard('{Escape}')
    await saveMemo(user)
    expect(lastUpdate().paidBy).toBe(memberId(9))
  })

  it('탈퇴한 사람(null)은 "탈퇴한 사용자"와 도움말을 보이고 paidBy를 보내지 않는다(저장된 값 그대로)', async () => {
    const { user } = await openSaved({ paidBy: null })
    expect(valueOf(await untilPayer())).toBe('탈퇴한 사용자')
    await waitFor(() => expect(describedText(payerField())).toContain(NOT_MEMBER))
    await saveMemo(user)
    expect('paidBy' in lastUpdate()).toBe(false)
  })

  it('구성원 목록을 받지 못해도 저장된 사람이 내가 아니면 칸을 보이고, 판 안에 "불러오지 못했어요."와 "다시 시도"를 보인다', async () => {
    started.members.response = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSaved({ paidBy: { id: partner.id, displayName: partner.displayName } })
    const field = await untilPayer()
    expect(valueOf(field)).toBe('박서준')
    await user.click(field)
    await untilOpened()
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByText('불러오지 못했어요.')).toBeTruthy()
    started.members.response = undefined
    await user.click(within(dialog).getByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(within(dialog).getAllByRole('option')).toHaveLength(3))
  })

  it('저장된 사람이 나이고 구성원이 나 혼자면 칸이 없다', async () => {
    started.members.items = [memberOf('user-1', ME, 'OWNER')]
    await openSaved({})
    await settle()
    expect(queryPayer()).toBeNull()
  })
})
