import { act } from '@testing-library/react'
import { onTestFinished } from 'vitest'

/** 움직임을 켠 기기의 토큰 값(tokens.css, guide 7.1). jsdom은 var()·calc()를 풀지 않아 motionToken을 vi.mock으로 바꾼 파일이 쓴다 */
export const MOVING = {
  '--motion-slow': 280,
  '--motion-ease-enter': 'cubic-bezier(0.2, 0, 0, 1)',
  '--motion-ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
}

/** 움직임 줄이기(배율 0). 시간 토큰이 모두 0이다(guide 7.6) */
export const REDUCED = { ...MOVING, '--motion-slow': 0 }

/** Element.animate로 건 움직임 하나. 테스트가 finish()로 끝낼 때까지 돈다 */
export interface Started {
  element: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  reversed: boolean
  playState: AnimationPlayState
  /** 끝낸다. `alongside`는 끝을 받은 처리와 같은 act(한 번의 렌더)에서 함께 할 일이다 */
  finish(alongside?: () => void): Promise<void>
}

/**
 * 브라우저의 Web Animations(Element.animate)를 흉내 낸다. jsdom에는 없다. 건 움직임을 차례로 모으고, 테스트가 끝나면 뗀다.
 * finished는 finish()를 불러야 풀린다. 도는 중에 cancel()하면 실제처럼 finished를 거절한다. reverse()는 방향만 적는다.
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
  onTestFinished(() => void delete (Element.prototype as Partial<Element>).animate)
  return started
}
