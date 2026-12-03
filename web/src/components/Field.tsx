import { useId, type ReactNode } from 'react'
import ErrorMessage from './ErrorMessage'
import styles from './Field.module.css'
import { useFieldLook, type FieldLook } from './fieldLook'

export interface FieldLabels {
  label: string
  /** 선택 칸. 상자 칸은 이름 뒤에 "(선택)", 밑줄 칸은 이름 아래에 작은 "선택"을 둔다(화면설계서 00-common 5.2). */
  optional?: boolean
  help?: string
  error?: string
  /**
   * 이름을 화면 읽기에만 둔다. 칸 여럿을 한 이름 아래에 나란히 둘 때 쓴다(D-05 (8) "날짜·시각"). 묶음의 이름은 부르는 쪽이 보인다.
   */
  labelHidden?: boolean
  /**
   * 도움말을 화면 읽기에만 둔다. 칸의 설명(aria-describedby)과 그 순서는 보일 때와 같다. 홈 한 줄 입력 하나만 쓴다(guide 10.4, 시안 E E-6).
   */
  helpHidden?: boolean
  /** 칸 모양. 없으면 둘레가 정한다. 밑줄 칸 묶음 안에서도 상자로 남는 칸(메모, 환불 구분)은 'box'다. */
  look?: FieldLook
}

interface FieldProps extends FieldLabels {
  /** 칸이 여럿인 묶음. 이름을 한 칸과 묶지 않고 글자로만 둔다. 묶음은 스스로 이름을 단다. */
  group?: boolean
  /** 글자 수 제한이 있는 칸의 지금 글자 수와 최대. 최대에 가까워지면 보인다. */
  count?: { current: number; max: number }
  /** 칸. 받은 속성을 칸의 요소에 넘겨 모양을 입히고 이름과 설명을 잇는다. */
  children: (control: { id: string; className: string; 'aria-describedby': string | undefined }, labelId: string) => ReactNode
}

/**
 * 입력칸의 틀(화면설계서 00-common 5.2). 이름, 칸, 도움말, 오류 문구를 놓는다.
 * 밑줄 칸은 이름이 왼쪽 열, 칸과 문구가 오른쪽 열이고 줄 아래에 밑줄 하나를 긋는다(guide 10.4).
 */
export default function Field({
  label,
  optional = false,
  help,
  error,
  labelHidden = false,
  helpHidden = false,
  look,
  group = false,
  count,
  children,
}: FieldProps) {
  const id = useId()
  const underline = useFieldLook(look) === 'underline'
  const labelId = `${id}-label`
  const helpId = `${id}-help`
  const countId = `${id}-count`
  const errorId = `${id}-error`
  // 제한의 80%를 넘으면 보인다(화면설계서 00-common 4.4)
  const shownCount = count && count.current > count.max * 0.8 ? `${count.current}/${count.max}` : undefined
  const describedBy = [help && helpId, shownCount && countId, error && errorId].filter(Boolean).join(' ')
  const className = `${styles.control}${underline ? ` ${styles.bare}` : ''}${error ? ` ${styles.invalid}` : ''}`
  // 밑줄 칸도 화면 읽기 이름은 상자 칸과 같은 "{이름} (선택)"이다. 보이는 "선택"은 이름 아래에 따로 둔다
  const name = optional ? (
    underline ? (
      <>
        {label} <span className={styles.hidden}>(선택)</span>
      </>
    ) : (
      `${label} (선택)`
    )
  ) : (
    label
  )
  const labelClass = labelHidden ? styles.hidden : styles.label
  const shownHelp = helpHidden ? undefined : help
  return (
    <div className={underline ? `${styles.row}${error ? ` ${styles.invalidRow}` : ''}` : styles.field}>
      <div className={styles.name}>
        {group ? (
          <span id={labelId} className={labelClass}>
            {name}
          </span>
        ) : (
          <label id={labelId} htmlFor={id} className={labelClass}>
            {name}
          </label>
        )}
        {underline && optional && (
          <span className={styles.optional} aria-hidden="true">
            선택
          </span>
        )}
      </div>
      <div className={styles.box}>{children({ id, className, 'aria-describedby': describedBy || undefined }, labelId)}</div>
      {(shownHelp || shownCount) && (
        <div className={styles.hint}>
          {shownHelp && <p id={helpId}>{shownHelp}</p>}
          {shownCount && (
            <p id={countId} className={`${styles.count} tabular-nums`}>
              {shownCount}
            </p>
          )}
        </div>
      )}
      {help && helpHidden && (
        <p id={helpId} className={styles.hidden}>
          {help}
        </p>
      )}
      {error && <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </div>
  )
}
