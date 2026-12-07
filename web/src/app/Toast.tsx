import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { isModalOpen } from '../components/openModal'
import type { ToastAction } from '../components/ToastContext'
import styles from './ToastProvider.module.css'

// 토스트 본체(화면설계서 00-common 5.7). 첫 화면 JS 밖의 조각이라 알림 영역을 그리는 공급자(ToastProvider)가 그린 뒤 받는다(#805)

/** 토스트 높이에서 이만큼보다 많이 아래로 밀면 닫는다. 바닥 시트와 같다. */
const CLOSE_RATIO = 1 / 4

interface ToastProps {
  message: string
  action: ToastAction | undefined
  /** 보이는 시간(밀리초) */
  duration: number
  /** 이 토스트를 걷는다. 공급자가 이 토스트의 id로 묶어 넘겨, 늦게 불려도 그 사이 온 새 토스트는 걷지 않는다(#826) */
  onClosed: () => void
}

export default function Toast({ message, action, duration, onClosed }: ToastProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(duration)
  // 모달은 최상위 층이라 그 밖의 버튼을 누를 수 없다. 되돌리기는 모달이 닫힐 때까지 시간을 멈춘다(architect 결정 2026-11-26, #102)
  const modalOpen = useModalOpen(action !== undefined)
  const paused = hovered || focused || modalOpen
  const swipeHandlers = useSwipeDown(() => setClosing(true))

  useEffect(() => {
    if (paused) return
    const startedAt = performance.now()
    const timer = setTimeout(() => setClosing(true), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= performance.now() - startedAt
    }
  }, [paused])

  useEffect(() => {
    if (!closing) return
    let replaced = false
    const motions = ref.current!.getAnimations().map(({ finished }) => finished)
    void Promise.allSettled(motions).then(() => {
      if (!replaced) onClosed()
    })
    return () => {
      replaced = true
    }
  }, [closing, onClosed])

  return (
    <div
      ref={ref}
      data-closing={closing || undefined}
      className={styles.toast}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      {...swipeHandlers}
    >
      <p className={styles.message}>{message}</p>
      {action && (
        <button
          type="button"
          className={styles.action}
          onClick={(event) => {
            // 움직임 없이 바로 걷는다. 동작의 결과는 새 토스트가 알린다
            onClosed()
            // 키보드로 누른 click은 detail이 0이다
            focusScreenTitle(event.detail === 0)
            action.onAction()
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  )
}

/** 모달이 열려 있는지. `watch`가 아니면 보지 않고 늘 false다. */
function useModalOpen(watch: boolean): boolean {
  const [open, setOpen] = useState(() => watch && isModalOpen())
  useEffect(() => {
    if (!watch) return
    const observer = new MutationObserver(() => setOpen(isModalOpen()))
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [watch])
  return open
}

/**
 * 누른 버튼이 사라지므로 초점을 지금 화면의 제목(h1)으로 옮겨 다음 Tab이 화면의 처음부터 이어지게 한다
 * (designer 검토 2026-11-26). 키보드로 눌렀을 때만 초점 테두리를 보인다.
 */
function focusScreenTitle(keyboard: boolean) {
  const title = document.querySelector<HTMLElement>('h1')
  if (!title) return
  if (!title.hasAttribute('tabindex')) title.tabIndex = -1
  title.focus({ focusVisible: keyboard })
}

/** 아래로 밀면 부른다. 두 번째 손가락은 보지 않는다. */
function useSwipeDown(onSwipe: () => void) {
  const startY = useRef<number>(undefined)

  function stop() {
    startY.current = undefined
  }

  return {
    onPointerDown(event: PointerEvent) {
      // 버튼에서 시작한 누름을 붙들면 click이 토스트로 가 버튼이 눌리지 않는다
      const onButton = (event.target as Element).closest('button') !== null
      if (!event.isPrimary || event.button !== 0 || onButton) return
      event.currentTarget.setPointerCapture(event.pointerId)
      startY.current = event.clientY
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (startY.current === undefined || !event.isPrimary) return
      if (event.clientY - startY.current <= event.currentTarget.offsetHeight * CLOSE_RATIO) return
      stop()
      onSwipe()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  }
}
