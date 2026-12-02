import { refundNameOf, type WithRefund } from './refundText'

/* 상세(D-06)와 비교 판(#239)의 유형 글자. 홈의 거래 줄은 쓰지 않아 refundText.ts와 나눠 첫 화면 JS에 들지 않게 한다(#692). */

const typeNames = { EXPENSE: '지출', INCOME: '수입', TRANSFER: '이체' } as const

/** D-06 (2)의 유형 글자: "지출", "지출 · 환불", "지출 · 돌려받음", "수입", "이체" */
export function typeTextOf(transaction: WithRefund): string {
  const name = refundNameOf(transaction)
  return name === undefined ? typeNames[transaction.type] : `${typeNames.EXPENSE} · ${name}`
}
