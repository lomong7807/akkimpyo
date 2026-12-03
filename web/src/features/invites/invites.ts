import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { formatDate, today } from '../../lib/calendarDate'
import { wallTimeOf } from '../../lib/clock'
import { isUuid } from '../../lib/isUuid'
import { LEDGER_LIST, ledgerKey } from '../me/ledgerKey'
import { ledgerPath } from '../me/ledgerPath'

/*
 * 장부의 초대(계약 docs/dev/phase2-contract.md 3절, S7). 소유자만 쓴다.
 * 토큰과 코드는 메모리(조회 캐시와 화면 상태)에만 둔다. 주소(경로, 쿼리, 기록 상태), 기기 저장소, 남겨 두는 쓰던 내용에 넣지 않는다
 * (ADR 009 결정 7). 링크의 토큰은 `#` 뒤라 서버로 가지 않는다.
 */

export type InviteRole = 'MEMBER' | 'VIEWER'
export type InviteDays = 1 | 7 | 30

export interface Invite {
  id: string
  role: string
  token: string
  code: string
  /** 만료 시각(ISO 8601) */
  expiresAt: string
  joinedCount: number
}

/**
 * 장부의 쓸 수 있는 초대 목록(만료가 가까운 순). 받은 목록은 기기에 남기지 않는다. 404이면 그 장부를 볼 수 없게 된 것이고(LEDGER_LIST),
 * 거부(403)는 앱 전체 N-02로 넘기지 않고 보는 화면이 다룬다(otherLedger. 지금 장부가 아닌 장부의 설정(L-04)에서도 받는다)
 */
export function invitesQuery(ledgerId: string) {
  return {
    queryKey: ledgerKey(ledgerId, 'invites'),
    queryFn: () => fetchInvites(ledgerId),
    meta: { ...LEDGER_LIST, otherLedger: true },
  }
}

async function fetchInvites(ledgerId: string): Promise<Invite[]> {
  const { items } = await request<{ items?: unknown }>(ledgerPath(ledgerId, 'invites'))
  if (!Array.isArray(items) || !items.every(isInvite)) throw ApiError.unreadable()
  return items
}

/** 초대를 취소한다(L-07 (5)). 이미 쓸 수 없으면 409 INVALID_STATE다 */
export async function cancelInvite(ledgerId: string, inviteId: string): Promise<void> {
  // 서버가 준 id라도 요청 경로에 넣기 전에 본다(security #86 b)
  if (!isUuid(inviteId)) throw ApiError.unreadable()
  await request(ledgerPath(ledgerId, `invites/${inviteId}/cancel`), { method: 'POST' })
}

/** 초대를 만든다(L-06). 두 번 보내면 초대가 둘 생긴다 */
export async function createInvite(ledgerId: string, role: InviteRole, expiresInDays: InviteDays): Promise<Invite> {
  const body = await request<unknown>(ledgerPath(ledgerId, 'invites'), { method: 'POST', body: { role, expiresInDays } })
  if (!isInvite(body)) throw ApiError.unreadable()
  return body
}

function isInvite(value: unknown): value is Invite {
  const invite = value as Partial<Invite> | null
  return (
    [invite?.id, invite?.role, invite?.token, invite?.code, invite?.expiresAt].every((field) => typeof field === 'string') &&
    !Number.isNaN(Date.parse(invite!.expiresAt!)) &&
    Number.isInteger(invite?.joinedCount)
  )
}

/** 초대 링크(L-06 (5)). 토큰은 `#` 뒤에 둔다 */
export function inviteLink(token: string): string {
  return `${location.origin}/invite#${token}`
}

/** 초대의 권한 글자 */
export function inviteRoleText(role: string): string {
  return role === 'MEMBER' ? '편집 가능' : '보기 전용'
}

/** 만료 일시를 기기의 시간대로("12월 9일 (수) 14:30", 다른 해면 "2027년 1월 1일 14:30", 00-common 3.2) */
export function expiryText(expiresAt: string): string {
  const { date, time } = wallTimeOf(Date.parse(expiresAt))
  return `${formatDate(date, today())} ${time}`
}
