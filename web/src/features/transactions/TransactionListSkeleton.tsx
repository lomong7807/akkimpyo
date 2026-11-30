import Card from '../../components/Card'
import { MonthNavigationSpace } from '../../components/MonthNavigationSpace'
import { SegmentedLinksSpace } from '../../components/SegmentedLinksSpace'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import styles from './TransactionList.module.css'

/**
 * 첫 불러오기의 뼈대(D-01 상태): 합계 카드 두 줄, 날짜 카드 1개(머리와 거래 줄 5개). 실제와 같은 카드와 줄을 같은 CSS로
 * 놓고 글자 자리에 막대를 두어, 내용으로 바뀔 때 합계와 첫 카드가 밀리지 않는다. 넓은 화면의 합계는 실제처럼 한 줄이다.
 */
export default function TransactionListSkeleton() {
  return (
    <Skeleton>
      <div className={styles.totalsCard}>
        <Card>
          <div className={styles.totals}>
            <div className={`${styles.total} ${styles.totalSkeleton}`}>
              <SkeletonBar kind="name" text="body" />
              <SkeletonBar kind="amount" text="title" />
            </div>
            <div className={`${styles.total} ${styles.totalSkeleton}`}>
              <SkeletonBar kind="name" text="body" />
              <SkeletonBar kind="amount" text="title" />
            </div>
          </div>
        </Card>
      </div>
      <div className={styles.days}>
        <Card>
          <div className={styles.cardGroup}>
            <DayHeadSkeleton />
            <RowsSkeleton count={5} />
          </div>
        </Card>
      </div>
    </Skeleton>
  )
}

/** 내역의 코드를 받는 동안(#251): 달 이동과 목록 | 달력 전환 자리를 비워 두고 그 아래에 첫 불러오기의 뼈대를 둔다. 배치는 내역 화면과 같다. */
export function HistorySkeleton() {
  return (
    <div className={styles.history}>
      <div className={`${styles.monthNavigation} ${styles.monthBar}`}>
        <div className={styles.monthMove}>
          <MonthNavigationSpace />
        </div>
        <div className={styles.viewSwitch}>
          <SegmentedLinksSpace labels={['목록', '달력']} current="목록" />
        </div>
      </div>
      <TransactionListSkeleton />
    </div>
  )
}

/** 날짜 묶음 머리 모양의 뼈대. 날짜와 그날 합계 자리에 막대를 둔다. onCard는 DayGroup의 같은 이름 선택값과 같다. */
export function DayHeadSkeleton({ onCard = false }: { onCard?: boolean }) {
  return (
    <div className={onCard ? `${styles.dayHead} ${styles.onCard}` : styles.dayHead}>
      <SkeletonBar kind="name" text="label" />
      <SkeletonBar kind="amount" text="label" />
    </div>
  )
}

/** 거래 줄 모양의 뼈대. 아이콘 칸은 비우고 제목과 금액, 둘째 줄에 막대를 둔다. */
export function RowsSkeleton({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <div key={index} className={styles.row}>
      <span />
      <span className={styles.body}>
        <span className={styles.first}>
          <SkeletonBar kind="name" text="body" />
          <SkeletonBar kind="amount" text="body" />
        </span>
        <span className={`${styles.detail} ${styles.detailSkeleton}`}>
          <SkeletonBar kind="name" text="label" />
        </span>
      </span>
    </div>
  ))
}
