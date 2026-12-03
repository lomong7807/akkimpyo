import type { Person, RefundKind, TransactionType } from './transactions'

/*
 * 결제한 사람(F-205)의 칸 이름과 사람 이름. 입력 칸(D-04 (11), #628)과 수정 충돌 비교표(N-04 (2), #732)가 같이 쓴다.
 */

/** 거래의 사람 값이 null이다: 탈퇴했다(#696) */
export const WITHDRAWN = '탈퇴한 사용자'
/** 지금 구성원이 아닌데 이름을 모른다(#696, 계약 3절). 고쳐서 보내기는 쌓은 본문에 id만 있다 */
export const LEFT = '나간 구성원'

/** 칸 이름(D-04 (11)): 일반 지출은 "결제한 사람", 수입·환불·돌려받음은 "받은 사람"이다 */
export function payerLabelOf({ type, refundKind }: { type: TransactionType; refundKind: RefundKind | null }): string {
  return type === 'EXPENSE' && refundKind === null ? '결제한 사람' : '받은 사람'
}

/** 내 입력의 결제한 사람을 정하고 이름을 찾는 곳 */
export interface PayerBook {
  /** 지금 구성원(보기 전용 포함). 받기 전이거나 받지 못했으면 undefined */
  members: readonly Person[] | undefined
  /** 수정이면 저장된 거래의 사람(탈퇴는 null)이다. 새 입력은 undefined */
  kept: Person | null | undefined
  /** 로그인한 사용자 */
  me: string | undefined
  /** 구성원 목록 밖에서 이름을 아는 사람(그사이 나간 고른 사람, 내 정보의 나) */
  known?: readonly Person[]
}

/** 고른 사람. 빈 칸(고르지 않음)은 새 입력이면 나, 수정이면 저장된 사람(탈퇴는 null)이다. 보내지 않아 그대로 남는다 */
export function payerOf(value: string, { kept, me }: PayerBook): string | null | undefined {
  return value !== '' ? value : kept === undefined ? me : (kept?.id ?? null)
}

/**
 * 사람 이름. null은 "탈퇴한 사용자"다. 구성원 목록, 저장된 거래, 이름을 아는 사람 순으로 찾고, 없으면 "나간 구성원"이다.
 * 목록을 받기 전이면 모른다고 하지 않고 비워 둔다.
 */
export function payerNameOf(id: string | null | undefined, { members, kept, known = [] }: PayerBook): string {
  if (id === null) return WITHDRAWN
  const person = [...(members ?? []), ...(kept ? [kept] : []), ...known].find((each) => each.id === id)
  return person?.displayName ?? (members === undefined ? '' : LEFT)
}
