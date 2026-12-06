import { useCallback, useState, type PointerEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { motionToken, type MotionToken } from './motionToken'
import { dragOffset, positionAt, releaseVelocity, returnVelocity, shouldClose, springPath, type PointerSample, type SpringPath } from './sheetDrag'

interface DragOptions {
  /** 위로 끌면 저항을 두고 `--motion-shift`까지 올라간다(바닥 시트). 없으면 위로는 움직이지 않는다(전체 화면 입력) */
  overdrag?: boolean
  /** 지금 끌 수 있는지. 누를 때 묻는다(넓은 화면의 가운데 창은 끌지 않는다) */
  enabled?: () => boolean
}

interface Gesture {
  pointerId: number
  /** 누른 요소 */
  from: Element
  /** 내용에서 시작했으면 내용 요소. 손가락이 아래로 움직이기 시작하고 내용이 맨 위일 때 시트가 잡는다 */
  content?: Element
  /** 면이 손가락을 따라가는 중이다 */
  following: boolean
  /** 손가락이 이 자리일 때 면이 `base`에 있다 */
  startY: number
  base: number
  upLimit: number
  offset: number
  samples: PointerSample[]
}

/** 놓은 뒤 제자리로 돌아오는 움직임과 그 길. 다시 잡으면 길에서 지금 자리를 읽는다 */
interface Settling {
  animation: Animation
  path: SpringPath
}

/**
 * 머리를 끌면 면(`sheet`)이 손가락을 그대로 따라온다(guide 7.3 "시트 끌기", 바닥 시트 00-common 5.4, 전체 화면 입력 D-05 (1)).
 * 내용에서 시작한 손가락은 내용이 맨 위이고 아래로 끌 때만 면을 끈다. 놓으면 놓은 속도와 자리로 닫을지 정하고, 놓은 속도를 이어받은
 * 스프링으로 닫히거나 제자리로 돌아온다(#774). 끄는 동안과 놓은 뒤 움직이는 동안 면에 `--drag`와 `data-dragging`을 단다.
 * `head`를 머리에, `content`를 내용(스크롤되는 요소)에 건다. 머리의 버튼에서 시작한 누름은 끌기가 아니다.
 */
export function useDragDown(sheet: RefObject<HTMLElement | null>, onClose: () => void, options: DragOptions = {}) {
  const { overdrag = false, enabled = () => true } = options
  const [drag] = useState(() => new SheetDrag(sheet))
  // React의 touchmove는 막을 수 없는(passive) 알림이라 요소에 직접 건다
  const watchContent = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return
      const listener = (event: TouchEvent) => drag.touchMove(event)
      element.addEventListener('touchmove', listener, { passive: false })
      return () => element.removeEventListener('touchmove', listener)
    },
    [drag],
  )
  const following = {
    onPointerMove: (event: PointerEvent) => drag.move(event),
    onPointerUp: (event: PointerEvent) => drag.release(event, onClose),
    onPointerCancel: (event: PointerEvent) => drag.cancel(event),
  }
  return {
    head: { ...following, onPointerDown: (event: PointerEvent) => drag.grab(event, enabled(), overdrag) },
    content: {
      ...following,
      ref: watchContent,
      onPointerDown: (event: PointerEvent) => drag.grab(event, enabled(), overdrag, event.currentTarget),
    },
  }
}

class SheetDrag {
  private readonly sheet: RefObject<HTMLElement | null>
  private gesture: Gesture | undefined
  private settling: Settling | undefined

  constructor(sheet: RefObject<HTMLElement | null>) {
    this.sheet = sheet
  }

  private get element(): HTMLElement {
    return this.sheet.current!
  }

