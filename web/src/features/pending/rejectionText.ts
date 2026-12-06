import type { Rejection } from '../../device/pendingQueue'
import { goneReference } from '../transactions/transactionRejection'

/*
 * 보낼 수 없음인 줄의 거부 이유(B-05 (6), P-226, ADR 006 결정 3). 문구는 화면설계서 B-05 "거부 이유 문구" 표와 designer #236 답이다.
 * 장부에서 나감·내보내짐과 장부 삭제는 서버가 같은 403 NO_LONGER_MEMBER로 답해(계약 PR #602) 앞의 문구 하나로 보인다.
 */

export const ACCOUNT_GONE = '계좌가 삭제되어 보낼 수 없어요. 다른 계좌를 골라 보내 주세요.'
export const CATEGORY_GONE = '카테고리가 삭제되어 보낼 수 없어요. 다른 카테고리를 골라 보내 주세요.'
export const INVALID_VALUE = '입력한 값을 저장할 수 없어요. 고쳐서 보내 주세요.'
/**
 * current가 없는 409 ID_CONFLICT(다른 장부의 id, 남이 만든 거래, 완전히 지운 거래). 사용자는 id를 모른다(designer #236).
 * 고쳐서 보내기가 새 거래 id로 보낸다(ADR 006 결정 3, designer #237 D2)
 */
export const TAKEN_ID = '이미 있는 다른 거래와 겹쳐 보낼 수 없어요. 고쳐서 보내면 새 거래로 보내요.'
/** current가 있는 409 ID_CONFLICT. 그 줄의 "비교해서 고르기"(#280)로 고른다(designer #280) */
export const DIFFERENT_CONTENT = '이미 저장된 거래와 내용이 달라 보낼 수 없어요. 비교해서 골라 주세요.'

/** 장부에서 나갔거나 내보내졌거나 장부가 삭제됐다(403 NO_LONGER_MEMBER, P-310) */
export const NO_LONGER_MEMBER = '이 장부의 구성원이 아니어서 보낼 수 없어요. 다른 장부로 바꿔 보내거나 버려 주세요.'
/** 보기 전용으로 바뀌었다(403 FORBIDDEN, F-810) */
export const BECAME_VIEWER = '이 장부에서 보기 전용이 되어 보낼 수 없어요. 다른 장부로 바꿔 보내거나 버려 주세요.'

/** 장부 거부인데 고를 다른 장부가 없을 때 끝 문장(designer 결정 2026-12-02, #102) */
const DISCARD_ONLY = '버려 주세요.'

/** 장부 권한으로 거부됐다. 같은 장부로는 다시 거부되므로 다른 장부로 바꿔 보낸다(F-108, #623) */
export function isLedgerRejection(code: string): boolean {
  return code === 'NO_LONGER_MEMBER' || code === 'FORBIDDEN'
}

/**
 * 서버 응답의 code와 칸에서 (6)의 문구. 장부 거부인데 고를 다른 장부(편집 이상)가 없으면(`movable` false) 할 수 없는 일을 권하지
 * 않도록 끝 문장을 "버려 주세요."로 바꾼다(designer #102)
 */
export function rejectionText(
  { code, fieldErrors, current }: Pick<Rejection, 'code' | 'fieldErrors' | 'current'>,
  movable = true,
): string {
  if (isLedgerRejection(code)) {
    const text = code === 'NO_LONGER_MEMBER' ? NO_LONGER_MEMBER : BECAME_VIEWER
    return movable ? text : text.replace(/다른 장부로 바꿔 보내거나 버려 주세요\.$/, DISCARD_ONLY)
  }
  if (code === 'ID_CONFLICT') return current === undefined ? TAKEN_ID : DIFFERENT_CONTENT
  const gone = goneReference(code, fieldErrors)
  if (gone === 'account') return ACCOUNT_GONE
  if (gone === 'category') return CATEGORY_GONE
  return INVALID_VALUE
}
