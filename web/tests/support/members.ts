import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { Backend } from './backend'
import { problem } from './problem'

type Respond = () => Response | Promise<Response>

export interface MemberItem {
  id: string
  displayName: string
  role: 'OWNER' | 'MEMBER' | 'VIEWER'
  email: string | null
  joinedAt: string
}

/** 테스트에서 쓰는 구성원의 사용자 id. 서버처럼 UUID다 */
export function memberId(index: number): string {
  return `0b0b0b0b-0000-4000-8000-${String(index).padStart(12, '0')}`
}

/** 구성원 한 사람(계약 3절). 이메일은 소유자가 볼 때만 온다 */
export function memberOf(id: string, displayName: string, role: MemberItem['role'], email: string | null = null): MemberItem {
  return { id, displayName, role, email, joinedAt: '2026-11-01T00:00:00Z' }
}

/**
 * 구성원 목록(GET /api/v1/ledgers/{id}/members)이 되는 가짜 서버. 서버처럼 소유자를 맨 위에, 나머지는 들어온 순으로 둔
 * `items`를 그대로 준다. 처음에는 로그인한 사용자(user-1) 혼자 소유자다.
 */
export function startMembers(server: SetupServer, backend: Backend) {
  const members = {
    items: [memberOf('user-1', 'user-1의 이름', 'OWNER', 'user-1@example.com')] as MemberItem[],
    /** 목록을 요청받은 장부 id */
    requests: [] as string[],
    /** 정해 두면 목록에 그 응답을 준다 */
    response: undefined as Respond | undefined,
  }
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/members', ({ request, params }) => {
      members.requests.push(String(params.ledgerId))
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      return members.response?.() ?? HttpResponse.json({ items: members.items })
    }),
  )
  return members
}

export type Members = ReturnType<typeof startMembers>
