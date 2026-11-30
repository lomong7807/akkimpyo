import { useId, type ReactNode } from 'react'
import type { To } from 'react-router'
import styles from './Card.module.css'
import { Link } from './Link'

interface CardProps {
  /**
   * 카드 머리. 카드 구역의 이름이 된다. 없으면 머리와 구역 이름 없이 카드 면만 둔다(내역의 합계·날짜 카드, plan-b 6.2).
   * 머리 없는 카드는 덧붙일 것(action)과 링크(to)를 쓰지 않는다.
   */
  title?: string
  /** 머리 오른쪽의 이동 화살표나 "모두 보기". 링크 카드(to)에서는 링크 안에 놓이므로 버튼·링크 같은 누를 수 있는 것을 넣지 않는다 */
  action?: ReactNode
  /** 주면 카드 전체가 이 주소로 가는 링크다(링크 카드) */
  to?: To
  /** 링크 카드의 링크 이름. 없으면 카드 안의 글 전체가 이름이 된다 */
  label?: string
  children?: ReactNode
}

/** 흰 카드(plan-b 4절). 구역 하나를 묶는다. 링크 카드는 마우스를 올렸을 때와 누를 때만 바탕이 바뀐다. */
export default function Card({ title, action, to, label, children }: CardProps) {
  const headingId = useId()
  if (title === undefined) return <div className={styles.card}>{children}</div>

  const content = (
    <>
      <div className={styles.head}>
        <h2 id={headingId} className={styles.title}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </>
  )

  if (to === undefined) {
    return (
      <section aria-labelledby={headingId} className={styles.card}>
        {content}
      </section>
    )
  }

  return (
    <section aria-labelledby={headingId} className={`${styles.card} ${styles.linkCard}`}>
      <Link to={to} aria-label={label} className={styles.link}>
        {content}
      </Link>
    </section>
  )
}
