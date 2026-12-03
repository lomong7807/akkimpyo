import { act } from '@testing-library/react'
import { onTestFinished } from 'vitest'

/** 움직임을 켠 기기의 토큰 값(tokens.css, guide 7.1). jsdom은 var()·calc()를 풀지 않아 motionToken을 vi.mock으로 바꾼 파일이 쓴다 */
export const MOVING = {
  '--motion-slow': 280,
  '--motion-ease-enter': 'cubic-bezier(0.2, 0, 0, 1)',
  '--motion-ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
  '--motion-shift': 24,
  '--motion-sheet-duration': 200,
  '--motion-spring-bounce': 0,
  '--motion-sheet-dismiss-distance': 0.3,
  '--motion-sheet-dismiss-velocity': 500,
}

/** 움직임 줄이기(배율 0). 시간 토큰이 모두 0이다(guide 7.6) */
export const REDUCED = { ...MOVING, '--motion-slow': 0, '--motion-sheet-duration': 0 }

/** Element.animate로 건 움직임 하나. 테스트가 finish()로 끝낼 때까지 돈다 */
export interface Started {
  element: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  reversed: boolean
  playState: AnimationPlayState
  /** 처음부터 흐른 시간(ms). 테스트가 옮긴다 */
  currentTime: number
  /** 끝낸다. `alongside`는 끝을 받은 처리와 같은 act(한 번의 렌더)에서 함께 할 일이다 */
  finish(alongside?: () => void): Promise<void>
}

/**
 * 브라우저의 Web Animations(Element.animate)를 흉내 낸다. jsdom에는 없다. 건 움직임을 차례로 모으고, 테스트가 끝나면 뗀다.
 * finished는 finish()를 불러야 풀린다. 도는 중에 cancel()하면 실제처럼 finished를 거절한다. reverse()는 방향만 적는다.
 * 요소의 getAnimations()는 그 요소에서 도는 것을 준다(Overlay가 닫히는 움직임을 기다린다).
 */
export function installAnimate(): Started[] {
  const started: Started[] = []
  Element.prototype.animate = function (this: Element, keyframes, options) {
    let resolve!: () => void
    let reject!: (reason: unknown) => void
    const finished = new Promise<void>((done, fail) => ((resolve = done), (reject = fail)))
    // 브라우저도 finished를 처리한 것으로 표시해 둔다(취소해도 처리하지 않은 거절로 알리지 않는다)
    finished.catch(() => {})
    const motion = {
      element: this,
      keyframes: keyframes as Keyframe[],
      options: options as KeyframeAnimationOptions,
      reversed: false,
      playState: 'running' as AnimationPlayState,
      currentTime: 0,
      finished,
      reverse: () => void (motion.reversed = !motion.reversed),
      cancel() {
        if (motion.playState === 'running') reject(new DOMException('취소', 'AbortError'))
        motion.playState = 'idle'
      },
      finish: (alongside?: () => void) =>
        act(async () => {
          motion.playState = 'finished'
          resolve()
          await finished
          alongside?.()
        }),
    }
    started.push(motion)
    return motion as unknown as Animation
  }
  const getAnimations = Element.prototype.getAnimations
  Element.prototype.getAnimations = function (this: Element) {
    return started.filter((motion) => motion.element === this && motion.playState === 'running') as unknown as Animation[]
  }
  onTestFinished(() => {
    delete (Element.prototype as Partial<Element>).animate
    Element.prototype.getAnimations = getAnimations
  })
  return started
}
