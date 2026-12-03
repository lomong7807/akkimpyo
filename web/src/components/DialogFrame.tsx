import type { ReactNode } from 'react'
import BottomSheet from './BottomSheet'
import CenterDialog from './CenterDialog'
import { useWideScreen } from './wideScreen'
import styles from './DialogFrame.module.css'

interface DialogFrameProps {
  open: boolean
  title: string
  /** 안에서 처리 중. X, 가림막, Esc, 끌어내리기, 브라우저가 강제로 닫은 것을 모두 무시한다(5.6). */
  busy?: boolean
  /** 안의 내용이 제목에 초점을 줄 수 있게 한다. 비교가 있어 길어지는 판이 처음 초점을 제목에 둔다(designer #239) */
  titleFocusable?: boolean
  /**
   * 닫을 때 움직임 없이 그 처리 안에서 뺀다(Overlay). 닫은 처리 안에서 뒤 화면의 입력칸에 초점을 줘야 할 때 쓴다(D-05 저장)
   */
  instantClose?: boolean
  /** 넓은 화면의 가운데 창에도 머리 오른쪽 X를 둔다(바닥 시트에는 늘 있다). 안에 닫기 버튼이 없는 판에서 켠다(designer #630) */
  closeButton?: boolean
  onClose: () => void
  children: ReactNode
}

/**
 * 확인 창과 판의 틀(화면설계서 00-common 5.4, 5.6, 와이어프레임 공통 배치 규칙 9). 휴대폰 배치는 바닥 시트, 넓은 화면은
 * 가운데 창이다. 한 틀 안에서 내용만 바꾸면 창을 다시 열지 않고 그 자리에서 바뀐다(삭제 확인이 충돌 판이 될 때).
 * 초점은 안의 내용이 useEffect에서 옮긴다.
 */
export default function DialogFrame({
  open,
  title,
  busy = false,
  titleFocusable = false,
  instantClose = false,
  closeButton = false,
  onClose,
  children,
}: DialogFrameProps) {
  const wide = useWideScreen()
  // 강제로 닫혔으면 Overlay가 다시 연다
  const close = busy ? ignore : onClose
  if (wide) {
    return (
      <CenterDialog
        open={open}
        title={title}
        titleFocusable={titleFocusable}
        instantClose={instantClose}
        closeButton={closeButton}
        closeDisabled={busy}
        onClose={close}
      >
        {children}
      </CenterDialog>
    )
  }
  return (
    <BottomSheet
      open={open}
      title={title}
      closeDisabled={busy}
      titleFocusable={titleFocusable}
      instantClose={instantClose}
      onClose={close}
    >
      <div className={styles.inSheet}>{children}</div>
    </BottomSheet>
  )
}

function ignore() {}
