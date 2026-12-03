import { motionToken } from './motionToken'

/*
 * 들어오고 빠지는 항목을 펴고 접는 움직임(FoldingItems, guide 7.3). 첫 화면 JS 밖의 조각이라 FoldingItems가 처음 그린 뒤 받는다.
 */

/** 지금 도는 움직임과 그 방향 */
export interface Running {
  animation: Animation
  leaving: boolean
}

const OPEN: Keyframe = { gridTemplateRows: '1fr', opacity: 1 }
const CLOSED: Keyframe = { gridTemplateRows: '0fr', opacity: 0 }

/**
 * 펴거나(leaving이 아니면) 접는다. 같은 쪽으로 도는 중이면 그대로 두고(StrictMode가 effect를 두 번 부른다), 반대쪽이면 그 자리에서
 * 되돌린다. 움직이지 않으면 undefined다.
 */
export function move(element: HTMLElement, leaving: boolean, running: Running | undefined): Running | undefined {
  if (running?.animation.playState === 'running') {
    if (running.leaving !== leaving) running.animation.reverse()
    return { animation: running.animation, leaving }
  }
  running?.animation.cancel()
  const timing = typeof element.animate === 'function' ? timingOf(leaving) : undefined
  if (!timing) {
    delete element.dataset.folding
    return undefined
  }
  element.dataset.folding = ''
  return { animation: element.animate(leaving ? [OPEN, CLOSED] : [CLOSED, OPEN], { ...timing, fill: 'both' }), leaving }
}

/** slow와 들어올 때·빠질 때 곡선. 시간이 0(움직임 줄이기)이거나 읽지 못하면 없다 */
function timingOf(leaving: boolean): { duration: number; easing: string } | undefined {
  try {
    const duration = motionToken('--motion-slow')
    if (!(duration > 0)) return undefined
    return { duration, easing: motionToken(leaving ? '--motion-ease-exit' : '--motion-ease-enter') }
  } catch {
    return undefined
  }
}
