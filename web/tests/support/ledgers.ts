import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import { ledgerIdOf, ledgerNameOf, meOf, type Backend } from './backend'
import { problem } from './problem'

type Respond = () => Response | Promise<Response>

export interface LedgerItem {
  id: string
  name: string
  role: string
  memberCount: number
}

/** 테스트에서 쓰는 다른 장부의 id. 서버처럼 UUID다 */
export function otherLedgerId(index: number): string {
  return `0e0e0e0e-0000-4000-8000-${String(index).padStart(12, '0')}`
}

/**
 * 장부 목록(GET /api/v1/ledgers), 만들기(POST), 이름 바꾸기(PUT)가 되는 가짜 서버. 내 정보의 장부도 같은 목록으로 답한다.
 * 만들면 목록 끝에 소유자로 더한다(서버는 들어온 순이다).
 */
export function startLedgers(server: SetupServer, backend: Backend, user = 'user-1') {
  const ledgers = {
    items: [{ id: ledgerIdOf(user), name: ledgerNameOf(user), role: 'OWNER', memberCount: 1 }] as LedgerItem[],
    /** 받은 만들기 요청의 본문 */
    created: [] as unknown[],
    /** 받은 이름 바꾸기 요청: [장부 id, 본문] */
    renamed: [] as [string, unknown][],
    listRequests: 0,
    listResponse: undefined as Respond | undefined,
    createResponse: undefined as Respond | undefined,
    renameResponse: undefined as Respond | undefined,
    /** 받은 나가기 요청의 장부 id */
    left: [] as string[],
    leaveResponse: undefined as Respond | undefined,
  }
  const item = (ledger: LedgerItem) => ({ ...ledger, deletedAt: null, purgeAt: null })
  backend.meResponse = () =>
    HttpResponse.json({ ...meOf(user), ledgers: ledgers.items.map(({ id, name, role }) => ({ id, name, role })) })
  server.use(
    http.get('/api/v1/ledgers', ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      ledgers.listRequests++
      return ledgers.listResponse?.() ?? HttpResponse.json({ items: ledgers.items.map(item) })
    }),
    http.post('/api/v1/ledgers', async ({ request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const body = (await request.json()) as { name: string }
      ledgers.created.push(body)
      if (ledgers.createResponse) return ledgers.createResponse()
      const made = { id: otherLedgerId(100 + ledgers.created.length), name: body.name, role: 'OWNER', memberCount: 1 }
      ledgers.items.push(made)
      return HttpResponse.json(item(made), { status: 201 })
    }),
    http.put('/api/v1/ledgers/:ledgerId', async ({ params, request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const body = (await request.json()) as { name: string }
      ledgers.renamed.push([params.ledgerId as string, body])
      if (ledgers.renameResponse) return ledgers.renameResponse()
      const ledger = ledgers.items.find(({ id }) => id === params.ledgerId)!
      ledger.name = body.name
      return HttpResponse.json(item(ledger))
    }),
    http.post('/api/v1/ledgers/:ledgerId/leave', ({ params, request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      ledgers.left.push(params.ledgerId as string)
      if (ledgers.leaveResponse) return ledgers.leaveResponse()
      ledgers.items = ledgers.items.filter(({ id }) => id !== params.ledgerId)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return ledgers
}

export type Ledgers = ReturnType<typeof startLedgers>
