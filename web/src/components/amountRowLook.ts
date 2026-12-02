import type { ReactNode } from 'react'
import styles from './AmountRow.module.css'

/* 이름·금액 줄(AmountRow)과 줄 전체를 누르는 줄(AmountRowPress)이 함께 쓰는 선택지와 클래스 */

/**
 * 줄의 굵기(합계 굵기 선택지).
 * - item: 이름 본문, 금액 굵은 본문(계좌 줄)
 * - group: 이름 라벨 크기, 금액 굵은 본문(묶음 머리)
 * - total: 이름 본문, 금액 제목 크기(합계 줄)
 */
export type Weight = 'item' | 'group' | 'total'

export interface RowLook {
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

export interface RowContent {
  name: ReactNode
  /** 금액. 보통 <Amount /> */
  amount: ReactNode
}

const weightClasses: Record<Weight, string> = { item: styles.weightItem, group: styles.weightGroup, total: styles.weightTotal }

/** 줄의 클래스. 누르는 줄(AmountRowPress)도 같은 것을 쓴다 */
export function rowClass({ weight = 'item', wrap = 'half', nameTone = 'default', className }: RowLook): string {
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
