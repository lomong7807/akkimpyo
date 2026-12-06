import { onTestFinished, vi } from 'vitest'

/**
 * 브라우저의 View Transitions(document.startViewTransition)를 흉내 낸다(#771). jsdom에는 없다. 테스트가 끝나면 뗀다.
 * 바꾸는 함수가 끝난 때(새 화면을 찍는 때) <html>의 data-screen-motion을 차례로 모은다. 그 값이 CSS가 고르는 움직임이다.
 * 전환을 연 때(앞 화면을 찍는 때) data-screen-moving이 붙어 있었는지도 모은다(`movingAtStart`).
 * 움직임은 바로 끝난다(finished가 바꾸는 함수와 함께 풀린다).
 */
export function installViewTransitions() {
  const motions: (string | undefined)[] = []
  const movingAtStart: boolean[] = []
  const start = vi.fn((update?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
    movingAtStart.push(document.documentElement.dataset.screenMoving !== undefined)
    const callback = typeof update === 'function' ? update : update?.update
    const done = Promise.resolve()
      .then(() => callback?.())
      .then(() => void motions.push(document.documentElement.dataset.screenMotion))
    return { updateCallbackDone: done, ready: done, finished: done, skipTransition() {}, types: new Set() } as unknown as ViewTransition
  })
  document.startViewTransition = start as typeof document.startViewTransition
  onTestFinished(() => {
    delete (document as Partial<Document>).startViewTransition
  })
  return { start, motions, movingAtStart }
}

/** 움직임 줄이기를 켠 기기. 그 밖의 미디어 조건은 맞지 않는다. 되돌릴 때는 `vi.unstubAllGlobals`를 부른다 */
export function installReducedMotion() {
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), { media, matches: media === '(prefers-reduced-motion: reduce)' }),
  )
}