  grab(event: PointerEvent, enabled: boolean, overdrag: boolean, content?: Element) {
    if (!enabled || !event.isPrimary || event.button !== 0) return
    // 마우스로는 내용을 끌지 않는다(글 선택, 스크롤 막대). 손가락만 머리와 내용 어디서나 끈다
    if (content ? event.pointerType !== 'touch' : (event.target as Element).closest('button')) return
    const { pointerId, clientY } = event
    // 위로 올라가는 한계. 읽지 못하면 위로는 움직이지 않는다
    const upLimit = overdrag ? (token('--motion-shift') ?? 0) : 0
    this.gesture = { pointerId, from: event.target as Element, content, following: false, startY: clientY, base: 0, upLimit, offset: 0, samples: [] }
    if (content) return
    event.currentTarget.setPointerCapture(pointerId)
    this.follow(clientY, event.timeStamp)
  }

  move(event: PointerEvent) {
    const gesture = this.gesture
    if (!gesture || gesture.pointerId !== event.pointerId || !this.claim(event.clientY, event.timeStamp)) return
    gesture.samples.push({ time: event.timeStamp, y: event.clientY })
    this.place(this.offsetAt(gesture, event.clientY))
  }

  /** 브라우저가 내용을 스크롤하기 전에 묻는다. 시트가 끄는 손가락이면 스크롤하지 않게 막는다 */
  touchMove(event: TouchEvent) {
    const touch = event.touches[0]
    if (!this.gesture?.content || !touch || !this.claim(touch.clientY, event.timeStamp)) return
    if (event.cancelable) event.preventDefault()
  }

  release(event: PointerEvent, onClose: () => void) {
    const gesture = this.end(event)
    if (!gesture) return
    gesture.samples.push({ time: event.timeStamp, y: event.clientY })
    const offset = this.offsetAt(gesture, event.clientY)
    this.place(offset)
    const velocity = releaseVelocity(gesture.samples)
    const height = this.element.offsetHeight
    if (wantsClose(offset, velocity, height) && this.dismiss(offset, height, velocity, onClose)) return
    this.settle(offset, returnVelocity(offset, velocity))
  }

  cancel(event: PointerEvent) {
    const gesture = this.end(event)
    if (gesture) this.settle(gesture.offset, 0)
  }

  /** 이 손가락의 끌기를 끝낸다. 면이 따라오던 끌기였으면 그것을 준다 */
  private end(event: PointerEvent): Gesture | undefined {
    const gesture = this.gesture
    if (!gesture || gesture.pointerId !== event.pointerId) return undefined
    this.gesture = undefined
    return gesture.following ? gesture : undefined
  }

  /**
   * 내용에서 시작한 손가락을 시트가 잡을지 정한다. 처음 움직인 쪽이 아래이고 누른 곳부터 내용까지 위로 스크롤할 것이 없으면 잡는다.
   * 아니면 이 손가락은 끝까지 내용의 스크롤이다. 잡은 자리부터 따라오게 해 면이 튀지 않는다.
   */
  private claim(y: number, time: number): boolean {
    const gesture = this.gesture!
    if (gesture.following) return true
    if (y === gesture.startY) return false
    if (y < gesture.startY || scrolledAbove(gesture.from, gesture.content!)) {
      this.gesture = undefined
      return false
    }
    this.follow(y, time)
    return true
  }

  /** 지금부터 면이 손가락을 따라온다. 돌아오는 중이었으면 그 자리에서 멈추고 이어 끈다(guide 7.2) */
  private follow(y: number, time: number) {
    const gesture = this.gesture!
    gesture.following = true
    gesture.base = this.stopSettling()
    gesture.startY = y
    gesture.samples = [{ time, y }]
    this.element.setAttribute('data-dragging', '')
    this.place(gesture.base)
  }

  private offsetAt(gesture: Gesture, y: number): number {
    gesture.offset = dragOffset(gesture.base + y - gesture.startY, gesture.upLimit)
    return gesture.offset
  }

