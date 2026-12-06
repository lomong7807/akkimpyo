import { useCallback } from 'react'
import { useNavigate, type NavigateOptions } from 'react-router'
import { canMoveScreen, planScreenMotion, type ScreenMotion } from './screenMotion'

/**
 * 주소가 바뀌는 이동을 코드로 할 때 화면 전환을 연다(#772, frontend-conventions 7절). 누름은 Link의 motion과 같은 길이다.
 * react-router의 viewTransition을 여는 곳은 Link와 이것뿐이다. 그 옵션은 폐기 예고가 있어 부르는 곳을 적게 둔다(architect #772).
 * `to`는 앱 안의 절대 주소(pathname+search+hash)다. 그린 주소가 같을 때만 움직임을 쓴다(screenMotion).
 * View Transitions가 없거나 움직임 줄이기면 전환 없이 바로 바뀐다. 기능은 같다.
 */
export function useMovingNavigate(): (to: string, motion: ScreenMotion, options?: NavigateOptions) => void {
  const navigate = useNavigate()
  return useCallback(
    (to, motion, options) => {
      // 라우터는 이동을 마친 뒤에 새 화면을 그린다. 그 전에 적어 두면 전환을 연 때 무엇을 찍을지 고를 수 있다
      planScreenMotion(motion, to)
      void navigate(to, { ...options, viewTransition: canMoveScreen() })
    },
    [navigate],
  )
}
