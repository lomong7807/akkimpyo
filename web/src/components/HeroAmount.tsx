import Amount from './Amount'
import type { AmountKind } from './amountDisplay'
import styles from './HeroAmount.module.css'

interface HeroAmountProps {
  /** 금액의 종류. 색과 부호를 정한다(Amount). 합계는 totalKind로 고른다 */
  kind: Exclude<AmountKind, 'transfer'>
  value: number
}

/**
 * 카드 맨 위의 큰 금액(text-hero, 왼쪽 정렬, L-12). 줄을 바꾸지 않고, 칸 폭을 넘으면(글자 200% 등) text-title로 내린다.
 * 같은 금액 두 벌을 한 줄에 놓고 CSS가 고른다(HeroAmount.module.css). 작은 짝은 화면 낭독기가 읽지 않는다.
 * 통계의 지출 합계 카드(#465)가 쓴다.
 */
export default function HeroAmount({ kind, value }: HeroAmountProps) {
  return (
    <p className={styles.hero}>
      <span className={styles.heroFallback} aria-hidden="true">
        <span className={styles.heroStrut} />
        <span className={styles.heroFallbackAmount}>
          <Amount kind={kind} value={value} />
        </span>
      </span>
      <span className={styles.heroAmount}>
        <Amount kind={kind} value={value} />
      </span>
    </p>
  )
}
