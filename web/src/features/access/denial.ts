import { createContext } from 'react'
import { ApiError } from '../../api/apiError'

/**
 * 접근 권한 없음(N-02, F-906)의 두 경우(P-903, 계약 PR #602 5절).
 * - ledger: 장부를 볼 수 없다. 나갔거나 내보내졌거나 장부가 삭제됐다(403 NO_LONGER_MEMBER)
 * - action: 구성원이지만 권한이 모자란 동작이다(403 FORBIDDEN, 보기 전용이 주소로 연 입력 화면)
 */
export type Denial = 'ledger' | 'action'

/** 서버가 거부한 까닭이 N-02이면 그 경우. 다른 403(다른 출처 등)과 그 밖의 실패는 없다 */
export function denialOf(error: unknown): Denial | undefined {
  if (!(error instanceof ApiError) || error.status !== 403) return undefined
  if (error.code === 'NO_LONGER_MEMBER') return 'ledger'
  if (error.code === 'FORBIDDEN') return 'action'
  return undefined
}

/** 로그인 한 번 동안 N-02를 보일지. 캐시가 거부 응답을 받으면 쓰고 공통 틀이 읽는다 */
export interface DenialStore {
  get: () => Denial | undefined
  set: (denial: Denial | undefined) => void
  subscribe: (listener: () => void) => () => void
}

export function createDenialStore(): DenialStore {
  let current: Denial | undefined
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set(denial) {
      // 장부를 볼 수 없다는 것이 권한이 모자란 동작보다 앞선다
      const next = denial === undefined || current !== 'ledger' ? denial : current
      if (next === current) return
      current = next
      listeners.forEach((listener) => listener())
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const DenialContext = createContext<DenialStore | undefined>(undefined)
