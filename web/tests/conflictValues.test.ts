import { describe, expect, it } from 'vitest'
import { compareRows, reapplyMine, type CompareValue, type PayerNames } from '../src/features/transactions/conflictValues'
import type { NameBook } from '../src/features/transactions/listedText'
import type { TransactionField, TransactionValues } from '../src/features/transactions/transactionForm'

/*
 * "내 입력 다시 적용"(F-909, ADR 006 결정 5, #282): 최신 내용 위에 내가 바꾼 칸(연 때의 값과 달라진 칸)만 얹는다.
 * 칸마다 두 경우를 고정한다. 그 칸만 내가 바꿨으면 내 값을 얹고, 그 칸을 다른 기기만 바꿨으면 최신 내용 그대로 둔다.
 * 두 경우 모두 다른 한 칸(짝)은 반대편이 바꿔, 그 칸의 판정이 짝에 번지지 않는 것도 함께 본다.
 */

/** 연 때의 지출(시각과 메모가 있다) */
const lunch: TransactionValues = {
  type: 'EXPENSE',
  amount: 25000,
  payee: '김밥천국',
  categoryId: 'category-dining',
  accountId: 'account-wallet',
  toAccountId: '',
  occurredOn: '2026-11-25',
  occurredTime: '13:05',
  memo: '팀 점심',
  paidBy: 'user-1',
  refundKind: null,
}

/** 연 때의 이체. 받는 계좌는 이체에만 있다 */
const saving: TransactionValues = {
  type: 'TRANSFER',
  amount: 500000,
  payee: '',
  categoryId: '',
  accountId: 'account-salary',
  toAccountId: 'account-saving',
  occurredOn: '2026-11-24',
  occurredTime: '09:00',
  memo: '비상금',
  paidBy: '',
  refundKind: null,
}

interface FieldCase {
  name: string
  field: TransactionField
  opened: TransactionValues
  /** 내가 그 칸에 쓴 값 */
  mine: TransactionValues[TransactionField]
  /** 다른 기기가 그 칸에 고친 값 */
  elsewhere: TransactionValues[TransactionField]
}

const fieldCases: FieldCase[] = [
  { name: '금액', field: 'amount', opened: lunch, mine: 30000, elsewhere: 40000 },
  { name: '날짜', field: 'occurredOn', opened: lunch, mine: '2026-11-24', elsewhere: '2026-11-23' },
  { name: '시각', field: 'occurredTime', opened: lunch, mine: '12:10', elsewhere: '14:00' },
  { name: '계좌', field: 'accountId', opened: lunch, mine: 'account-card', elsewhere: 'account-bank' },
  { name: '카테고리', field: 'categoryId', opened: lunch, mine: 'category-grocery', elsewhere: 'category-traffic' },
  { name: '가맹점/내용', field: 'payee', opened: lunch, mine: '김밥나라', elsewhere: '고기국수집' },
  { name: '메모', field: 'memo', opened: lunch, mine: '영수증은 사진첩에', elsewhere: '팀 회식' },
  { name: '환불 구분', field: 'refundKind', opened: lunch, mine: 'REFUND', elsewhere: 'REIMBURSEMENT' },
  { name: '받는 계좌(이체)', field: 'toAccountId', opened: saving, mine: 'account-wallet', elsewhere: 'account-card' },
]

/** 짝 칸과 그 칸에 내가 쓴 값, 다른 기기가 고친 값. 메모를 보는 경우만 금액이 짝이다 */
function partnerOf(field: TransactionField) {
  return field === 'memo'
    ? { partner: 'amount' as const, mine: 31000, elsewhere: 41000 }
    : { partner: 'memo' as const, mine: '내가 쓴 메모', elsewhere: '다른 기기의 메모' }
}

describe.each(fieldCases)('내 입력 다시 적용: $name', ({ field, opened, mine, elsewhere }) => {
  const { partner, mine: partnerMine, elsewhere: partnerElsewhere } = partnerOf(field)

  it('그 칸만 내가 바꿨으면 내 값을 얹고, 다른 기기가 고친 짝 칸은 최신 내용 그대로다', () => {
    const typed = { ...opened, [field]: mine }
    const latest = { ...opened, [partner]: partnerElsewhere }
    expect(reapplyMine(opened, typed, latest)).toEqual({ ...opened, [field]: mine, [partner]: partnerElsewhere })
  })

  it('그 칸을 다른 기기만 바꿨으면 최신 내용 그대로이고, 내가 바꾼 짝 칸은 얹는다', () => {
    const typed = { ...opened, [partner]: partnerMine }
    const latest = { ...opened, [field]: elsewhere }
    expect(reapplyMine(opened, typed, latest)).toEqual({ ...opened, [field]: elsewhere, [partner]: partnerMine })
  })
})

const names = { account: () => '지갑', categoryWithParent: () => '식비' } as unknown as NameBook
const me = { id: 'user-1', displayName: '김하나' }
const partner = { id: 'user-2', displayName: '박서준' }
const viewer = { id: 'user-3', displayName: '이하늘' }
/** 새 입력: 빈 칸은 나다. 최신 내용(저장된 내용)의 사람도 나다 */
const fresh: PayerNames = { latest: me, mine: { members: [partner, me, viewer], kept: undefined, me: me.id } }

