import { createContext, use } from 'react'
import type { SignIn } from '../features/auth/useLogin'
import type { SignUp } from '../features/auth/useSignup'
import type { Session } from './sessionState'

interface SessionControl {
  session: Session
  /** 로그인한다. 실패하면 ApiError를 던진다. */
  signIn: SignIn
  /** 가입하고 로그인한다. 실패하면 ApiError를 던진다. */
  signUp: SignUp
  /** 로그인 상태를 다시 확인한다. 진행 중인 확인이 있으면 같이 기다린다. */
  retry: () => void
  /** 탈퇴를 신청했다(M-05). 로그아웃을 보내지 않고 기기 데이터를 지운 뒤 로그인 화면에 lastDay를 알린다 */
  withdrew: (lastDay: string) => void
  /** 로그인이 탈퇴 유예를 취소했다는 토스트를 보였다(F-019). 다시 보이지 않게 지운다 */
  withdrawalNoticeShown: () => void
}

export const SessionContext = createContext<SessionControl | undefined>(undefined)

export function useSession(): SessionControl {
  const control = use(SessionContext)
  if (!control) throw new Error('SessionProvider 안에서만 쓴다')
  return control
}
