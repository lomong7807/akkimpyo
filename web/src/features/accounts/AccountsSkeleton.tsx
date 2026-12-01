import { AmountRowSkeleton } from '../../components/AmountRow'
import Skeleton from '../../components/Skeleton'
import styles from './Accounts.module.css'

/** 모든 계좌 합계 한 줄, 묶음 머리 3개, 묶음마다 계좌 줄 2개 */
export default function AccountsSkeleton() {
  return (
    <Skeleton>
      <div className={styles.accounts}>
        <AmountRowSkeleton weight="total" className={`${styles.row} ${styles.total}`} />
        <GroupSkeleton />
        <GroupSkeleton />
        <GroupSkeleton />
      </div>
    </Skeleton>
  )
}

function GroupSkeleton() {
  return (
    <div className={styles.group}>
      <AmountRowSkeleton weight="group" className={`${styles.row} ${styles.head}`} />
      <AccountSkeleton />
      <AccountSkeleton />
    </div>
  )
}

function AccountSkeleton() {
  return (
    <AmountRowSkeleton className={`${styles.row} ${styles.account}`} />
  )
}
