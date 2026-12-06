import { useId, type ReactNode } from 'react'
import Amount from '../../components/Amount'
import { totalKind } from '../../components/amountDisplay'
import Card from '../../components/Card'
import CategoryIcon from '../../components/CategoryIcon'
import FoldingItems from '../../components/FoldingItems'
import { Link } from '../../components/Link'
import StatusChip from '../../components/StatusChip'
import { formatDate } from '../../lib/calendarDate'
import { transferLook } from '../categories/categoryLook'
import { PENDING_PATH } from '../sync/useSyncState'
import { detailOf, titleOf, type NameBook } from './listedText'
import type { ShownTransaction } from './pendingTransactions'
import { amountKindOf, refundNameOf } from './refundText'
import type { DayTotal } from './transactions'
import styles from './TransactionList.module.css'

/*
 * 날짜 묶음 머리(0.5)와 거래 줄(0.4). 내역(D-01)과 홈의 최근 거래(C-01), 달력(D-02)이 같은 것을 쓴다.
 * 줄의 좌우 여백은 놓는 곳이 CSS 변수 --row-inset으로 바꾼다(기본 16px, 홈의 최근 거래 카드는 0, 내역의 날짜 카드는 20px).
 */

interface DayGroupProps<T extends ShownTransaction> {
  date: string
  today: string
  /** 서버가 준 그날 전체 합계(보이는 보내지 않음 줄을 더한 것) */
  total: DayTotal | undefined
  items: T[]
  names: NameBook
  /** 줄마다 상태 칩 앞에 붙일 칩의 글자. 이벤트 상세의 "직접 넣음"(F-03 (11))이 쓴다 */
  leadChipOf?: (item: T) => string | undefined
  /** 줄(링크) 바로 아래에 둘 것. 이벤트 상세의 줄 동작(F-03 (12)(13))이 쓴다 */
  afterRow?: (item: T) => ReactNode
  /** 셋째 줄에 이벤트 이름을 둔다(D-01 (12)). 한 이벤트의 거래만 보이는 이벤트 상세는 끈다 */
  showEvent?: boolean
  /** 강조할 거래 id */
  highlighted?: string
  /** 넓은 화면 오른쪽 칸에 상세를 연 거래 id(D-01 (13)). 지금 것으로 표시하고 면 색으로 칠한다 */
  selected?: string
  /** 줄을 눌러도 스크롤을 맨 위로 옮기지 않는다. 목록이 그대로 남는 두 칸 화면이 쓴다 */
  preventScrollReset?: boolean
  /** 날짜 머리의 제목 단계. 화면 이름(h1) 바로 아래면 2, 구역 제목(h2) 아래면 3이다. 모양은 같다. */
  headingLevel: 2 | 3
  /** 날짜마다 머리 없는 카드 하나로 묶는다(내역, guide 9.3). 카드 머리 자리에 날짜와 그날 합계를 둔다 */
  card?: boolean
  /** 이미 카드 안에 놓인다(홈의 최근 거래 카드, guide 10.2). 날짜 머리는 카드 면 색이고 날짜는 내역의 날짜 카드와 같은 모양이다 */
  onCard?: boolean
  /** 처음 뒤에 들어오고 빠지는 줄을 펴고 접는다(guide 7.3, FoldingItems). 내역이 켠다 */
  moving?: boolean
  /** 켜진 렌더에서 들어오고 빠진 줄은 움직이지 않는다(FoldingItems의 still). 내역이 다음 쪽을 받은 렌더에 켠다 */
  still?: boolean
}

