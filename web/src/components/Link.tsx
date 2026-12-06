import type { AnchorHTMLAttributes, MouseEvent, Ref } from 'react'
import { matchPath, useHref, useLinkClickHandler, useLocation, useResolvedPath, type To } from 'react-router'
import { canMoveScreen, planScreenMotion, type ScreenMotion } from './screenMotion'

/*
 * 앱 안 주소로 가는 링크(#355). react-router의 Link·NavLink 대신 쓴다. 그 둘은 앱이 쓰지 않는 prefetch·discover
 * (프레임워크 모드) 부품을 함께 끌어와 첫 화면 JS를 키운다. react-router의 공개 훅만 쓰고 앱이 쓰는 속성만 받는다.
 * 누름은 react-router의 Link와 같이 useLinkClickHandler가 다룬다. 보조 키(⌘, Ctrl, Shift, Alt)를 누른 누름,
 * 왼쪽이 아닌 단추, target이 _self가 아닌 링크는 가로채지 않고 브라우저에 맡긴다(새 탭·새 창으로 열기).
 * replace를 주지 않으면 지금 주소와 같은 곳으로 갈 때만 방문 기록을 바꿔 쓴다(react-router와 같다).
 * react-router의 Link·NavLink를 다시 불러오면 줄인 양이 사라지므로 ESLint가 막는다.
 * motion을 주면 옮길 때 그 방향의 화면 전환을 연다(#771, screenMotion). 지원하지 않는 브라우저와 움직임 줄이기는 바로 바뀐다.
 */

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** 앱 안 주소. 다른 사이트의 주소는 <a href>로 쓴다 */
  to: To
  replace?: boolean
  /** 옮겨 간 화면이 location.state로 읽는 값 */
  state?: unknown
  /** 옮겨 갈 때 스크롤 위치를 되살리거나 맨 위로 옮기지 않는다(ScrollRestoration) */
  preventScrollReset?: boolean
  /** 옮길 때의 화면 전환(guide 7.3). 주지 않으면 전환 없이 바로 바뀐다 */
  motion?: ScreenMotion
  ref?: Ref<HTMLAnchorElement>
}

export function Link({ to, replace, state, preventScrollReset, motion, target, onClick, ...rest }: LinkProps) {
  const href = useHref(to)
  const options = { replace, state, target, preventScrollReset }
  const navigate = useLinkClickHandler<HTMLAnchorElement>(to, options)
  const navigateMoving = useLinkClickHandler<HTMLAnchorElement>(to, { ...options, viewTransition: true })

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (event.defaultPrevented) return
    // 움직임 줄이기는 누를 때 본다(열어 둔 동안 바꿀 수 있다)
    if (motion !== undefined && canMoveScreen()) navigateMoving(event)
    else navigate(event)
    // 라우터가 맡은 누름(막은 기본 동작)만 적는다. 새 탭으로 여는 누름은 적지 않는다. 새 화면은 이 처리가 끝난 뒤에 그려진다
    if (motion !== undefined && event.defaultPrevented) planScreenMotion(motion, href)
  }

  return <a {...rest} href={href} target={target} onClick={handleClick} />
}

export interface NavLinkProps extends Omit<LinkProps, 'aria-current'> {
  /** 참이면 주소가 꼭 같을 때만 지금 화면으로 본다. 거짓이면 그 아래 주소에서도 지금 화면이다 */
  end?: boolean
}

/** 지금 화면이면 aria-current="page"를 다는 링크. 지금 화면 표시의 모양은 CSS의 [aria-current]로 준다 */
export function NavLink({ end = false, ...rest }: NavLinkProps) {
  const { pathname } = useLocation()
  const destination = useResolvedPath(rest.to)
  const current = matchPath({ path: destination.pathname, end }, pathname) !== null
  return <Link {...rest} aria-current={current ? 'page' : undefined} />
}