  /**
   * 놓은 자리에서 놓은 속도로 이어 내려가며 닫는다. 닫히는 움직임은 Overlay가 기다리므로 닫기 전에 걸어 둔다. 받는 쪽이 닫지
   * 않았으면(처리 중) false다.
   */
  private dismiss(offset: number, height: number, velocity: number, onClose: () => void): boolean {
    const element = this.element
    const motion = springTo(element, offset, height, velocity)
    flushSync(onClose)
    if (!element.isConnected) {
      // 움직임 없이 바로 뺐다(instantClose)
      motion?.animation.cancel()
      return true
    }
    if (!element.closest('[data-closing]')) {
      motion?.animation.cancel()
      return false
    }
    if (!motion) {
      this.rest()
      return true
    }
    // 다 내려가기 전에 다시 열렸으면 끌기를 거둔다. 아니면 Overlay가 층을 뺀다
    motion.animation.finished.then(
      () => {
        if (element.isConnected && !element.closest('[data-closing]')) this.rest()
      },
      () => {},
    )
    return true
  }

  /** 놓은 자리에서 놓은 속도로 제자리에 돌아온다. 다 올 때까지 `data-dragging`을 두어 CSS 움직임이 끼지 않는다 */
  private settle(offset: number, velocity: number) {
    const motion = springTo(this.element, offset, 0, velocity)
    this.place(0)
    if (!motion) {
      this.rest()
      return
    }
    this.settling = motion
    motion.animation.finished.then(
      () => {
        if (this.settling !== motion) return
        this.settling = undefined
        this.rest()
      },
      () => {},
    )
  }

  /** 돌아오는 움직임을 멈추고 그때의 자리를 준다. 돌아오는 중이 아니면 0이다 */
  private stopSettling(): number {
    const running = this.settling
    this.settling = undefined
    if (!running) return 0
    const { currentTime } = running.animation
    running.animation.cancel()
    return positionAt(running.path, typeof currentTime === 'number' ? currentTime : 0)
  }

  private rest() {
    this.element.removeAttribute('data-dragging')
    this.place(0)
  }

  // 손가락을 따라가는 값이라 CSS에 적어 둘 수 없다. 끌 때마다 다시 그리지 않게 요소에 바로 넣는다
  private place(offset: number) {
    this.element.style.setProperty('--drag', `${offset}px`)
  }
}

/**
 * 놓은 자리(`from`)에서 놓은 속도로 `to`까지 가는 스프링을 Web Animations로 건다(guide 7.3, 7.7). 시간이 0(움직임 줄이기, 7.6)이거나
 * 움직일 것이 없거나 토큰을 읽지 못하면 걸지 않는다. 그때 면은 바로 그 자리에 간다.
 */
function springTo(element: HTMLElement, from: number, to: number, velocity: number): Settling | undefined {
  const duration = token('--motion-sheet-duration')
  const bounce = token('--motion-spring-bounce')
  if (typeof element.animate !== 'function' || duration === undefined || bounce === undefined) return undefined
  const path = springPath({ from, to, velocity, duration, bounce })
  if (path.duration === 0) return undefined
  const keyframes = path.points.map((y) => ({ translate: `0 ${y}px` }))
  return { animation: element.animate(keyframes, { duration: path.duration, easing: 'linear' }), path }
}

/** 놓았을 때 닫을지(guide 7.3). 토큰을 읽지 못하면 닫지 않고 제자리로 돌아온다 */
function wantsClose(offset: number, velocity: number, height: number): boolean {
  const distance = token('--motion-sheet-dismiss-distance')
  const fast = token('--motion-sheet-dismiss-velocity')
  return distance !== undefined && fast !== undefined && shouldClose({ offset, velocity, height }, { distance, velocity: fast })
}

/** 수 토큰(guide 7.1). 읽지 못하면 값을 지어내지 않고 undefined다 */
function token(name: MotionToken): number | undefined {
  try {
    return motionToken(name)
  } catch {
    return undefined
  }
}

/** 누른 요소부터 내용 요소까지 위로 스크롤된 것이 있다 */
function scrolledAbove(from: Element, content: Element): boolean {
  for (let element: Element | null = from; element; element = element.parentElement) {
    if (element.scrollTop > 0) return true
    if (element === content) return false
  }
  return false
}
