import { formatDate } from '../../lib/calendarDate'
import { wallTimeOf } from '../../lib/clock'
import { normalizeTime } from '../../lib/timeInput'
import type { NameBook } from './listedText'
import { payerLabelOf, payerNameOf, payerOf, WITHDRAWN, type PayerBook } from './payerText'
import { refundOf } from './refundText'
import { normalizePayee, transactionFields, type TransactionValues } from './transactionForm'
import type { Person, RefundKind, TransactionType } from './transactions'
import { typeTextOf } from './typeText'

/*
 * 수정 충돌 안내(N-04 (1)~(3), F-909)와 같은 거래를 다시 보낸 결과의 선택 판(ADR 006 결정 3)이 보이는 값.
 * 두 값이 다른지는 서버에 갈 값으로 본다(가맹점의 앞뒤 공백, 조합형 등은 같은 값). 수정에서 바꾼 것이 없는지 보는 것과 같다.
 */

/** 값이 없는 칸(N-04 (2)) */
export const NONE = '(없음)'

const UNCATEGORIZED = '미분류'
/** D-04 계좌 칸의 이름(TransactionFields와 같다) */
const accountNames = { EXPENSE: '계좌', INCOME: '들어온 계좌', TRANSFER: '보내는 계좌' } as const

type CompareField = 'type' | (typeof transactionFields)[number]

/** 비교 줄이 없는 칸. 다시 적용(reapplyMine)과 같은지 보기에는 들어간다 */
type RowlessField = 'refundKind'

/**
 * N-04 (2)의 순서. 유형은 선택 판에서 유형이 다를 때만 다르다(수정은 유형을 바꿀 수 없다, P-213).
 * 환불 구분은 따로 줄이 없고 "유형" 줄에 합쳐 "지출 · 환불"처럼 보인다(D-06 (2)와 같은 글자, planner 결정 #405).
 */
const compareOrder: Exclude<CompareField, RowlessField>[] = [
  'type',
  'amount',
  'occurredOn',
  'occurredTime',
  'accountId',
  'toAccountId',
  'categoryId',
  'payee',
  'memo',
  'paidBy',
]

const fieldNames: Record<Exclude<CompareField, 'accountId' | 'paidBy' | RowlessField>, string> = {
  type: '유형',
  amount: '금액',
  occurredOn: '날짜',
  occurredTime: '시각',
  toAccountId: '받는 계좌',
  categoryId: '카테고리',
  payee: '가맹점/내용',
  memo: '메모',
}

/** 비교 줄의 한 값. 금액은 그 거래의 유형과 환불 구분으로 색과 부호를 정한다(00-common 2.2). */
export type CompareValue =
  | { kind: 'text'; text: string }
  | { kind: 'amount'; type: TransactionType; refundKind: RefundKind | null; value: number }

/** 결제한 사람 줄(#732)의 이름을 찾는 곳 */
export interface PayerNames {
  /** 최신 내용(선택 판은 저장된 내용)의 거래 응답의 사람. 탈퇴는 null이다(#696) */
  latest: Person | null | undefined
  /** 내 입력의 사람을 정하고 이름을 찾는 곳. 빈 칸은 새 입력이면 나, 수정이면 저장된 사람이다(#628) */
  mine: PayerBook
}

export interface CompareRow {
  field: Exclude<CompareField, RowlessField>
  /** 항목 이름. 칸의 이름과 같다 */
  name: string
  latest: CompareValue
  mine: CompareValue
}

/**
 * 두 값이 다른 항목만 N-04 (2)의 순서로 준다. `latest`는 최신 내용(선택 판은 저장된 내용), `mine`은 내 입력이다.
 * 둘 다 검사에 맞은 값이어야 한다. `today`는 날짜를 보일 때의 기준(올해면 연도를 쓰지 않는다)이다.
 * 결제한 사람은 내 입력의 빈 칸을 정한 사람(새 입력은 나, 수정은 저장된 사람)으로 견준다. 이름은 `payers`에서 찾는다.
 */
export function compareRows(
  latest: TransactionValues,
  mine: TransactionValues,
  names: NameBook,
  today: string,
  payers: PayerNames,
): CompareRow[] {
  const payer = payerOf(mine.paidBy, payers.mine)
  const chosen = { ...mine, paidBy: payer ?? '' }
  const payerNames = {
    latest: payers.latest === null ? WITHDRAWN : (payers.latest?.displayName ?? NONE),
    mine: payerNameOf(payer, payers.mine),
  }
  return compareOrder
    .filter((field) => contentOf(latest, field) !== contentOf(chosen, field))
    .map((field) => ({
      field,
      name: rowNameOf(field, latest, mine),
      latest: shownOf(latest, field, names, today, payerNames.latest),
      mine: shownOf(mine, field, names, today, payerNames.mine),
    }))
}