describe('비교 줄의 유형은 유형과 환불 구분을 합친 값이다(N-04 (2), planner #405)', () => {

  it('환불 구분만 다르면 유형 줄 하나이고 글자는 D-06 (2)와 같다', () => {
    const rows = compareRows({ ...lunch, refundKind: 'REFUND' }, lunch, names, '2026-11-26', fresh)
    expect(rows.map(({ name, latest, mine }) => [name, latest, mine])).toEqual([
      ['유형', { kind: 'text', text: '지출 · 환불' }, { kind: 'text', text: '지출' }],
    ])
    expect(compareRows(lunch, { ...lunch, refundKind: 'REIMBURSEMENT' }, names, '2026-11-26', fresh)[0].mine).toEqual({
      kind: 'text',
      text: '지출 · 돌려받음',
    })
  })

  it('금액 값은 환불 구분을 함께 준다(강조색 +)', () => {
    const back = { ...lunch, refundKind: 'REIMBURSEMENT' as const }
    expect(compareRows({ ...back, amount: 30000 }, back, names, '2026-11-26', fresh)).toEqual([
      {
        field: 'amount',
        name: '금액',
        latest: { kind: 'amount', type: 'EXPENSE', refundKind: 'REIMBURSEMENT', value: 30000 },
        mine: { kind: 'amount', type: 'EXPENSE', refundKind: 'REIMBURSEMENT', value: 25000 },
      },
    ])
  })
})

/*
 * 결제한 사람 줄(N-04 (2), #732). 줄 이름은 D-04 칸 이름과 같다(일반 지출 "결제한 사람", 수입·환불·돌려받음 "받은 사람"). 최신 내용은
 * 거래 응답의 이름(탈퇴는 "탈퇴한 사용자", #696), 내 입력은 구성원 목록의 이름이고 목록에 없으면 "나간 구성원"이다. 빈 칸(고르지 않음)은
 * 새 입력이면 나, 수정이면 저장된 사람이다(#628). 이체는 줄이 없다.
 */
describe('결제한 사람 줄(N-04 (2), #732)', () => {
  const text = (value: CompareValue) => (value.kind === 'text' ? value.text : value.value)
  const rowsOf = (latest: TransactionValues, mine: TransactionValues, payers: PayerNames = fresh) =>
    compareRows(latest, mine, names, '2026-11-26', payers).map((row) => [row.name, text(row.latest), text(row.mine)])
  const withPayer = (paidBy: string, changes: Partial<TransactionValues> = {}) => ({ ...lunch, ...changes, paidBy })

  it('결제한 사람만 다르면 그 줄 하나다. 최신 내용은 거래의 이름, 내 입력은 구성원의 이름이다', () => {
    expect(rowsOf(withPayer(partner.id), withPayer(viewer.id), { ...fresh, latest: partner })).toEqual([
      ['결제한 사람', '박서준', '이하늘'],
    ])
  })

  it('메모 다음 줄이다', () => {
    const rows = rowsOf(withPayer(partner.id, { memo: '다른 메모' }), withPayer(viewer.id), { ...fresh, latest: partner })
    expect(rows.map(([name]) => name)).toEqual(['메모', '결제한 사람'])
  })

  it.each([
    ['수입', { type: 'INCOME' as const }],
    ['환불', { refundKind: 'REFUND' as const }],
    ['돌려받음', { refundKind: 'REIMBURSEMENT' as const }],
  ])('%s은 "받은 사람"이다', (_, changes) => {
    expect(rowsOf(withPayer(partner.id, changes), withPayer(me.id, changes), { ...fresh, latest: partner })).toEqual([
      ['받은 사람', '박서준', '김하나'],
    ])
  })

  it('최신 내용의 사람이 탈퇴했으면(null) "탈퇴한 사용자"다', () => {
    expect(rowsOf(withPayer(''), withPayer(viewer.id), { ...fresh, latest: null })).toEqual([
      ['결제한 사람', '탈퇴한 사용자', '이하늘'],
    ])
  })

  it('내 입력의 사람이 지금 구성원이 아니면 "나간 구성원"이다', () => {
    expect(rowsOf(withPayer(me.id), withPayer('user-9'))).toEqual([['결제한 사람', '김하나', '나간 구성원']])
  })

  it('새 입력의 빈 칸은 나다. 저장된 사람이 나면 줄이 없고, 아니면 내 이름이다', () => {
    expect(rowsOf(withPayer(me.id), withPayer(''))).toEqual([])
    expect(rowsOf(withPayer(partner.id), withPayer(''), { ...fresh, latest: partner })).toEqual([
      ['결제한 사람', '박서준', '김하나'],
    ])
  })

  it('구성원 목록을 받기 전이면 나는 내 정보의 이름이다', () => {
    const payers: PayerNames = { latest: partner, mine: { members: undefined, kept: undefined, me: me.id, known: [me] } }
    expect(rowsOf(withPayer(partner.id), withPayer(''), payers)).toEqual([['결제한 사람', '박서준', '김하나']])
  })

  it('수정의 빈 칸은 저장된 사람이다. 탈퇴한 사람(null)이면 "탈퇴한 사용자"이고, 최신 내용도 탈퇴한 사람이면 줄이 없다', () => {
    const edited: PayerNames = { latest: partner, mine: { ...fresh.mine, kept: null } }
    expect(rowsOf(withPayer(partner.id), withPayer(''), edited)).toEqual([['결제한 사람', '박서준', '탈퇴한 사용자']])
    expect(rowsOf(withPayer(''), withPayer(''), { ...edited, latest: null })).toEqual([])
  })

  it('수정에서 저장된 사람이 나갔으면 내 입력은 거래의 이름이다(D-04 칸과 같다)', () => {
    const left = { id: 'user-9', displayName: '최나간' }
    const edited: PayerNames = { latest: partner, mine: { ...fresh.mine, kept: left } }
    expect(rowsOf(withPayer(partner.id), withPayer(left.id), edited)).toEqual([['결제한 사람', '박서준', '최나간']])
  })

  it('이체는 줄이 없다', () => {
    expect(rowsOf(saving, { ...saving, memo: '여행' }, { ...fresh, latest: null })).toEqual([['메모', '비상금', '여행']])
  })
})
