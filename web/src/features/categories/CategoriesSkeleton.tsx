import Card from '../../components/Card'
import { SegmentedChoiceSpace } from '../../components/SegmentedChoiceSpace'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import styles from './Categories.module.css'

const rows = Array.from({ length: 8 }, (_, index) => index)

/** 흰 카드 안의 카테고리 줄 8개. 아이콘 자리는 비워 둔다. 유형 고르기는 응답을 기다리지 않으므로 뼈대가 없다. */
export default function CategoriesSkeleton() {
  return (
    <Skeleton>
      <Card>
        {rows.map((row) => (
          <div key={row} className={styles.row}>
            <span className={styles.iconSpace} />
            <SkeletonBar kind="name" text="body" />
          </div>
        ))}
      </Card>
    </Skeleton>
  )
}

/** 카테고리의 코드를 받는 동안(#251): 유형 고르기 자리를 비워 두고 그 아래에 줄의 뼈대를 둔다. 배치는 카테고리 화면과 같다. */
export function CategoriesScreenSkeleton() {
  return (
    <>
      <div className={styles.kind}>
        {/* 구분은 지출·수입 두 칸이다(CategoriesPage의 kindOptions) */}
        <SegmentedChoiceSpace count={2} />
      </div>
      <CategoriesSkeleton />
    </>
  )
}
