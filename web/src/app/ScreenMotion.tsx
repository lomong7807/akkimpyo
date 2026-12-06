import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType, useViewTransitionState } from 'react-router'
import { plannedMotion, reducesMotion, reverseOf, takePlannedMotion, type ScreenMotion as Motion } from '../components/screenMotion'

/** 앱 안에서 쌓은 방문 기록의 한 항목. 그 화면에 올 때 쓴 움직임을 함께 적는다 */
interface Entry {
  key: string
  path: string
  motion?: Motion
}

/**
 * 화면 전환의 움직임을 <html data-screen-motion>에 적는다(#771, guide 7.3). 공통 뿌리에 하나 둔다.
 * 라우터가 연 전환에서 새 화면을 그릴 때(바꾸는 함수 안, 새 화면을 찍기 전) 적고 전환이 끝나면 지운다. 모양은 styles/screenMotion.css가 고른다.
 * 전환이 열린 동안은 <html data-screen-moving>도 단다. 앞 화면을 찍기 전에 붙어 뿌리 대신 앞 화면 칸만 찍게 한다(찍힌 요소는 누를 수 없다).
 * 값은 적어 둔 움직임이다. 달 넘기기(month-*)면 앞 화면 칸 대신 달 이름과 그 달 내용만 찍는다(#772, MonthNavigation).
 * - 옮김(PUSH, REPLACE): Link가 적어 둔 움직임(planScreenMotion). 적은 것이 없는 바꿔 넣기는 그 자리의 움직임을 이어 간다.
 *   달 넘기기는 화면 안의 바뀜이라 그 자리에 올 때의 움직임을 지킨다. 뒤로 가면 그것을 거꾸로 돈다.
 * - 뒤로 가기(POP, 앞 항목으로): 떠나는 화면에 올 때 쓴 움직임을 거꾸로. 앞으로 가기(POP, 뒤 항목으로): 그 화면에 올 때 쓴 움직임.
 * - 움직임 없이 온 화면, 브라우저가 스스로 움직임을 보인 이동(hasUAVisualTransition, 밀어서 뒤로 가기), 움직임 줄이기는 none이다.
 *   라우터는 앞서 전환으로 오간 주소면 뒤로 가기에도 전환을 연다. none이면 CSS가 움직이지 않고 바로 바꾼다.
 * 줄을 열었다가(forward) 뒤로 오면 초점을 연 줄로 돌린다. 휴대폰 폭은 목록이 다시 그려져 초점이 문서로 빠지기 때문이다.
 * 첫 화면 JS 밖의 조각이다. 첫 그림 뒤에 받아(ScreenMotionLoader) 그린 동안 <html data-screen-motion-ready>를 단다(#806).
 * 그 표시가 없으면 앱은 전환을 열지 않고(canMoveScreen) CSS는 뿌리를 찍지 않는다.
 * react-router 8은 viewTransition과 useViewTransitionState를 React <ViewTransition>으로 옮기라고 표시해 두었다.
 * 주소가 바뀌는 이동은 라우터의 것을 쓴다(frontend-conventions 7절). react-router를 올리는 PR은 ScreenMotion.test 결과를 본다.
 */
export default function ScreenMotion() {
  const location = useLocation()
  const type = useNavigationType()
  // 라우터가 연 전환이 도는 동안 참이다. 모든 주소에 걸리도록 '/*'로 묻는다
  const transitioning = useViewTransitionState('/*')
  const visited = useRef<{ entries: Entry[]; at: number }>({ entries: [], at: -1 })
  const swiped = useRef(false)
  // 지금 주소를 그릴 때 고른 움직임. 라우터가 연 전환이 도는 동안만 <html>에 적는다
  const chosen = useRef<Motion | 'none'>('none')
  // 라우터가 전환을 연 때의 주소(앞 화면)
  const openedAt = useRef<typeof location | undefined>(undefined)

  // 그린 동안만 전환을 열 수 있다. 빠지면(공통 뿌리가 오류 화면으로 바뀜) 다시 바로 바뀐다
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.screenMotionReady = ''
    return () => {
      delete root.dataset.screenMotionReady
    }
  }, [])

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      swiped.current = event.hasUAVisualTransition === true
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useLayoutEffect(() => {
    const path = location.pathname + location.search + location.hash
    const planned = takePlannedMotion(path)
    const browserMoved = swiped.current
    swiped.current = false
    const { entries, at } = visited.current
    const index = entries.findIndex((entry) => entry.key === location.key)
    let motion: Motion | undefined
    let returnFrom: string | undefined
    // 바꿔 넣기(REPLACE)는 같은 자리의 주소를 고친 것이다(예: 내역이 주소에 달을 더한다). 적어 둔 움직임이 없으면
    // 그 자리에 올 때의 움직임을 이어받고, 돌고 있는 전환의 모양도 그대로 둔다
    const kept = type === 'REPLACE' && at >= 0 && planned === undefined
    const stays = type === 'REPLACE' && at >= 0 && planned?.startsWith('month')

    if (type !== 'POP') {
      const pushed = type === 'PUSH' || at < 0
      const entry = { key: location.key, path, motion: kept || stays ? entries[at].motion : planned }
      if (pushed) entries.splice(at + 1, entries.length, entry)
      else entries[at] = entry
      visited.current.at = pushed ? at + 1 : at
      motion = planned
    } else if (index < 0) {
      // 앱을 연 첫 화면이나 새로고침 앞의 항목. 올 때의 움직임을 모른다
      visited.current = { entries: [{ key: location.key, path }], at: 0 }
    } else {
      const left = entries[at]
      if (index < at) {
        motion = left.motion && reverseOf(left.motion)
        if (left.motion === 'forward') returnFrom = left.path
      } else if (index > at) {
        motion = entries[index].motion
      }
      visited.current.at = index
    }

    if (!kept) chosen.current = motion && !browserMoved && !reducesMotion() ? motion : 'none'
    if (returnFrom !== undefined) focusLinkTo(returnFrom)
  }, [location, type])

  // 위의 것 다음에 돈다. 라우터는 전환을 열고(transitioning) 앞 화면을 찍은 뒤 새 화면을 그린다.
  // 열린 때(아직 앞 화면)는 data-screen-moving을, 주소가 바뀐 뒤에는 움직임을 적고, 전환이 끝나면 둘 다 지운다
  useLayoutEffect(() => {
    const root = document.documentElement
    if (!transitioning) {
      openedAt.current = undefined
      delete root.dataset.screenMoving
      delete root.dataset.screenMotion
    } else if (openedAt.current === undefined) {
      openedAt.current = location
      root.dataset.screenMoving = plannedMotion() ?? ''
    } else if (location !== openedAt.current) root.dataset.screenMotion = chosen.current
  }, [location, transitioning])

  return null
}

/** 초점이 문서로 빠졌으면(앞 화면의 요소가 사라졌으면) `path`로 가는 링크에 초점을 둔다. 스크롤은 되살린 위치를 지킨다 */
function focusLinkTo(path: string) {
  if (document.activeElement !== null && document.activeElement !== document.body) return
  const link = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find(
    (anchor) => anchor.getAttribute('href') === path && !anchor.closest('[inert]'),
  )
  link?.focus({ preventScroll: true })
}
