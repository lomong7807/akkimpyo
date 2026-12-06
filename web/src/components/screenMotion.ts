/*
 * 화면 전환의 움직임(guide 7.3, #771). 주소가 바뀌는 이동은 react-router의 viewTransition으로 브라우저의 View Transitions를
 * 열고(frontend-conventions 7절), 움직임의 모양은 styles/screenMotion.css가 <html data-screen-motion>을 보고 고른다.
 * 시간과 곡선은 그 CSS가 움직임 토큰으로 준다. JS는 시간을 읽지 않는다.
 * - tab: 탭 이동. 내용이 교차 페이드하고 하단 탭은 그대로다.
 * - forward: 줄을 열어 들어간다. 휴대폰 폭은 새 화면이 오른쪽에서 밀려 들어오고, 넓은 화면은 교차 페이드다.
 * - back: forward를 거꾸로 돈다.
 * 뒤로 가기(브라우저·기기, 앱의 "뒤로")는 그 화면에 올 때 쓴 움직임을 거꾸로 돈다(app/ScreenMotion).
 * 브라우저에 document.startViewTransition이 없거나 움직임 줄이기면 전환을 열지 않아 바로 바뀐다. 기능은 같다.
 * 움직임을 더하는 이슈(#772 등)는 이 종류와 screenMotion.css에 더한다.
 */
export type ScreenMotion = 'tab' | 'forward' | 'back'

const reversed: Record<ScreenMotion, ScreenMotion> = { tab: 'tab', forward: 'back', back: 'forward' }

/** 거꾸로 도는 움직임. 뒤로 가기가 쓴다 */
export function reverseOf(motion: ScreenMotion): ScreenMotion {
  return reversed[motion]
}

/** 지금 전환을 열 수 있는지. 브라우저가 View Transitions를 지원하고 움직임 줄이기가 꺼져 있어야 한다 */
export function canMoveScreen(): boolean {
  return typeof document.startViewTransition === 'function' && !reducesMotion()
}

export function reducesMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

let planned: { motion: ScreenMotion; path: string } | undefined

/**
 * 곧 옮겨 갈 주소(`path`, pathname+search+hash)와 그 움직임을 적는다. 라우터가 이동을 맡은 뒤에 부른다(Link).
 * 새 화면은 그 뒤에 그려지고, 그린 주소가 같을 때만 쓴다(takePlannedMotion). 코드로 옮기는 곳은 navigate의
 * viewTransition에 canMoveScreen()을 주고 이것을 부른다.
 */
export function planScreenMotion(motion: ScreenMotion, path: string): void {
  planned = { motion, path }
}

/** 그린 주소가 적어 둔 주소와 같으면 그 움직임을 돌려준다. 어느 쪽이든 적은 것을 지운다 */
export function takePlannedMotion(path: string): ScreenMotion | undefined {
  const motion = planned?.path === path ? planned.motion : undefined
  planned = undefined
  return motion
}
