import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpResponse } from 'msw'
import { hiddenOf, type Accounts } from './support/accounts'
import { delayed, meOf } from './support/backend'
import { seedLedgerCopy, seedLogin, seedMeCopy } from './support/device'
import { untilOpened, untilUnshielded } from './support/dialog'
import { installIntersectionObserver } from './support/intersection'
import { startMockServer } from './support/mockServer'
import { lunch, openEdit, saving, startEditServer, type Item } from './support/transactionEdit'
import { startTransactionList } from './support/transactionList'
import {
  accountField,
  amount,
  errorOf,
  accountItems,
  categoryItems,
  id,
  LAST_ACCOUNT_KEY,
  LEDGER,
  openApp,
  openForm,
  pick,
  resetGlobals,
  saveAmount,
  saveButton,
  startServer,
  typeRadio,
  untilDefaultAccount,
  type User,
} from './support/transactionScreen'
import type { TransactionDetailServer } from './support/transactionDetail'
import type { Transactions } from './support/transactions'
import { setDeviceClock } from './support/clock'
import { resetViewport } from './support/viewport'

/*
 * 거래 입력·수정(D-04)과 한 줄 입력 결과(D-05)의 계좌 고르기에서 숨긴 계좌를 뺀다(P-220, F-201, F-203, #590).
 * 수정에서 저장된 계좌가 숨긴 계좌이면 이름을 그대로 보이고 도움말을 붙인다(D-04 (6)).
 */

const HIDDEN_HELP = '숨긴 계좌예요. 다른 계좌로 바꾸면 다시 고를 수 없어요.'
const NO_ACCOUNTS = '고를 수 있는 계좌가 없어요. 더보기의 계좌에서 계좌를 추가하거나 숨긴 계좌를 다시 보이게 해 주세요.'
const CARD_HELP = '카드대금 납부는 은행 계좌에서 카드 계좌로 이체해 입력해요. 지출로 넣으면 두 번 계산돼요.'
/** 보이는 계좌. 은행, 카드, 현금 묶음 순서 */
const VISIBLE = ['급여통장', '비상금', '신한카드', '지갑']

const hiddenId = {
  bank: '55555555-5555-4555-8555-555555555555',
  card: '66666666-6666-4666-8666-666666666666',
}
/** 숨긴 계좌 둘. 은행은 서버가 먼저 준다(만든 순서). 빼지 않으면 G-01 순서의 첫 계좌가 된다 */
const hiddenBank = { ...hiddenOf('옛통장', 'BANK', 50000), id: hiddenId.bank }
const hiddenCard = { ...hiddenOf('옛카드', 'CARD', -3000), id: hiddenId.card }

const server = startMockServer()
let accounts: Accounts
let transactions: Transactions
let detail: TransactionDetailServer
let put: (...items: Item[]) => void

