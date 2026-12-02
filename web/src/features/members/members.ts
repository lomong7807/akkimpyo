import { queryOptions } from '@tanstack/react-query'
import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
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

/** 장부의 구성원 목록. 기기에 남기지 않는다(L-05 네트워크 오류). 404이면 그 장부를 볼 수 없게 된 것이다 */
export function membersQuery(ledgerId: string) {
  return queryOptions({ queryKey: membersKey(ledgerId), queryFn: () => fetchMembers(ledgerId), meta: LEDGER_LIST })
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

const roleTexts: Record<string, string> = { OWNER: '소유자', MEMBER: '편집 가능' }

/** 권한의 글자. 모르는 값은 보기 전용처럼 다룬다(canEdit) */
export function memberRoleText(role: string): string {
  return roleTexts[role] ?? '보기 전용'
}
