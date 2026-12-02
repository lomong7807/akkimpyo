import type { ReactNode } from 'react'
import Icon, { type IconSvg } from './Icon'
import { Link } from './Link'
import { SkeletonBar } from './Skeleton'
import styles from './AmountRow.module.css'

/**
 * 줄의 굵기(합계 굵기 선택지).
 * - item: 이름 본문, 금액 굵은 본문(계좌 줄)
 * - group: 이름 라벨 크기, 금액 굵은 본문(묶음 머리)
 * - total: 이름 본문, 금액 제목 크기(합계 줄)
 */
type Weight = 'item' | 'group' | 'total'

interface RowLook {
  weight?: Weight
  /**
   * 좁을 때 금액을 내리는 기준. half(기본)는 이름 자리가 줄의 절반보다 좁아지면 다음 줄 오른쪽으로 내린다.
   * fit은 이름 자리를 넓히지 않고 금액이 줄에 안 들어갈 때만 내린다(넓은 화면에서 여러 쌍을 한 줄에 모으는 내역 합계).
   * none은 내리지 않는다. 이름이 남은 폭을 다 쓰고 금액은 줄의 절반까지만 차지한다(이름이 여러 줄인 충돌 판 거래 줄)
   */
  wrap?: 'half' | 'fit' | 'none'
  /** 이름 글자색. secondary는 보조 글자색이다 */
  nameTone?: 'default' | 'secondary'
  /** 뿌리 요소에 더할 화면의 클래스. 줄의 안쪽 여백과 높이만 정한다. 글자와 배치는 덮어쓰지 않는다 */
  className?: string
}

interface RowContent {
  name: ReactNode
  /** 금액. 보통 <Amount /> */
  amount: ReactNode
}

interface AmountRowProps extends RowLook, RowContent {
  /** 뿌리 요소. 기본은 문단(p)이다. 이름이 소제목이거나 정의 목록 안의 한 쌍이면 div, 목록(ul) 안의 한 줄이면 li로 한다 */
  as?: 'p' | 'div' | 'li'
  /**
   * 이름 요소. dt이면 금액은 dd가 되어 정의 목록(dl) 안의 한 쌍이 된다(이때 as는 div).
   * div이면 이름 자리에 문단 여러 개(첫 줄·둘째 줄·칩)를 넣고, 금액도 문단(p)이 된다(이때 as는 div나 li)
   */
  nameAs?: 'span' | 'h2' | 'dt' | 'div'
  /** 이름 요소의 id. 목록의 aria-labelledby가 가리킬 때 쓴다 */
  nameId?: string
}

const weightClasses: Record<Weight, string> = { item: styles.weightItem, group: styles.weightGroup, total: styles.weightTotal }

function rowClass({ weight = 'item', wrap = 'half', nameTone = 'default', className }: RowLook): string {
  return [
    styles.amountRow,
    weightClasses[weight],
    wrap === 'half' && styles.wrapHalf,
    wrap === 'none' && styles.wrapNone,
    nameTone === 'secondary' && styles.toneSecondary,
    className,
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * 이름·금액 줄(C-1, #496): [이름 … 금액(오른쪽 끝)]. 금액은 이름의 첫 줄에 맞추고, 좁으면 다음 줄 오른쪽으로 내린다.
 * 내려간 뒤에도 줄 폭보다 길 때만 금액 안에서 줄이 바뀐다. 이름은 줄임표 없이 줄을 바꾼다.
 * 계좌 목록의 모든 계좌 합계·묶음 머리, 내역·통계의 합계, 거래 상세의 유형·금액, 충돌 판의 거래 줄이 쓴다.
 * 줄 전체가 링크이면 AmountRowLink, 버튼이면 AmountRowButton을 쓴다.
 */
export default function AmountRow({ as: Root = 'p', nameAs: Name = 'span', nameId, name, amount, ...look }: AmountRowProps) {
  const Value = Name === 'dt' ? 'dd' : Name === 'div' ? 'p' : 'span'
  return (
    <Root className={rowClass(look)}>
      <Name id={nameId} className={styles.rowName}>
        {name}
      </Name>
      <Value className={styles.rowAmount}>{amount}</Value>
    </Root>
  )
}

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

const skeletonTexts = {
  item: ['body', 'body'],
  group: ['label', 'body'],
  total: ['body', 'title'],
} as const satisfies Record<Weight, readonly [string, string]>

/**
 * 이름·금액 줄의 뼈대. 실제 줄과 같은 선택지를 받아 같은 클래스의 줄에 그 굵기의 글자 크기만 한 막대 두 개를 둔다
 * (Skeleton 안에 놓는다). 그래야 내용으로 바뀔 때 줄이 밀리지 않는다.
 */
export function AmountRowSkeleton(look: RowLook) {
  const [nameText, amountText] = skeletonTexts[look.weight ?? 'item']
  return (
    <div className={rowClass(look)}>
      <SkeletonBar kind="name" text={nameText} />
      <SkeletonBar kind="amount" text={amountText} />
    </div>
  )
}
