import type { CSSProperties } from 'react'
import fill from './barFill.module.css'
import type { CategoryColor } from './CategoryIcon'
import colors from './categoryColors.module.css'
import { shareText } from './share'
import styles from './StackedBar.module.css'

interface StackedBarProps {
  /** 앞에서부터 놓을 카테고리 조각. 폭은 금액의 몫이다 */
  segments: readonly { name: string; color: CategoryColor; amount: number }[]
  /** "그 밖" 금액(지출 합계에서 조각들의 합을 뺀 값). 0이면 그 조각과 범례 줄을 두지 않는다 */
  rest?: number
}

/**
 * 지출 합계를 카테고리 몫으로 나눈 누적 막대와 범례(guide 8.1, #464). 막대는 화면 낭독기가 읽지 않고 범례 글자를 읽는다.
 * 합계가 0원이면 press 색 트랙만 둔다.
 */
export default function StackedBar({ segments, rest = 0 }: StackedBarProps) {
  const parts = [
    ...segments.map(({ name, color, amount }) => ({ name, colorClass: colors[color], amount })),
    ...(rest > 0 ? [{ name: '그 밖', colorClass: styles.rest, amount: rest }] : []),
  ]
  const total = parts.reduce((sum, part) => sum + part.amount, 0)
  const shown = total > 0 ? parts : []
  // 지출 0원이면 차오를 것이 없어 트랙만 둔다
  const look = shown.length > 0 ? fill.barFill : styles.empty

  return (
    <div className={styles.root}>
      <div aria-hidden="true" className={`${styles.bar} ${look}`}>
        {shown.map((part, index) => (
          <span
            key={index}
            className={`${styles.segment} ${part.colorClass}`}
            style={{ '--grow': part.amount } as CSSProperties}
          />
        ))}
      </div>
      {shown.length > 0 && (
        <ul className={styles.legend}>
          {shown.map((part, index) => (
            <li key={index} className={styles.item}>
              <span aria-hidden="true" className={`${styles.dot} ${part.colorClass}`} />
              <span>{part.name}</span>{' '}
              <span className={`tabular-nums ${styles.share}`}>{shareText(part.amount, total)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
