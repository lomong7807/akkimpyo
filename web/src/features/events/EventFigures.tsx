import Amount from '../../components/Amount'
import { totalKind } from '../../components/amountDisplay'
import AmountRow from '../../components/AmountRow'
import Card from '../../components/Card'
import CategoryIcon from '../../components/CategoryIcon'
import HeroAmount from '../../components/HeroAmount'
import type { NameBook } from '../transactions/listedText'
import type { EventDetail } from './eventTransactions'
import styles from './EventDetail.module.css'

/** 목록에 없는 카테고리 id의 이름. 아이콘도 미분류의 것이다(NameBook.look) */
const UNCATEGORIZED = '미분류'

/**
 * 숫자(F-03 (3)~(6), F-406). 모두 서버 값이다(서버 #729). 총액 카드에 큰 금액, 하루 평균, 기간 밖에서 직접 넣은 거래가 있을 때만
 * 그 안내를 둔다. 카테고리별은 서버 순서(금액 큰 순, 0원 없음)이고 음수는 맨 아래 "-"와 본문 글자색이다(작성자 판단 21).
 */
export default function EventFigures({ detail, names }: { detail: EventDetail; names: NameBook }) {
  return (
    <>
      <Card title="총액">
        <HeroAmount kind={totalKind('expense', detail.totalAmount)} value={detail.totalAmount} />
        <div className={styles.average}>
          <AmountRow
            nameTone="secondary"
            name="하루 평균"
            amount={<Amount kind={totalKind('expense', detail.dailyAverage)} value={detail.dailyAverage} />}
          />
          {detail.outOfPeriodCount > 0 && (
            <p className={styles.note}>기간 밖 거래 {detail.outOfPeriodCount}건은 하루 평균에서 뺐어요</p>
          )}
        </div>
      </Card>
      {detail.categories.length > 0 && (
        <Card title="카테고리별">
          {/* Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다 */}
          <ul role="list" className={styles.categories}>
            {detail.categories.map(({ categoryId, amount }) => (
              <AmountRow
                key={categoryId}
                as="li"
                name={
                  <span className={styles.category}>
                    <CategoryIcon {...names.look(categoryId)} size="small" />
                    {names.category(categoryId) ?? UNCATEGORIZED}
                  </span>
                }
                amount={<Amount kind={totalKind('expense', amount)} value={amount} />}
              />
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