beforeEach(() => {
  setDeviceClock('2026-11-26T12:30:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

/** 판의 줄 이름 */
const options = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)

/** 판을 열어 줄 이름을 읽고 닫는다 */
async function optionsOf(user: User, field: HTMLElement) {
  await user.click(field)
  await untilOpened()
  const names = options()
  await user.keyboard('{Escape}')
  await untilUnshielded()
  return names
}

/** 칸 아래의 도움말 글자(오류 문구는 빼고) */
function helpsOf(control: HTMLElement): string[] {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
  return ids
    .map((each) => document.getElementById(each)!)
    .filter((element) => !element.querySelector('svg'))
    .map((element) => element.textContent ?? '')
}

describe('새 입력(D-04)', () => {
  beforeEach(() => {
    ;({ accounts, transactions } = startServer(server))
    accounts.items = [hiddenBank, ...accounts.items, hiddenCard]
  })

  it('계좌 판에 숨긴 계좌가 나오지 않는다(D-04 (6), 0.8)', async () => {
    const { user } = await openForm()
    expect(await optionsOf(user, accountField())).toEqual(VISIBLE)
  })

  it('수입의 "들어온 계좌" 판에도 나오지 않는다(F-202)', async () => {
    const { user } = await openForm()
    await user.click(typeRadio('수입'))
    expect(await optionsOf(user, accountField('들어온 계좌'))).toEqual(VISIBLE)
  })

  it('이체의 보내는 계좌와 받는 계좌 판에도 나오지 않는다(D-04 (17), (18), F-203)', async () => {
    const { user } = await openForm()
    await user.click(typeRadio('이체'))
    expect(await optionsOf(user, accountField('보내는 계좌'))).toEqual(VISIBLE)
    expect(await optionsOf(user, accountField('받는 계좌'))).toEqual(VISIBLE)
  })

  it('G-01 순서의 첫 계좌가 숨긴 계좌이면 기본값은 보이는 첫 계좌이고 도움말이 없다(F-102)', async () => {
    await openForm()
    expect(accountField().textContent).toBe('급여통장')
    expect(helpsOf(accountField())).toEqual([])
  })

  it('마지막으로 쓴 계좌가 숨긴 계좌이면 쓰지 않고 보이는 첫 계좌다(F-102)', async () => {
    localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify({ userId: 'user-1', ledgerId: LEDGER, accountId: hiddenId.card }))
    await openForm()
    expect(accountField().textContent).toBe('급여통장')
  })

  it('이체의 받는 계좌 도움말은 카드대금 안내 그대로다', async () => {
    const { user } = await openForm()
    await user.click(typeRadio('이체'))
    expect(helpsOf(accountField('받는 계좌'))).toEqual([CARD_HELP])
  })

  it('기기 사본으로 정한 기본 계좌가 서버의 목록에서 숨겨졌으면 보이는 첫 계좌로 다시 정한다(F-102)', async () => {
    const now = Date.parse('2026-11-26T12:30:00+09:00')
    const DAY = 24 * 60 * 60 * 1000
    await seedLogin({ confirmedAt: now - DAY, loggedInAt: now - 10 * DAY })
    await seedMeCopy('user-1', meOf('user-1'), now - DAY)
    await seedLedgerCopy('user-1', LEDGER, 'accounts', accountItems, now - DAY)
    await seedLedgerCopy('user-1', LEDGER, 'categories', categoryItems, now - DAY)
    const late = delayed()
    accounts.response = late.respond
    await openApp('/transactions/new')
    await untilDefaultAccount()
    // 사본에서는 급여통장이 첫 계좌다
    expect(accountField().textContent).toBe('급여통장')
    await late.arrived
    const salaryHidden = accountItems.map((item) => (item.id === id.salary ? { ...item, hidden: true } : item))
    await act(async () => late.answer(HttpResponse.json({ items: salaryHidden })))
    await waitFor(() => expect(accountField().textContent).toBe('비상금'))
    expect(helpsOf(accountField())).toEqual([])
  })

  it('모든 계좌를 숨기면 판에 안내가 보이고, 저장하면 "계좌를 골라 주세요"다(D-04 데이터 없음)', async () => {
    accounts.items = [hiddenBank, hiddenCard]
    const { user } = await openApp('/transactions/new')
    await screen.findByRole('heading', { level: 1, name: '거래 입력' })
    await waitFor(() => expect(accounts.requests.length).toBeGreaterThan(0))
    expect(accountField().textContent).toBe('')
    await user.click(accountField())
    await untilOpened()
    expect(screen.getByText(NO_ACCOUNTS)).toBeTruthy()
    expect(screen.queryByRole('option')).toBeNull()
    await user.keyboard('{Escape}')
    await untilUnshielded()
    await saveAmount(user)
    expect(errorOf(accountField())).toBe('계좌를 골라 주세요')
    expect(transactions.sent).toEqual([])
  })
})

describe('수정(D-04 (6))', () => {
  beforeEach(() => {
    ;({ accounts, detail, put } = startEditServer(server))
    accounts.items = [hiddenBank, ...accounts.items, hiddenCard]
  })

  it('저장된 계좌가 숨긴 계좌이면 이름을 그대로 보이고 칸 아래에 도움말을 둔다', async () => {
    const item = lunch({ accountId: hiddenId.card })
    put(item)
    await openEdit(item)
    expect(accountField().textContent).toBe('옛카드')
    expect(helpsOf(accountField())).toEqual([HIDDEN_HELP])
    expect(errorOf(accountField())).toBeUndefined()
  })

  it('판에는 숨긴 계좌가 없고, 다른 계좌로 바꾸면 도움말이 사라지며 다시 고를 수 없다', async () => {
    const item = lunch({ accountId: hiddenId.card })
    put(item)
    const { user } = await openEdit(item)
    expect(await optionsOf(user, accountField())).toEqual(VISIBLE)
    await pick(user, accountField(), '지갑')
    await untilUnshielded()
    expect(accountField().textContent).toBe('지갑')
    expect(helpsOf(accountField())).toEqual([])
    expect(await optionsOf(user, accountField())).toEqual(VISIBLE)
  })

  it('숨긴 계좌를 그대로 두고 저장하면 그 계좌로 보낸다(서버는 그 거래가 쓰던 계좌를 받는다)', async () => {
    const item = lunch({ accountId: hiddenId.card })
    put(item)
    const { user } = await openEdit(item)
    await user.clear(amount())
    await user.keyboard('30000')
    await user.click(saveButton())
    await waitFor(() => expect(detail.requests.update).toHaveLength(1))
    expect(detail.requests.update[0].body).toMatchObject({ accountId: hiddenId.card, amount: 30000 })
  })

  it('보이는 계좌로 저장된 거래에는 도움말이 없다', async () => {
    const item = lunch()
    put(item)
    await openEdit(item)
    expect(accountField().textContent).toBe('지갑')
    expect(helpsOf(accountField())).toEqual([])
  })

  it('이체의 숨긴 보내는 계좌와 받는 계좌도 이름을 그대로 보이고 같은 도움말을 둔다', async () => {
    const item = saving({ fromAccountId: hiddenId.bank, toAccountId: hiddenId.card })
    put(item)
    const { user } = await openEdit(item)
    expect([accountField('보내는 계좌').textContent, accountField('받는 계좌').textContent]).toEqual(['옛통장', '옛카드'])
    expect(helpsOf(accountField('보내는 계좌'))).toEqual([HIDDEN_HELP])
    // 받는 계좌는 숨긴 계좌인 동안 카드대금 안내 대신 이 도움말이다. 보이는 계좌로 바꾸면 카드대금 안내로 돌아온다
    expect(helpsOf(accountField('받는 계좌'))).toEqual([HIDDEN_HELP])
    expect(await optionsOf(user, accountField('받는 계좌'))).toEqual(VISIBLE)
    await pick(user, accountField('받는 계좌'), '비상금')
    await untilUnshielded()
    expect(helpsOf(accountField('받는 계좌'))).toEqual([CARD_HELP])
  })
})

describe('한 줄 입력 결과(D-05)', () => {
  beforeEach(() => {
    const started = startServer(server)
    accounts = started.accounts
    accounts.items = [hiddenBank, ...accounts.items, hiddenCard]
    startTransactionList(server, started.backend)
    installIntersectionObserver()
  })

  it('기본 계좌는 숨긴 계좌가 아니고, 계좌 판에 숨긴 계좌가 없다', async () => {
    localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify({ userId: 'user-1', ledgerId: LEDGER, accountId: hiddenId.bank }))
    const { user } = await openApp('/home')
    await waitFor(() => expect(within(screen.getByRole('main')).queryByText('계좌 잔액')).not.toBeNull())
    await user.click(screen.getByRole('textbox', { name: '한 줄 입력' }))
    await user.keyboard('점심 12000')
    await user.click(screen.getByRole('button', { name: '입력' }))
    const { loadChunk } = await import('../src/features/home/oneLineLoader')
    await act(() => loadChunk())
    await screen.findByRole('dialog', { name: '한 줄 입력 확인' })
    await untilOpened()
    const field = accountField()
    await waitFor(() => expect(field.textContent).not.toBe(''))
    expect(field.textContent).toBe('급여통장')
    expect(helpsOf(field)).toEqual([])
    await user.click(field)
    await untilOpened()
    expect(options()).toEqual(VISIBLE)
  })
})
