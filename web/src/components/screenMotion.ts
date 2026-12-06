/*
 * 화면 전환의 움직임(guide 7.3, #771). 주소가 바뀌는 이동은 react-router의 viewTransition으로 브라우저의 View Transitions를
 * 열고(frontend-conventions 7절), 움직임의 모양은 styles/screenMotion.css가 <html data-screen-motion>을 보고 고른다.
 * 시간과 곡선은 그 CSS가 움직임 토큰으로 준다. JS는 시간을 읽지 않는다.
 * - tab: 탭 이동. 내용이 교차 페이드하고 하단 탭은 그대로다.
 * - forward: 줄을 열어 들어간다. 휴대폰 폭은 새 화면이 오른쪽에서 밀려 들어오고, 넓은 화면은 교차 페이드다.
 * - back: forward를 거꾸로 돈다.
 * - month-next, month-previous: 달 넘기기(#772). 화면은 그대로이고 달 이름과 그 달 내용만 민다(MonthNavigation).
 *   다음 달은 오른쪽에서, 앞 달은 왼쪽에서 들어온다. 방문 기록에는 그 화면에 올 때의 움직임이 남는다(app/ScreenMotion).
 * 뒤로 가기(브라우저·기기, 앱의 "뒤로")는 그 화면에 올 때 쓴 움직임을 거꾸로 돈다(app/ScreenMotion).
 * 브라우저에 document.startViewTransition이 없거나 움직임 줄이기면 전환을 열지 않아 바로 바뀐다. 기능은 같다.
 * 화면 전환 코드(app/ScreenMotion)는 첫 그림 뒤에 받는다. 받기 전의 이동도 바로 바뀐다(#806).
 * 움직임을 더하는 이슈는 이 종류와 screenMotion.css에 더한다.
 */
export type ScreenMotion = 'tab' | 'forward' | 'back' | 'month-next' | 'month-previous'

const reversed: Record<ScreenMotion, ScreenMotion> = {
  tab: 'tab',
  forward: 'back',
  back: 'forward',
  'month-next': 'month-previous',
  'month-previous': 'month-next',
}

/** 거꾸로 도는 움직임. 뒤로 가기가 쓴다 */
export function reverseOf(motion: ScreenMotion): ScreenMotion {
  return reversed[motion]
}

/**
 * 지금 전환을 열 수 있는지. 브라우저가 View Transitions를 지원하고 움직임 줄이기가 꺼져 있어야 한다.
 * 화면 전환 코드(app/ScreenMotion)를 받아 그린 뒤여야 한다(<html data-screen-motion-ready>, #806). 그 전에 열면 표시 없이 뿌리가 찍혀
 * 전환 내내 누름이 막힌다
 */
export function canMoveScreen(): boolean {
  return (
    typeof document.startViewTransition === 'function' &&
    document.documentElement.hasAttribute('data-screen-motion-ready') &&
    !reducesMotion()
  )
}

export function reducesMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

let planned: { motion: ScreenMotion; path: string } | undefined

/**
 * 곧 옮겨 갈 주소(`path`, pathname+search+hash)와 그 움직임을 적는다. 라우터가 이동을 맡은 뒤에 부른다(Link).
 * 새 화면은 그 뒤에 그려지고, 그린 주소가 같을 때만 쓴다(takePlannedMotion). 코드로 옮기는 곳은 useMovingNavigate를 쓴다.
 */
export function planScreenMotion(motion: ScreenMotion, path: string): void {
  planned = { motion, path }
}

/** 적어 둔 움직임. 지우지 않는다. 전환을 연 때(앞 화면을 찍기 전) 무엇을 찍을지 고른다(app/ScreenMotion) */
export function plannedMotion(): ScreenMotion | undefined {
  return planned?.motion
}

/**
 * 그린 주소가 적어 둔 주소와 같으면 그 움직임을 돌려주고 지운다. 다르면 남긴다. 움직이는 중에 거듭 눌러 끊긴 전환도
 * 앞 주소를 그리는데, 그때 지우면 뒤에 누른 주소가 움직임을 잃는다(#772). 다음에 적는 것이 덮어쓴다
 */
export function takePlannedMotion(path: string): ScreenMotion | undefined {
  if (planned?.path !== path) return undefined
  const { motion } = planned
  planned = undefined
  return motion
}
