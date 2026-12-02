import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { Backend } from './backend'
import { nowOnDevice } from './clock'
import { problem } from './problem'

type Respond = () => Response | Promise<Response>

export interface InviteItem {
  id: string
  role: string
  token: string
  code: string
  expiresAt: string
  createdAt: string
  joinedCount: number
}

const DAY = 24 * 60 * 60 * 1000

/** 테스트의 초대. 토큰과 코드는 지어낸 값이고 번호마다 다르다 */
export function inviteOf(index: number, fields: Partial<InviteItem> = {}): InviteItem {
  return {
    id: `0f0f0f0f-0000-4000-8000-${String(index).padStart(12, '0')}`,
    role: 'MEMBER',
    token: `TestToken${index}Rk4vN8qT2wXz`,
    code: `TESTC${String(index).padStart(3, '0')}`,
    expiresAt: new Date(nowOnDevice() + 7 * DAY).toISOString(),
    createdAt: new Date(nowOnDevice()).toISOString(),
    joinedCount: 0,
    ...fields,
  }
}

/**
 * 장부의 초대 목록(GET), 만들기(POST), 취소(POST .../cancel)가 되는 가짜 서버(계약 3절, S7). 장부마다 목록이 따로다.
 * 만들면 기기 시계의 지금에 고른 일수를 더한 만료로 목록에 더한다. 목록에 없는 초대의 취소는 409 INVALID_STATE다.
 */
export function startInvites(server: SetupServer, backend: Backend) {
  const invites = {
    /** 장부 id별 쓸 수 있는 초대 */
    byLedger: new Map<string, InviteItem[]>(),
    /** 받은 만들기 요청: [장부 id, 본문] */
    created: [] as [string, unknown][],
    /** 받은 취소 요청: [장부 id, 초대 id] */
    canceled: [] as [string, string][],
    listRequests: 0,
    listResponse: undefined as Respond | undefined,
    createResponse: undefined as Respond | undefined,
    cancelResponse: undefined as Respond | undefined,
  }
  const listOf = (ledgerId: string) => {
    if (!invites.byLedger.has(ledgerId)) invites.byLedger.set(ledgerId, [])
    return invites.byLedger.get(ledgerId)!
  }
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/invites', ({ params, request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      invites.listRequests++
      return invites.listResponse?.() ?? HttpResponse.json({ items: listOf(params.ledgerId as string) })
    }),
    http.post('/api/v1/ledgers/:ledgerId/invites', async ({ params, request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const ledgerId = params.ledgerId as string
      const body = (await request.json()) as { role: string; expiresInDays: number }
      invites.created.push([ledgerId, body])
      if (invites.createResponse) return invites.createResponse()
      const list = listOf(ledgerId)
      const made = inviteOf(100 + invites.created.length, {
        role: body.role,
        expiresAt: new Date(nowOnDevice() + body.expiresInDays * DAY).toISOString(),
      })
      list.push(made)
      return HttpResponse.json(made, { status: 201 })
    }),
    http.post('/api/v1/ledgers/:ledgerId/invites/:inviteId/cancel', ({ params, request }) => {
      if (!backend.userOf(request)) return problem(401, 'UNAUTHENTICATED')
      const ledgerId = params.ledgerId as string
      invites.canceled.push([ledgerId, params.inviteId as string])
      if (invites.cancelResponse) return invites.cancelResponse()
      const list = listOf(ledgerId)
      const index = list.findIndex(({ id }) => id === params.inviteId)
      if (index < 0) return problem(409, 'INVALID_STATE')
      list.splice(index, 1)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return invites
}

export type Invites = ReturnType<typeof startInvites>

/**
 * 기기에 남은 것(localStorage, sessionStorage, IndexedDB의 모든 저장소)을 한 글자로. 토큰과 코드가 남지 않았는지 본다
 * (ADR 009 결정 7). 서비스 워커의 캐시는 /api를 담지 않는다.
 */
export async function deviceStorageText(): Promise<string> {
  const parts: unknown[] = [{ ...localStorage }, { ...sessionStorage }]
  for (const { name } of await indexedDB.databases()) {
    if (!name) continue
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(name)
      opening.onsuccess = () => resolve(opening.result)
      opening.onerror = () => reject(opening.error)
    })
    for (const store of db.objectStoreNames) {
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const reading = db.transaction(store).objectStore(store).getAll()
        reading.onsuccess = () => resolve(reading.result)
        reading.onerror = () => reject(reading.error)
      })
      parts.push({ [`${name}/${store}`]: rows })
    }
    db.close()
  }
  return JSON.stringify(parts)
}
