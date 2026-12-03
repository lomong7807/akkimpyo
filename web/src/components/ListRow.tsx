import type { ReactNode } from 'react'
import Icon, { type IconSvg } from './Icon'
import { CaretRight } from './icons'
import { Link } from './Link'
import styles from './ListRow.module.css'

/** 줄의 묶음. 묶음이 이어지면 사이에 선을 긋는다. */
export function ListGroup({ children }: { children: ReactNode }) {
  return <ul className={styles.group}>{children}</ul>
}

// 모양은 화면에서 덮어쓰지 않는다
interface ListRowProps {
  icon: IconSvg
  children: ReactNode
}

/**
 * 누르면 다른 화면으로 가는 줄. value는 화살표 앞의 보조 글자다(예: L-04 구성원 줄의 "6명").
 * current는 두 칸 화면에서 오른쪽 칸에 연 줄이다(넓은 화면 설정 목록 M-02 (13)).
 */
export function ListLink({
  icon,
  to,
  value,
  current = false,
  children,
}: ListRowProps & { to: string; value?: ReactNode; current?: boolean }) {
  return (
    <li>
      <Link to={to} className={styles.row} aria-current={current ? 'page' : undefined}>
        <RowIcon icon={icon} />
        <span className={styles.name}>{children}</span>
        {value !== undefined && <span className={styles.value}>{value}</span>}
        <RowIcon icon={CaretRight} />
      </Link>
    </li>
  )
}

/** 누르면 동작하는 줄. 가는 곳이 없으므로 화살표가 없다. */
export function ListButton({ icon, onClick, children }: ListRowProps & { onClick: () => void }) {
  return (
    <li>
      <button type="button" className={styles.row} onClick={onClick}>
        <RowIcon icon={icon} />
        <span className={styles.name}>{children}</span>
      </button>
    </li>
  )
}

function RowIcon({ icon }: { icon: IconSvg }) {
  return (
    <span className={styles.icon}>
      <Icon icon={icon} size={20} />
    </span>
  )
}
