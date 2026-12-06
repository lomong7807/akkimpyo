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

/** 화면이 그 자리에서 다루는 거부. 앱 전체 N-02로 넘기지 않으려고 ApiError가 아닌 오류로 바꾼다(queryClient의 동작 거부 알림) */
export class DeniedHere extends Error {
  constructor(readonly denial: Denial) {
    super(denial)
  }
}

/**
 * 지금 장부가 아닌 장부를 볼 수 없게 됐으면(NO_LONGER_MEMBER) 그 화면이 그 자리에 알리도록 DeniedHere로 바꾼다. 지금 장부면
 * 다른 화면처럼 앱 전체 N-02이므로 그대로 둔다(designer #102, #711)
 */
export function goneHere(error: unknown, current: boolean): unknown {
  return !current && denialOf(error) === 'ledger' ? new DeniedHere('ledger') : error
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

/**
 * 막을지 연 뒤에야 아는 화면이 그 주소의 `location.key`로 부른다. 공통 틀이 그 주소 동안 화면 대신 접근 권한 없음(N-02)을 보인다.
 * 보통은 editOnly처럼 지금 장부를 쓸 수 없을 때만 막는다(고쳐서 보내기, #623). `always`면 지금 장부와 상관없이 막는다
 * (주소의 장부에서 소유자가 아닌 사람의 초대 만들기, #625)
 */
export const BlockScreenContext = createContext<(blocked: BlockedScreen) => void>(() => {})

export interface BlockedScreen {
  key: string
  always?: boolean
}

/** N-02 화면에 넘기는 것. 화면 코드를 따로 실어(첫 화면 JS) props 대신 이것으로 받는다 */
export interface DenialShown {
  denial: Denial
  /** 장부를 바꾼 뒤 갈 곳. 장부 단위 화면이면 그 화면, 항목 화면이면 지금 탭의 첫 화면이다(N-02 (2), 0.1 장부 전환 규칙) */
  afterSwitch: string
  /** "돌아가기"가 이전 화면을 적던 그대로 다시 보인다. 없으면 이전 기록으로 가고, 기록이 없으면 홈으로 간다 */
  onBack?: () => void
}

export const DenialShownContext = createContext<DenialShown>({ denial: 'action', afterSwitch: '/home' })
