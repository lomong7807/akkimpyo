import { queryOptions } from '@tanstack/react-query'
import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { isUuid } from '../../lib/isUuid'
import { ledgerKey, LEDGER_LIST } from '../me/ledgerKey'
import { ledgerPath } from '../me/ledgerPath'

/* 구성원의 경로와 필드 이름(docs/dev/phase2-contract.md 3절, 서버 S4·S6)은 이 파일에만 있다. */

/** 장부의 구성원 한 사람 */
export interface Member {
  /** 사용자 id(UUID) */
  id: string
  displayName: string
  /** OWNER, MEMBER(편집 가능), VIEWER(보기 전용) */
  role: string
  /** 요청한 사람이 소유자일 때만 온다 */
  email: string | null
}

/** 구성원을 바꾸거나 내보낸 뒤에는 이 키를 무효로 만든다 */
export function membersKey(ledgerId: string) {
  return ledgerKey(ledgerId, 'members')
}

/**
 * 장부의 구성원 목록. 기기에 남기지 않는다(L-05 네트워크 오류). 404이면 그 장부를 볼 수 없게 된 것이다.
 * 지금 장부가 아니면(`current`가 아니면) 볼 수 없게 된 것(403 NO_LONGER_MEMBER)을 화면이 그 자리에 알린다(meta.otherLedger, #711)
 */
export function membersQuery(ledgerId: string, current: boolean) {
  return queryOptions({
    queryKey: membersKey(ledgerId),
    queryFn: () => fetchMembers(ledgerId),
    meta: current ? LEDGER_LIST : { ...LEDGER_LIST, otherLedger: true },
  })
}

/** 서버는 소유자를 맨 위에, 나머지는 들어온 순으로 준다. 그 순서를 그대로 쓴다. 실패하면 ApiError를 던진다 */
async function fetchMembers(ledgerId: string): Promise<Member[]> {
  const body = await request<{ items?: unknown } | null | undefined>(ledgerPath(ledgerId, 'members'))
  const items = body?.items
  if (!Array.isArray(items) || !items.every(isMember)) throw ApiError.unreadable()
  return items.map(({ id, displayName, role, email }) => ({ id, displayName, role, email: email ?? null }))
}

function isMember(value: Partial<Member> | null): value is Member {
  return (
    [value?.id, value?.displayName, value?.role].every((field) => typeof field === 'string') &&
    (value?.email == null || typeof value.email === 'string')
  )
}

/** 구성원 한 사람의 경로. 사용자 id도 주소에 넣기 전에 UUID 모양인지 본다(security #86 b) */
function memberPath(ledgerId: string, userId: string, rest = ''): `/${string}` {
  if (!isUuid(userId)) throw ApiError.unreadable()
  return ledgerPath(ledgerId, `members/${userId}${rest}`)
}

/** 편집 가능과 보기 전용 사이에서 권한을 바꾼다(F-810). 서버는 바뀐 구성원을 주지만 화면은 보낸 권한으로 고치고 목록을 다시 받는다 */
export async function changeRole(ledgerId: string, userId: string, role: 'MEMBER' | 'VIEWER'): Promise<void> {
  await request<unknown>(memberPath(ledgerId, userId, '/role'), { method: 'PUT', body: { role } })
}

/** 구성원을 내보낸다(F-812, 204). 실패하면 ApiError를 던진다 */
export async function removeMember(ledgerId: string, userId: string): Promise<void> {
  await request<unknown>(memberPath(ledgerId, userId), { method: 'DELETE' })
}

/** 편집 가능 구성원에게 소유권을 넘긴다(F-811, 204). 나는 편집 가능이 된다. 실패하면 ApiError를 던진다 */
export async function transferOwnership(ledgerId: string, userId: string): Promise<void> {
  await request<unknown>(ledgerPath(ledgerId, 'transfer-ownership'), { method: 'POST', body: { userId } })
}

const roleTexts: Record<string, string> = { OWNER: '소유자', MEMBER: '편집 가능' }

/** 권한의 글자. 모르는 값은 보기 전용처럼 다룬다(canEdit) */
export function memberRoleText(role: string): string {
  return roleTexts[role] ?? '보기 전용'
}