export function DayGroup<T extends ShownTransaction>(props: DayGroupProps<T>) {
  const { date, today, total, items, names, leadChipOf, afterRow, showEvent = true, highlighted, selected, preventScrollReset, headingLevel } = props
  const { card = false, onCard = false, moving = false, still } = props
  const headingId = useId()
  const Heading = `h${headingLevel}` as const
  const row = (item: T) => (
    <TransactionRow
      transaction={item}
      names={names}
      leadChip={leadChipOf?.(item)}
      eventName={showEvent ? eventNameOf(item) : undefined}
      after={afterRow?.(item)}
      dateId={headingId}
      highlighted={item.id === highlighted}
      selected={item.id === selected}
      preventScrollReset={preventScrollReset}
    />
  )
  const group = (
    <div className={card ? styles.cardGroup : styles.group}>
      <div className={onCard ? `${styles.dayHead} ${styles.onCard}` : styles.dayHead}>
        <Heading id={headingId} className={styles.date}>
          {formatDate(date, today)}
        </Heading>
        {total && <DaySums total={total} />}
      </div>
      {/* Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다. 줄이 없으면(달력의 빈 날) 목록을 두지 않는다 */}
      {items.length > 0 && (
        <ul role="list" aria-labelledby={headingId} className={styles.rows}>
          {moving ? (
            // 보내지 않은 줄이 서버에 닿아 같은 id의 서버 줄이 되어도 같은 줄로 본다(id 대소문자를 가리지 않는다)
            <FoldingItems items={items} keyOf={({ id }) => id.toLowerCase()} as="li" still={still}>
              {row}
            </FoldingItems>
          ) : (
            items.map((item) => <li key={item.id}>{row(item)}</li>)
          )}
        </ul>
      )}
    </div>
  )
  return card ? <Card>{group}</Card> : group
}

/**
 * 그날 합계(0.5). 지출만이면 지출, 수입만이면 수입, 둘 다면 수입과 지출, 둘 다 0이면 비운다. 환불만 있는 날의 음수 합계도
 * 0이 아니라 보이고, 본문 글자색과 "-"다(totalKind, #390).
 */
function DaySums({ total }: { total: DayTotal }) {
  if (total.income === 0 && total.expense === 0) return null
  return (
    <dl className={styles.daySums}>
      {total.income !== 0 && (
        <div className={styles.daySum}>
          <dt className={styles.daySumName}>수입</dt>
          <dd className={styles.daySumAmount}>
            <Amount kind={totalKind('income', total.income)} value={total.income} />
          </dd>
        </div>
      )}
      {total.expense !== 0 && (
        <div className={styles.daySum}>
          <dt className={styles.daySumName}>지출</dt>
          <dd className={styles.daySumAmount}>
            <Amount kind={totalKind('expense', total.expense)} value={total.expense} />
          </dd>
        </div>
      )}
    </dl>
  )
}

interface TransactionRowProps {
  transaction: ShownTransaction
  names: NameBook
  leadChip: string | undefined
  eventName: string | undefined
  after: ReactNode
  /** 날짜 묶음 머리의 id. 링크 이름에 날짜를 넣는다. */
  dateId: string
  highlighted: boolean
  selected: boolean
  preventScrollReset: boolean | undefined
}

/**
 * 거래 줄(0.4, guide 9.3). 줄 전체가 상세로 가는 링크다. 링크 이름은 aria-labelledby로 제목 전체, 금액, 날짜(묶음 머리), 시각,
 * 둘째 줄, 상태를 차례로 잇는다. 말줄임으로 잘린 제목도 화면 읽기에는 다 읽힌다.
 * 맨 앞은 카테고리 아이콘이고(이체는 이체 아이콘) 화면 읽기에는 없다. 시각은 둘째 줄 끝에 " · 12:30"으로 붙이되 화면 읽기에는
 * 지금처럼 날짜 다음에 한 번만 읽히도록 덧붙인 글을 숨기고 시각만 이름에 잇는다.
 * 기기에 쌓여 아직 서버에 없는 줄은 셋째 줄에 표시 칩 "보내지 않음"을 붙이고(C-01 (10), D-01 (11)), 서버가 거부한 줄은 그 자리에
 * 오류 칩 "보낼 수 없음"을 붙인다(D-01 (11), designer #235 Q2). 칩은 "취소"와 같은 자리다(0.4, designer #234 B). 이 줄은 서버에
 * 없어 상세를 열 수 없으므로 누르면 보내지 않은 입력 목록(B-05)으로 간다(0.4, C-01 (10), 작성자 판단 42, #236).
 * 제목과 둘째 줄은 한 덩어리(lead)다. 휴대폰 배치는 둘째 줄이 금액 아래로 내려가고, 넓은 화면 내역은 제목 옆에 둔다(D-01 넓은 화면).
 * 환불·돌려받음 지출은 수입과 같은 강조색과 "+"이고 칩 글자로 수입과 구분한다(00-common 2.2, 판단 7, #395). 칩이 여럿이면
 * 0.4의 순서(보내지 않음·보낼 수 없음, 취소, 환불·돌려받음)로 한 자리에 놓는다. 이벤트 상세의 "직접 넣음"은 그 앞이다(designer #630).
 */
