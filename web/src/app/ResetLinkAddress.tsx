import { useLayoutEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ResetLinkToken } from './resetLinkToken'

/**
 * 비밀번호 재설정 링크(A-06, #508)의 주소에서 링크 값(#token=)을 읽자마자 지운다(history.replaceState).
 * 값은 이 화면의 React 상태에만 두고 주소, 방문 기록, 저장소, 로그, 오류 보고에 남기지 않는다.
 * 화면 코드를 받기 전에 지우도록 첫 묶음에 둔다.
 */
export default function ResetLinkAddress({ children }: { children: ReactNode }) {
  // useNavigate를 먼저 부른다. 그 안의 layout effect가 아래 것보다 먼저 돌아야 그리자마자 옮길 수 있다
  const navigate = useNavigate()
  const { pathname, search, hash, state } = useLocation()
  const [token] = useState(() => new URLSearchParams(hash.slice(1)).get('token') || undefined)
  useLayoutEffect(() => {
    if (hash !== '') void navigate({ pathname, search }, { replace: true, state })
  }, [navigate, pathname, search, hash, state])
  return <ResetLinkToken value={token}>{children}</ResetLinkToken>
}
