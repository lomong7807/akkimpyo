import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { isDate } from '../../lib/calendarDate'

/** 탈퇴에 걸린 장부(#502) */
export interface AffectedLedger {
  id: string
  name: string
  memberCount: number
}

/** 탈퇴 사전 검사(GET /me/withdrawal). 막는 장부가 있으면 신청할 수 없다 */
export interface WithdrawalPreview {
  /** 다른 구성원이 있는 내 소유 장부. 소유권을 넘기거나 삭제해야 탈퇴할 수 있다 */
  blockingLedgers: AffectedLedger[]
  /** 나 혼자 쓰는 장부. 계정과 함께 삭제된다 */
  soloLedgers: AffectedLedger[]
  /** 지금 신청하면 계정이 지워지기 전 마지막 날(서울 날짜) */
  lastDay: string
}

export async function fetchWithdrawalPreview(): Promise<WithdrawalPreview> {
  const body = await request<Partial<WithdrawalPreview> | null>('/me/withdrawal')
  const { blockingLedgers, soloLedgers, lastDay } = body ?? {}
  if (!isLedgers(blockingLedgers) || !isLedgers(soloLedgers) || typeof lastDay !== 'string' || !isDate(lastDay)) {
    throw ApiError.unreadable()
  }
  return { blockingLedgers, soloLedgers, lastDay }
}

/** 탈퇴를 신청한다(POST /auth/withdrawal). 계정이 지워지기 전 마지막 날을 준다. 서버는 이 계정의 모든 로그인을 끊는다 */
export async function requestWithdrawal(password: string): Promise<string> {
  const body = await request<{ lastDay?: unknown } | null>('/auth/withdrawal', { method: 'POST', body: { password } })
  const lastDay = body?.lastDay
  if (typeof lastDay !== 'string' || !isDate(lastDay)) throw ApiError.unreadable()
  return lastDay
}

function isLedgers(value: unknown): value is AffectedLedger[] {
  return Array.isArray(value) && value.every(isLedger)
}

function isLedger(value: Partial<AffectedLedger> | null): boolean {
  return typeof value?.id === 'string' && typeof value.name === 'string' && Number.isInteger(value.memberCount)
}
