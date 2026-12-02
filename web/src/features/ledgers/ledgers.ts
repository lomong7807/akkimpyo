import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { currentUserId, sessionUserId } from '../../api/session'
import { readCopy, saveCopy, USER_SCOPE } from '../../device/copies'
import { now } from '../../lib/clock'
import { deviceKey } from '../me/deviceKey'
import type { Ledger } from '../me/me'

/*
 * 내가 속한 장부 목록(계약 docs/dev/phase2-contract.md 2절의 GET /api/v1/ledgers). 내 정보에 없는 구성원 수가 있다.
 * 받을 때마다 사용자 단위 기기 사본으로 남겨, 연결이 없어도 장부 전환기(B-02)가 보이고 장부를 바꾼다(F-803, P-902).
 */

export interface LedgerSummary extends Ledger {
  memberCount: number
}

export const LEDGERS_KEY = ['ledgers']

const roleTexts: Record<string, string> = { OWNER: '소유자', MEMBER: '편집 가능' }

/** 내 권한의 글자. 모르는 값은 보기 전용처럼 다룬다(canEdit) */
export function roleText(role: string): string {
  return roleTexts[role] ?? '보기 전용'
}

/** 받은 목록을 그 사용자의 사본으로 남긴다. 보낼 때와 받은 뒤의 사용자가 같을 때만 남긴다. */
export async function fetchLedgers(): Promise<LedgerSummary[]> {
  const user = currentUserId()
  const ledgers = parseLedgers((await request<{ items?: unknown }>('/ledgers')).items)
  if (!ledgers) throw ApiError.unreadable()
  if (user !== undefined && currentUserId() === user) void saveCopy(user, USER_SCOPE, 'ledgers', ledgers, now()).catch(() => {})
  return ledgers
}

/** 장부를 만든다(L-02). 나는 소유자다. 같은 요청을 두 번 보내면 장부가 둘 생긴다 */
export async function createLedger(name: string): Promise<LedgerSummary> {
  const body = await request<Partial<LedgerSummary> | null>('/ledgers', { method: 'POST', body: { name } })
  if (!isLedger(body)) throw ApiError.unreadable()
  return body
}

function parseLedgers(value: unknown): LedgerSummary[] | undefined {
  return Array.isArray(value) && value.every(isLedger) ? value : undefined
}

function isLedger(value: Partial<LedgerSummary> | null): value is LedgerSummary {
  return [value?.id, value?.name, value?.role].every((field) => typeof field === 'string') && Number.isInteger(value?.memberCount)
}

/**
 * 보일 장부 목록. 서버의 값, 없으면 기기 사본이다. 둘 다 없고 받는 중이면 없다(뼈대). 받지 못했으면 `fallback`(내 정보의 장부,
 * 구성원 수 없음)이다.
 */
export function useLedgerList(fallback: readonly Ledger[]): (Ledger & { memberCount?: number })[] | undefined {
  const user = sessionUserId()
  const server = useQuery({ queryKey: LEDGERS_KEY, queryFn: fetchLedgers })
  const kept = useQuery({
    queryKey: deviceKey(user, 'ledgers'),
    queryFn: async () => parseLedgers((await readCopy(user!, USER_SCOPE, 'ledgers'))?.data) ?? null,
    enabled: user !== undefined,
    staleTime: Infinity,
  })
  const shown = server.data ?? kept.data
  if (shown) return shown
  return server.isError && !kept.isPending ? [...fallback] : undefined
}
