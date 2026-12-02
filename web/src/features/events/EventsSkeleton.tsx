import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import styles from './Events.module.css'

/** 불러오는 중(F-01): 묶음 머리 1개와 이벤트 줄 3개 */
export default function EventsSkeleton() {
  return (
    <Skeleton>
      <div className={`${styles.events} ${styles.group}`}>
        <p className={styles.head}>
          <SkeletonBar kind="name" text="label" />
        </p>
        {[0, 1, 2].map((row) => (
          <RowSkeleton key={row} />
        ))}
      </div>
    </Skeleton>
  )
}

function RowSkeleton() {
  return (
    <div className={styles.row}>
      <SkeletonBar kind="name" text="body" />
      <span className={styles.period}>
        <SkeletonBar kind="name" text="caption" />
      </span>
    </div>
  )
}
