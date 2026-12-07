import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { afterModals } from '../components/openModal'
import { ToastContext, type ToastAction, type ToastOptions } from '../components/ToastContext'
import { loadedToastBody, loadToastBody } from './toastBody'
import { useScreenHandle } from './useScreenHandle'
import styles from './ToastProvider.module.css'

/** 보이는 시간 */
const DURATION_MS = 4000

/** 되돌리기처럼 누를 버튼이 있는 토스트가 보이는 시간 */
const ACTION_DURATION_MS = 8000

interface ShownToast {
  id: number
  message: string
  action?: ToastAction
  /** 이것이 끝나면 이어 보일 알림(behindAction) */
  next?: string
}

/**
 * 토스트(화면설계서 00-common 5.7). 한 번에 하나만 보인다.
 * 알림 영역은 화면이 바뀌어도 그대로 두고, 로그인이 끝나면 이 공급자를 버려 앞 사용자의 이름이 남지 않게 한다.
 */
export default function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ShownToast>()

  // 전체 화면 입력에서는 토스트의 자리(5.7)가 저장 버튼과 겹치므로, 열 때 보이던 것을 바로 걷는다.
  // 그 화면에서 알린 것(저장을 마침)은 두어 나간 화면에서 보이게 한다.
  // 되돌리기가 있는 토스트는 걷지 않고 저장 자리 위로 옮겨 시간이 다 될 때까지 남긴다(designer 결정 2026-11-26, #102)
  const formPath = useFullScreenPath()
  const [openedForm, setOpenedForm] = useState(formPath)
  if (formPath !== openedForm) {
    setOpenedForm(formPath)
    if (formPath !== undefined && !toast?.action) setToast(undefined)
  }

  // 모달은 화면 전체를 덮고 그 밖은 읽히지 않으므로, 닫힌 뒤에 알린다.
  // behindAction이면 되돌리기 토스트를 걷지 않고 그 뒤에 이어 보인다. 기다리는 알림은 새 토스트가 와도 이어 간다
  const showToast = useCallback((message: string, action?: ToastAction, options?: ToastOptions) => {
    afterModals(() =>
      setToast((last) => {
        if ((options?.behindAction && last?.action) || (options?.afterShown && last)) return { ...last, next: message }
        return { id: (last?.id ?? 0) + 1, message, action, next: last?.next }
      }),
    )
  }, [])

  // 닫힌 그 토스트만 걷는다. 이벤트 밖에서 온 새 토스트는 바로 그려지지 않아, 그 사이 앞 토스트의 움직임이 끝나도
  // 아직 그리지 않은 새 토스트를 지우지 않는다(#826)
  const removeToast = useCallback(
    (id: number) =>
      setToast((last) => {
        if (last?.id !== id) return last
        return last.next === undefined ? undefined : { id: id + 1, message: last.next }
      }),
    [],
  )
  const shownId = toast?.id
  const closeShown = useCallback(() => {
    if (shownId !== undefined) removeToast(shownId)
  }, [shownId, removeToast])

  // 그린 뒤 바로 본체를 받는다. 그 전에 알린 글은 받을 때까지 기다렸다 보이고, 받지 못하면 글만 보이고 같은 시간 뒤에 걷는다
  const body = loadedToastBody()
  const [, setArrived] = useState(body)
  const [failed, setFailed] = useState<number>()
  useEffect(() => {
    if (loadedToastBody()) return
    let current = true
    const id = toast?.id
    loadToastBody().then(
      (chunk) => current && setArrived(chunk),
      () => current && id !== undefined && setFailed(id),
    )
    return () => {
      current = false
    }
  }, [toast])
  const plain = !body && toast?.id === failed ? failed : undefined
  useEffect(() => {
    if (plain === undefined) return
    const timer = setTimeout(() => removeToast(plain), DURATION_MS)
    return () => clearTimeout(timer)
  }, [plain, removeToast])

  const Toast = body?.default
  return (
    <ToastContext value={showToast}>
      {children}
      <div role="status" className={styles.region} data-above-form={formPath !== undefined || undefined}>
        {toast && Toast && (
          <Toast
            key={toast.id}
            message={toast.message}
            action={toast.action}
            duration={toast.action ? ACTION_DURATION_MS : DURATION_MS}
            onClosed={closeShown}
          />
        )}
        {plain !== undefined && (
          <div className={styles.toast}>
            <p className={styles.message}>{toast!.message}</p>
          </div>
        )}
      </div>
    </ToastContext>
  )
}

/** 전체 화면 입력(라우트의 handle에 fullScreen)의 주소. 아니면 없다. */
function useFullScreenPath(): string | undefined {
  const { fullScreen } = useScreenHandle()
  const { pathname } = useLocation()
  return fullScreen ? pathname : undefined
}
