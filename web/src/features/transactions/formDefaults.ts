import { accountTypes, isHidden, type Account } from '../accounts/accounts'
import type { Category, CategoryKind } from '../categories/categories'
import { readLastAccount } from './lastAccount'

/**
 * 계좌 칸의 기본값(D-04 칸별 기본값, F-102). 이 사용자가 이 장부에서 마지막으로 쓴 계좌이고, 기록이 없거나 쓸 수 없으면
 * 계좌 목록(G-01)의 첫 계좌다. 숨긴 계좌는 고를 수 없어 둘 다에서 뺀다(P-220). 고를 계좌가 하나도 없으면 빈 글자다.
 */
export function defaultAccountOf(owner: { userId: string | undefined; ledgerId: string }, accounts: Account[]): string {
  const visible = accounts.filter((account) => !isHidden(account))
  const ordered = accountTypes.flatMap((type) => visible.filter((account) => account.type === type))
  return readLastAccount(owner, ordered.map(({ id }) => id)) ?? ordered[0]?.id ?? ''
}

/**
 * 새 목록을 받았을 때의 계좌 기본값. 기기 사본으로 먼저 정한 기본값이 새 목록에서도 보이는 계좌이면 그대로 두고,
 * 숨겨졌거나 지워졌거나 아직 정하지 않았으면 다시 정한다(F-102). 사용자가 고른 값은 기본값이 아니라 바뀌지 않는다.
 */
export function refreshedDefaultAccount(
  owner: { userId: string | undefined; ledgerId: string },
  accounts: Account[],
  current: string | undefined,
): string {
  const kept = accounts.some((account) => account.id === current && !isHidden(account))
  return kept && current !== undefined ? current : defaultAccountOf(owner, accounts)
}

/** 그 장부의 미분류 카테고리(시스템 카테고리)인지. 서버는 미분류로 저장한 거래에 이 id를 준다(#15). */
export function isUncategorized(categories: Category[], id: string): boolean {
  return categories.some((category) => category.system && category.id === id)
}

/** 고른 카테고리의 구분. 목록에 없으면 없다. */
export function categoryKindOf(categories: Category[] | undefined, id: string): CategoryKind | undefined {
  return categories?.find((category) => category.id === id || category.children.some((child) => child.id === id))
    ?.kind
}
