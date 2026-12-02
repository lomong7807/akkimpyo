import type { RefundKind, TransactionType } from './transactions'

/* 환불·돌려받음(F-206, #405)을 보이는 글자와 금액의 색. 거래 줄, 상세, 비교 판이 함께 쓴다(00-common 2.2, D-06 (2)). */

/** 환불 구분을 가진 것: 받은 거래, 입력 값, 비교 판의 금액. 수입과 이체는 구분이 없다 */
export interface WithRefund {
  type: TransactionType
  refundKind?: RefundKind | null
}

/** 환불 구분의 이름. 칩과 D-04 (12) 고르기의 글자다 */
export const refundNames = { REFUND: '환불', REIMBURSEMENT: '돌려받음' } as const

const amountKinds = { EXPENSE: 'expense', INCOME: 'income', TRANSFER: 'transfer' } as const

/** 지출의 환불 구분. 일반 지출, 수입, 이체는 null이다. 구분이 생기기 전에 남긴 사본처럼 칸이 없어도 null이다 */
export function refundOf({ type, refundKind }: WithRefund): RefundKind | null {
  return type === 'EXPENSE' ? (refundKind ?? null) : null
}

/** 칩 글자 "환불"/"돌려받음". 환불이 아니면 없다 */
export function refundNameOf(transaction: WithRefund): string | undefined {
  const refund = refundOf(transaction)
  return refund === null ? undefined : refundNames[refund]
}

/** 금액의 색과 부호. 환불·돌려받음은 수입과 같은 강조색과 "+"다(00-common 2.2) */
export function amountKindOf(transaction: WithRefund): (typeof amountKinds)[TransactionType] {
  return refundOf(transaction) === null ? amountKinds[transaction.type] : 'income'
}
