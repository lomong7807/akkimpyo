import Amount from './Amount'
import fill from './barFill.module.css'
import CategoryIcon, { type CategoryColor } from './CategoryIcon'
import styles from './CategoryGaugeList.module.css'
import colors from './categoryColors.module.css'
import type { IconSvg } from './Icon'
import { shareText, shareWidth } from './share'

interface CategoryGaugeListProps {
  /** 놓을 순서대로의 카테고리(통계는 서버가 준 순서로 최대 5개) */
  items: readonly { name: string; color: CategoryColor; icon: IconSvg; amount: number }[]
  /** 몫(%)의 기준인 지출 합계. 목록에 없는 카테고리의 지출도 들어 있다 */
  total: number
}

/**
 * 카테고리 게이지 줄(guide 8.1, #464): [아이콘 원 | 이름 | % | 금액]과 그 아래 게이지. 1024px 이상은 한 줄이다.
 * 게이지 폭은 가장 큰 금액에 대한 비율이고, 게이지는 화면 낭독기가 읽지 않는다. 줄은 누를 수 없다.
 */
export default function CategoryGaugeList({ items, total }: CategoryGaugeListProps) {
  const largest = Math.max(0, ...items.map((item) => item.amount))
  return (
    <ul className={styles.list}>
      {items.map(({ name, color, icon, amount }, index) => (
        <li key={index} className={styles.row}>
          <span className={styles.icon}>
            <CategoryIcon color={color} icon={icon} size="small" />
          </span>
          <span className={styles.name}>{name}</span>{' '}
          <span className={`tabular-nums ${styles.share}`}>{shareText(amount, total)}</span>{' '}
          <span className={styles.amount}>
            <Amount kind="expense" value={amount} />
          </span>
          <span aria-hidden="true" className={styles.gauge}>
            <span className={`${styles.fill} ${colors[color]} ${fill.barFill}`} style={shareWidth(amount, largest)} />
          </span>
        </li>
      ))}
    </ul>
  )
}