/** 지금 속한 이벤트의 이름(계약 3절 Transaction.event). 소속이 실리지 않은 거래(기기에 남긴 것)는 없다 */
function eventNameOf(transaction: object): string | undefined {
  const { event } = transaction as { event?: { name?: unknown } | null }
  return typeof event?.name === 'string' ? event.name : undefined
}

function TransactionRow({ transaction, names, leadChip, eventName, after, dateId, highlighted, selected, preventScrollReset }: TransactionRowProps) {
  const id = useId()
  const title = titleOf(transaction, names)
  const detail = detailOf(transaction, names)
  const look = transaction.type === 'TRANSFER' ? transferLook : names.look(transaction.categoryId)
  const time = transaction.occurredTime
  const canceled = transaction.status === 'CANCELED'
  const refund = refundNameOf(transaction)
  const chips = [
    leadChip && <StatusChip key="lead">{leadChip}</StatusChip>,
    transaction.pending &&
      (transaction.rejected ? (
        <StatusChip key="pending" danger>
          보낼 수 없음
        </StatusChip>
      ) : (
        <StatusChip key="pending">보내지 않음</StatusChip>
      )),
    canceled && <StatusChip key="canceled">취소</StatusChip>,
    refund && <StatusChip key="refund">{refund}</StatusChip>,
  ].filter(Boolean)
  const labelledBy = [
    `${id}-title`,
    `${id}-amount`,
    dateId,
    time && `${id}-time`,
    detail && `${id}-detail`,
    (eventName || chips.length > 0) && `${id}-status`,
  ]
    .filter(Boolean)
    .join(' ')

  const className = highlighted || selected ? `${styles.row} ${styles.highlighted}` : styles.row
  const content = (
    <>
      <CategoryIcon {...look} size="large" />
      <span className={styles.body}>
        <span className={styles.first}>
          <span className={styles.lead}>
            <span id={`${id}-title`} className={styles.title}>
              {title}
            </span>
            {(detail || time) && (
              <span id={`${id}-detail`} className={styles.detail}>
                {detail}
                {time && (
                  <span aria-hidden="true">
                    {detail && ' · '}
                    <span id={`${id}-time`} className={`${styles.time} tabular-nums`}>
                      {time}
                    </span>
                  </span>
                )}
              </span>
            )}
          </span>
          <span id={`${id}-amount`} className={styles.amount}>
            <Amount kind={amountKindOf(transaction)} value={transaction.amount} canceled={canceled} />
          </span>
        </span>
        {/* 셋째 줄(0.4): 이벤트 이름, 상태 칩 차례다 */}
        {(eventName || chips.length > 0) && (
          <span id={`${id}-status`} className={styles.status}>
            {eventName && <span className={styles.event}>{eventName}</span>}
            {chips}
          </span>
        )}
      </span>
    </>
  )
  // 줄을 감싸는 li는 놓는 쪽(DayGroup)이 둔다
  return (
    <>
      <Link
        to={transaction.pending ? PENDING_PATH : `/transactions/${transaction.id}`}
        motion="forward"
        className={className}
        aria-labelledby={labelledBy}
        aria-current={selected ? 'page' : undefined}
        preventScrollReset={preventScrollReset}
      >
        {content}
      </Link>
      {after}
    </>
  )
}
