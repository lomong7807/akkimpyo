import { rowClass, type RowContent, type RowLook, type Weight } from './amountRowLook'
import { SkeletonBar } from './Skeleton'
import styles from './AmountRow.module.css'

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

/**
 * 이름·금액 줄(C-1, #496): [이름 … 금액(오른쪽 끝)]. 금액은 이름의 첫 줄에 맞추고, 좁으면 다음 줄 오른쪽으로 내린다.
 * 내려간 뒤에도 줄 폭보다 길 때만 금액 안에서 줄이 바뀐다. 이름은 줄임표 없이 줄을 바꾼다.
 * 계좌 목록의 모든 계좌 합계·묶음 머리, 내역·통계의 합계, 거래 상세의 유형·금액, 충돌 판의 거래 줄이 쓴다.
 * 줄 전체가 링크이면 AmountRowLink, 버튼이면 AmountRowButton을 쓴다(AmountRowPress).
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
