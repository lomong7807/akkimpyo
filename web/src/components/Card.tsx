import { useId, type ReactNode } from 'react'
import type { To } from 'react-router'
import styles from './Card.module.css'
import { Link } from './Link'

interface CardProps {
  /**
   * 카드 머리. 카드 구역의 이름이 된다. 없으면 머리와 구역 이름 없이 카드 면만 둔다(내역의 합계·날짜 카드, guide 9.3).
   * 머리 없는 카드는 덧붙일 것(action)과 링크(to)를 쓰지 않는다.
   */
  title?: string
  /** 머리를 작은 보조 글자(text-label, 보조색)로 둔다. 안의 큰 숫자가 제목 노릇을 하는 카드에 쓴다(홈 이번 달 합계, guide 10.2) */
  quietTitle?: boolean
  /** 머리 오른쪽의 이동 화살표나 "모두 보기". 링크 카드(to)에서는 링크 안에 놓이므로 버튼·링크 같은 누를 수 있는 것을 넣지 않는다 */
  action?: ReactNode
  /** 주면 카드 전체가 이 주소로 가는 링크다(링크 카드) */
  to?: To
  /** 링크 카드의 링크 이름. 없으면 카드 안의 글 전체가 이름이 된다 */
  label?: string
  /** 바탕 색. 'accent'는 강조 바탕(--color-accent-weak)으로, 홈 이번 달 합계 카드와 통계 맨 위 카드에만 쓴다(guide 2.2). 없으면 흰 카드다 */
  tone?: 'accent'
  children?: ReactNode
}

/** 흰 카드(guide 10.2). 구역 하나를 묶는다. 링크 카드는 마우스를 올렸을 때와 누를 때만 바탕이 바뀐다. */
export default function Card({ title, quietTitle = false, action, to, label, tone, children }: CardProps) {
  const headingId = useId()
  const cardClass = tone === 'accent' ? `${styles.card} ${styles.accent}` : styles.card
  if (title === undefined) return <div className={cardClass}>{children}</div>

  const content = (
    <>
      <div className={styles.head}>
        <h2 id={headingId} className={quietTitle ? `${styles.title} ${styles.quietTitle}` : styles.title}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </>
  )

  if (to === undefined) {
    return (
      <section aria-labelledby={headingId} className={cardClass}>
        {content}
      </section>
    )
  }

  return (
    <section aria-labelledby={headingId} className={`${cardClass} ${styles.linkCard}`}>
      <Link to={to} aria-label={label} className={styles.link}>
        {content}
      </Link>
    </section>
  )
}
