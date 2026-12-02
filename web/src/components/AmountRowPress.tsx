import Icon, { type IconSvg } from './Icon'
import { Link } from './Link'
import { rowClass, type RowContent, type RowLook } from './amountRowLook'
import styles from './AmountRow.module.css'

/*
 * 줄 전체를 누르는 이름·금액 줄(AmountRow). 계좌 목록처럼 따로 싣는 화면만 쓰므로 AmountRow와 나눠, 첫 화면 JS(홈과 뼈대가
 * 쓰는 AmountRow)에 들지 않게 한다(#252 기준값).
 */

interface AmountRowLinkProps extends RowLook, RowContent {
  to: string
  state?: unknown
  'aria-label'?: string
}

/** 누르면 다른 화면으로 가는 이름·금액 줄. 줄 전체가 링크 하나다(계좌 줄). 눌림·초점 모양은 화면이 className으로 준다 */
export function AmountRowLink({ to, state, 'aria-label': label, name, amount, ...look }: AmountRowLinkProps) {
  return (
    <Link to={to} state={state} aria-label={label} className={rowClass(look)}>
      <span className={styles.rowName}>{name}</span>
      <span className={styles.rowAmount}>{amount}</span>
    </Link>
  )
}

interface AmountRowButtonProps extends RowLook, RowContent {
  onClick: () => void
  /** 이름 요소의 id. 펼치는 목록의 aria-labelledby가 가리킬 때 쓴다 */
  nameId?: string
  /** 금액 바로 뒤에 두는 장식 아이콘(펼침 표시). 화면 읽기에는 없다 */
  icon?: IconSvg
  'aria-label'?: string
  'aria-expanded'?: boolean
  'aria-controls'?: string
}

/**
 * 누르면 그 자리에서 동작하는 이름·금액 줄. 줄 전체가 버튼 하나다(계좌 목록의 숨긴 계좌 묶음 머리, #541).
 * 버튼의 기본 모양만 지우고, 눌림·초점 모양과 높이는 화면이 className으로 준다.
 */
export function AmountRowButton({
  onClick,
  nameId,
  icon,
  'aria-label': label,
  'aria-expanded': expanded,
  'aria-controls': controls,
  name,
  amount,
  ...look
}: AmountRowButtonProps) {
  return (
    <button
      type="button"
      className={`${rowClass(look)} ${styles.button}`}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
    >
      <span id={nameId} className={styles.rowName}>
        {name}
      </span>
      <span className={`${styles.rowAmount} ${styles.amountWithIcon}`}>
        {amount}
        {icon && <Icon icon={icon} size={20} />}
      </span>
    </button>
  )
}
