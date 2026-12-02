import { useId, type InputHTMLAttributes } from 'react'
import styles from './Toggle.module.css'

type ToggleProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'className' | 'children'> & {
  /** 줄의 글자. 스위치의 이름이다 */
  label: string
  /** 줄 아래 도움말 */
  help?: string
}

/**
 * 스위치 한 줄(켜고 끄는 선택, 00-common 5.11, docs/design/guide.md 2.2 스위치). 화면을 옮기는 전환 줄(SwitchRow)과 다르다.
 * 네이티브 확인란에 role="switch"를 주고 모양만 바꾼다. 글자와 스위치가 함께 누르는 영역이고 높이는 44px 이상이다.
 * 스위치는 44 x 24px, 완전히 둥글고 켜짐 color-accent, 꺼짐 color-border-strong이다. 손잡이 색은 정의가 없어(T-4) color-surface다.
 */
export default function Toggle({ label, help, ...input }: ToggleProps) {
  const helpId = useId()
  return (
    <div className={styles.field}>
      <label className={styles.row}>
        <span className={styles.label}>{label}</span>
        <input
          {...input}
          type="checkbox"
          role="switch"
          className={styles.switch}
          aria-describedby={help ? helpId : undefined}
        />
      </label>
      {help && (
        <p id={helpId} className={styles.help}>
          {help}
        </p>
      )}
    </div>
  )
}
