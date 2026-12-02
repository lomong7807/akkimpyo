import { useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { useDragDown } from './dragDown'
import { X } from './icons'
import Overlay from './Overlay'
import { wideScreen } from './wideScreen'
import styles from './BottomSheet.module.css'

interface BottomSheetProps {
  open: boolean
  title: string
  /** X를 누를 수 없게 둔다(안에서 처리 중일 때). 닫는 다른 길은 onClose를 받는 쪽이 막는다. */
  closeDisabled?: boolean
  /** 안의 내용이 제목에 초점을 줄 수 있게 한다(tabindex=-1, 탭 순서에는 없다). 00-common 5.4 */
  titleFocusable?: boolean
  /**
   * 닫을 때 움직임 없이 그 처리 안에서 뺀다(Overlay). 닫은 처리 안에서 뒤 화면의 입력칸에 초점을 줘야 할 때 쓴다(D-05 저장)
   */
  instantClose?: boolean
  /**
   * 면의 크기. fit은 내용만큼(최대 화면의 90%)이다. full은 긴 글을 읽는 시트(A-03 (6) 보기)로, 휴대폰 배치는 아래에서 올라와
   * 화면 전체를 덮고 넓은 화면은 폭 640px·높이 80%의 가운데 창이다. 가운데 창은 끌어 닫지 않는다.
   */
  size?: 'fit' | 'full'
  onClose: () => void
  children: ReactNode
}

/** 바닥 시트(화면설계서 00-common 5.4). 초점은 안의 내용이 useEffect에서 옮긴다. */
export default function BottomSheet({
  open,
  title,
  closeDisabled = false,
  titleFocusable = false,
  instantClose = false,
  size = 'fit',
  onClose,
  children,
}: BottomSheetProps) {
  const titleId = useId()
  const sheet = useRef<HTMLDivElement>(null)
  const dragHandlers = useDragDown(sheet, onClose)
  return (
    <Overlay open={open} instantClose={instantClose} aria-labelledby={titleId} scrim onClose={onClose}>
      <div ref={sheet} className={size === 'full' ? `${styles.sheet} ${styles.full}` : styles.sheet}>
        <div
          className={styles.head}
          {...dragHandlers}
          onPointerDown={(event) => {
            if (size === 'fit' || !wideScreen().matches) dragHandlers.onPointerDown(event)
          }}
        >
          <div className={styles.handle} aria-hidden="true" />
          <div className={styles.titleRow}>
            <h2 id={titleId} className={styles.title} tabIndex={titleFocusable ? -1 : undefined}>
              {title}
            </h2>
            <Button kind="icon" icon={X} aria-label="닫기" disabled={closeDisabled} onClick={onClose} />
          </div>
        </div>
        <div className={styles.content}>{children}</div>
      </div>
    </Overlay>
  )
}
