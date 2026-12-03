import type { InputHTMLAttributes, ReactNode } from 'react'
import Icon from './Icon'
import { Check } from './icons'
import styles from './Checkbox.module.css'

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'children'> & {
  /** 줄의 글자. 확인란의 이름이다. 여러 줄이면(거래 넣기 판의 거래 줄) 그 글자 전체가 이름이다 */
  label: ReactNode
  /** 줄 오른쪽에 두는 것(글자 버튼 "보기" 등). 누르면 확인란이 바뀌는 영역 밖이다 */
  trailing?: ReactNode
}

/**
 * 확인란 한 줄(화면설계서 A-03 (6)). 네이티브 input type="checkbox"의 모양만 바꾼다. 확인란과 글자가 함께 누르는 영역이고
 * 높이는 44px 이상이다. 꺼짐은 1px color-border-strong 테두리, 켜짐은 color-accent 바탕에 color-on-accent Check 아이콘이다
 * (docs/design/guide.md 2.2).
 */
export default function Checkbox({ label, trailing, ...input }: CheckboxProps) {
  return (
    <div className={styles.row}>
      <label className={styles.choice}>
        <span className={styles.box}>
          <input {...input} type="checkbox" className={styles.input} />
          <Icon icon={Check} size={16} />
        </span>
        <span className={styles.label}>{label}</span>
      </label>
      {trailing}
    </div>
  )
}