/**
 * "내 입력 다시 적용"(F-909, ADR 006 결정 5): 최신 내용 위에 내가 바꾼 칸(연 때의 값과 달라진 칸)만 얹는다.
 * 얹는 값은 내가 쓴 글자 그대로다. `opened`는 고치기 시작한 때의 값이다. 이 기기에 남겼다 채운 입력이면 남길 때 함께 남긴
 * 연 때의 값이다(#266). 다시 연 때 받은 값을 주면 그사이 다른 기기가 고친 칸도 내가 바꾼 칸으로 본다.
 */
export function reapplyMine(
  opened: TransactionValues,
  mine: TransactionValues,
  latest: TransactionValues,
): TransactionValues {
  const merged = { ...latest }
  for (const field of transactionFields) {
    if (contentOf(opened, field) !== contentOf(mine, field)) Object.assign(merged, { [field]: mine[field] })
  }
  return merged
}

/**
 * N-04 (1)의 보조 글자. 받은 최신 거래를 고친 시각(서버가 기록한 UTC)을 기기의 시간대로 보인다. 오늘이면 시각만,
 * 아니면 날짜와 시각이다(00-common 3.2). `today`는 기기의 오늘이다.
 */
export function updatedTextOf(updatedAt: string, today: string): string {
  const { date, time } = wallTimeOf(Date.parse(updatedAt))
  const when = date === today ? time : `${formatDate(date, today)} ${time}`
  return `${when}에 고친 내용이 최신이에요`
}

function rowNameOf(field: CompareRow['field'], latest: TransactionValues, mine: TransactionValues): string {
  if (field === 'accountId') return accountNameOf(latest.type, mine.type)
  if (field === 'paidBy') return payerRowNameOf(latest, mine)
  return fieldNames[field]
}

/** 이체가 아닌 쪽의 D-04 칸 이름(일반 지출 "결제한 사람", 수입·환불·돌려받음 "받은 사람"). 두 쪽이 다르면 "결제한 사람" */
function payerRowNameOf(latest: TransactionValues, mine: TransactionValues): string {
  const labels = new Set([latest, mine].filter(({ type }) => type !== 'TRANSFER').map(payerLabelOf))
  return labels.size === 1 ? [...labels][0] : payerLabelOf({ type: 'EXPENSE', refundKind: null })
}

/** 두 유형이 같으면 그 유형의 계좌 칸 이름, 다르면 "계좌" */
function accountNameOf(latest: TransactionType, mine: TransactionType): string {
  return latest === mine ? accountNames[latest] : accountNames.EXPENSE
}

/** 서버에 갈 값(transactionForm의 toTransactionContent와 같은 다듬기). 그 유형에 없는 칸은 null이다. 미분류는 빈 글자다. */
function contentOf(values: TransactionValues, field: CompareField): string | number | null {
  const transfer = values.type === 'TRANSFER'
  switch (field) {
    case 'type': {
      const refund = refundOf(values)
      return refund === null ? values.type : `${values.type}:${refund}`
    }
    case 'refundKind':
      return refundOf(values)
    case 'amount':
      return values.amount ?? null
    case 'occurredOn':
    case 'accountId':
      return values[field]
    case 'occurredTime':
      return values.occurredTime === '' ? null : normalizeTime(values.occurredTime)
    case 'toAccountId':
      return transfer ? values.toAccountId : null
    case 'categoryId':
      return transfer ? null : values.categoryId
    case 'payee': {
      const payee = transfer ? '' : normalizePayee(values.payee)
      return payee === '' ? null : payee
    }
    case 'memo':
      return values.memo === '' ? null : values.memo.normalize('NFC')
    case 'paidBy':
      return transfer || values.paidBy === '' ? null : values.paidBy
  }
}

/** `payer`는 그 쪽 결제한 사람의 이름이다 */
function shownOf(
  values: TransactionValues,
  field: CompareRow['field'],
  names: NameBook,
  today: string,
  payer: string,
): CompareValue {
  if (field === 'amount') {
    return { kind: 'amount', type: values.type, refundKind: refundOf(values), value: values.amount ?? 0 }
  }
  return { kind: 'text', text: textOf(values, field, names, today, payer) }
}

function textOf(
  values: TransactionValues,
  field: Exclude<CompareRow['field'], 'amount'>,
  names: NameBook,
  today: string,
  payer: string,
): string {
  const content = contentOf(values, field)
  if (field === 'type') return typeTextOf(values)
  // 빈 칸이 탈퇴한 사람일 수 있어 값이 없는지는 보지 않는다
  if (field === 'paidBy') return values.type === 'TRANSFER' ? NONE : payer
  if (content === null) return NONE
  switch (field) {
    case 'occurredOn':
      return formatDate(values.occurredOn, today)
    case 'accountId':
    case 'toAccountId':
      return names.account(String(content)) ?? ''
    case 'categoryId':
      return content === '' ? UNCATEGORIZED : (names.categoryWithParent(String(content)) ?? '')
    default:
      return String(content)
  }
}
