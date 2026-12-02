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
  /** `ledgerId`는 거부된 장부 경로 조회의 장부다. 현재 장부가 아닌 장부의 거부는 N-02로 보이지 않는다(architect #623) */
  set: (denial: Denial | undefined, ledgerId?: string) => void
  subscribe: (listener: () => void) => () => void
  /** 공통 틀이 정한 현재 장부 */
  showLedger: (ledgerId: string | undefined) => void
}

export function createDenialStore(): DenialStore {
  let current: Denial | undefined
  let shown: string | undefined
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    showLedger(ledgerId) {
      shown = ledgerId
    },
    set(denial, ledgerId) {
      if (ledgerId !== undefined && shown !== undefined && ledgerId !== shown) return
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

/**
 * 편집 이상만 쓰는지 연 뒤에야 아는 화면(고쳐서 보내기, #623)이 보기 전용에게 막을 때 부른다. 공통 틀이 그 주소 동안 editOnly처럼
 * 화면 대신 접근 권한 없음(N-02)을 보인다
 */
export const ViewOnlyBlockContext = createContext<() => void>(() => {})

/** N-02 화면에 넘기는 것. 화면 코드를 따로 실어(첫 화면 JS) props 대신 이것으로 받는다 */
export interface DenialShown {
  denial: Denial
  /** 장부를 바꾼 뒤 갈 곳. 장부 단위 화면이면 그 화면, 항목 화면이면 지금 탭의 첫 화면이다(N-02 (2), 0.1 장부 전환 규칙) */
  afterSwitch: string
  /** "돌아가기"가 이전 화면을 적던 그대로 다시 보인다. 없으면 이전 기록으로 가고, 기록이 없으면 홈으로 간다 */
  onBack?: () => void
}

export const DenialShownContext = createContext<DenialShown>({ denial: 'action', afterSwitch: '/home' })
