import Card from '../../components/Card'
import FieldsSkeleton, { FieldSkeleton, ValueSkeleton } from '../../components/FieldsSkeleton'
import styles from './TransactionNew.module.css'

/**
 * 입력칸 모양의 뼈대: 유형(값 글자)과 위쪽 칸 다섯(금액, 가맹점/내용, 카테고리, 계좌, 날짜).
 * 칸처럼 흰 카드 한 장 안에 두어 칸이 들어올 때 카드가 새로 생기지 않는다(plan-b 6.3). 카드도 뼈대와 함께 300ms 뒤에 보인다
 */
export default function TransactionFieldsSkeleton() {
  return (
    <FieldsSkeleton>
      <Card>
        <div className={styles.cardFields}>
          <ValueSkeleton />
          {Array.from({ length: 5 }, (_, index) => (
            <FieldSkeleton key={index} />
          ))}
        </div>
      </Card>
    </FieldsSkeleton>
  )
}
