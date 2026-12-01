import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DuplicateRows, LatestRow } from '../src/features/transactions/ConflictPanel'
import type { NameBook } from '../src/features/transactions/listedText'
import type { TransactionDetail } from '../src/features/transactions/transactions'
import { byAmount } from './support/amount'
import { startMockServer } from './support/mockServer'
import type { TransactionDetailServer } from './support/transactionDetail'
import { deviceNow, detailPath, lunch, openEdit, startEditServer, untilDetail, type Item } from './support/transactionEdit'
import {
  memo,
  moreButton,
  openApp,
  openForm,
  resetGlobals,
  saveAmount,
  saveButton,
  typeRadio,
} from './support/transactionScreen'
import type { Transactions } from './support/transactions'
import { resetViewport } from './support/viewport'

/* 환불·돌려받음(#405): D-04 (12) 고르기, D-06 (2) 유형과 금액, 비교 판의 줄(00-common 2.2). 서버 계약은 #397, #400이다. */

const refundHelp = '환불받은 돈이에요. 원래 지출의 카테고리를 고르면 그 카테고리 지출에서 빠져요.'
const reimbursementHelp = '친구에게 돌려받은 돈은 원래 쓴 카테고리의 지출에서 빠져요'

const server = startMockServer()
let transactions: Transactions
let detail: TransactionDetailServer
let put: (...items: Item[]) => void

beforeEach(() => {
  deviceNow()
  vi.stubGlobal('scrollTo', vi.fn())
  ;({ transactions, detail, put } = startEditServer(server))
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

const refundChoice = () => screen.queryByRole('radiogroup', { name: '일반 지출·환불·돌려받음' })
const kindRadio = (label: string) => within(refundChoice()!).getByRole('radio', { name: label })

describe('D-04 (12) 새 입력', () => {
  it('지출의 "더 보기" 아래 메모 다음에 세 칸 고르기가 있고 처음은 "일반 지출"이며 도움말이 없다', async () => {
    const { user } = await openForm()
    await user.click(moreButton())
    const choice = refundChoice()!
    expect(within(choice).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['일반 지출', '환불', '돌려받음'])
    expect(kindRadio('일반 지출').getAttribute('aria-checked')).toBe('true')
    expect(memo().compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(choice.getAttribute('aria-describedby')).toBeNull()
  })

  it('환불과 돌려받음을 고르면 바로 아래 도움말이 바뀐다', async () => {
    const { user } = await openForm()
    await user.click(moreButton())
    await user.click(kindRadio('환불'))
    expect(screen.getByText(refundHelp).id).toBe(refundChoice()!.getAttribute('aria-describedby'))
    await user.click(kindRadio('돌려받음'))
    expect(screen.getByText(reimbursementHelp)).toBeTruthy()
    expect(screen.queryByText(refundHelp)).toBeNull()
  })

  it('수입과 이체에는 없고, 유형을 바꾸면 꺼져 다시 지출로 오면 "일반 지출"이다(D-04 (2))', async () => {
    const { user } = await openForm()
    await user.click(moreButton())
    await user.click(kindRadio('돌려받음'))
    await user.click(typeRadio('수입'))
    expect(refundChoice()).toBeNull()
    await user.click(typeRadio('이체'))
    expect(refundChoice()).toBeNull()
    await user.click(typeRadio('지출'))
    expect(kindRadio('일반 지출').getAttribute('aria-checked')).toBe('true')
  })

  it('환불을 골라 저장하면 금액은 양수 그대로 refundKind를 보낸다', async () => {
    const { user } = await openForm()
    await user.click(moreButton())
    await user.click(kindRadio('환불'))
    await saveAmount(user, '32000')
    await waitFor(() => expect(transactions.sent).toHaveLength(1))
    expect(transactions.sent[0].body).toMatchObject({ type: 'EXPENSE', amount: 32000, refundKind: 'REFUND' })
  })
})

describe('D-04 (12) 수정(P-213)', () => {
  it('저장된 돌려받음은 골라진 채 열리고, 일반 지출로 바꿔 저장하면 refundKind null을 보낸다', async () => {
    const item = lunch({ refundKind: 'REIMBURSEMENT' })
    put(item)
    // 수정은 "더 보기"가 펼쳐진 채 열린다
    const { user } = await openEdit(item)
    expect(kindRadio('돌려받음').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(reimbursementHelp)).toBeTruthy()
    await user.click(kindRadio('일반 지출'))
    await user.click(saveButton())
    await waitFor(() => expect(detail.requests.update).toHaveLength(1))
    expect(detail.requests.update[0].body).toMatchObject({ refundKind: null, amount: 25000 })
  })

  it('일반 지출을 환불로 바꿔 저장하면 refundKind를 보내고, 고르기만 바꿔도 바꾼 것이다', async () => {
    const item = lunch()
    put(item)
    const { user } = await openEdit(item)
    await user.click(kindRadio('환불'))
    await user.click(saveButton())
    await waitFor(() => expect(detail.requests.update).toHaveLength(1))
    expect(detail.requests.update[0].body).toMatchObject({ refundKind: 'REFUND' })
  })
})

describe('D-06 (2) 유형과 금액', () => {
  it('환불은 "지출 · 환불", 금액은 강조색 +다', async () => {
    const item = lunch({ refundKind: 'REFUND' })
    put(item)
    await openApp(detailPath(item))
    await untilDetail()
    const main = within(screen.getByRole('main'))
    expect(main.getByText('지출 · 환불')).toBeTruthy()
    expect(main.getByText(byAmount('+25,000원'))).toBeTruthy()
  })

  it('돌려받음은 "지출 · 돌려받음"이다', async () => {
    const item = lunch({ refundKind: 'REIMBURSEMENT' })
    put(item)
    await openApp(detailPath(item))
    await untilDetail()
    const main = within(screen.getByRole('main'))
    expect(main.getByText('지출 · 돌려받음')).toBeTruthy()
    expect(main.getByText(byAmount('+25,000원'))).toBeTruthy()
  })
})

describe('비교 판의 줄(N-04 (5), F-209)은 환불에 칩과 강조색 +를 보인다(00-common 2.2)', () => {
  const names: NameBook = {
    account: () => '지갑',
    category: () => '식비',
    categoryWithParent: () => '식비',
    look: () => ({ icon: 'dining', color: 'orange' }) as unknown as ReturnType<NameBook['look']>,
  }
  const refund = { ...lunch({ refundKind: 'REFUND' }), memo: null, createdBy: { id: 'user-1', displayName: '나' } } as unknown as TransactionDetail

  it('최신 거래 줄', () => {
    render(<LatestRow transaction={refund} names={names} today="2026-11-26" />)
    expect(screen.getByText('환불')).toBeTruthy()
    expect(screen.getByText(byAmount('+25,000원'))).toBeTruthy()
  })

  it('중복 경고 판의 맞는 거래 줄. 취소 칩 다음에 놓는다', () => {
    const back = { ...refund, refundKind: 'REIMBURSEMENT', status: 'CANCELED' } as TransactionDetail
    render(<DuplicateRows items={[back]} me="user-1" today="2026-11-26" />)
    expect(screen.getAllByText(/^(취소|돌려받음)$/).map((chip) => chip.textContent)).toEqual(['취소', '돌려받음'])
    expect(screen.getByText(byAmount('+25,000원'))).toBeTruthy()
  })
})
