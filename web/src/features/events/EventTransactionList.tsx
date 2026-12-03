import { useId, type ReactNode, type Ref } from 'react'
import EmptyState from '../../components/EmptyState'
import { DayGroup } from '../transactions/DayGroup'
import type { NameBook } from '../transactions/listedText'
import { ledgerNow } from './eventPeriod'
import EventRowActions from './EventRowActions'
import type { EventTransaction } from './eventTransactions'
import styles from './EventDetail.module.css'

interface EventTransactionListProps {
  /** 구역 머리(h2). "묶인 거래"(7)나 "제외한 거래"(14). 뒤에 건수를 붙인다 */
  title: string
  /** 서버 순서(날짜 오름차순, 같은 날은 시각 순, 시각 없는 거래는 그날 끝) */
  items: EventTransaction[]
  names: NameBook
  /** 줄이 없을 때의 안내. 없으면 빈 구역도 숨긴다 */
  empty?: string
  /** 줄 아래에 빼기·되돌리기를 둔다(편집 이상) */
  editable: boolean
  /** 구역 머리. 줄이 옮겨 간 뒤 초점을 받는다 */
  headingRef: Ref<HTMLHeadingElement>
  /** 빼기·되돌리기가 성공하고 목록을 다시 받은 뒤 */
  onMoved: () => void
  /** 머리 줄 오른쪽의 동작("거래 넣기"). 줄이 없으면 빈 안내 안에만 둔다(designer #630) */
  action?: ReactNode
}

/**
 * 묶인 거래(F-03 (7)(9)(10))와 제외한 거래(14, F-407). 머리 아래에 날짜 묶음 머리(0.5)와 거래 줄(0.4)을 내역(D-01)처럼 날짜마다
 * 카드 하나로 묶는다. 이벤트 안의 줄만 보이므로 내역의 그날 합계와 달라 날짜 머리에 합계를 두지 않는다(designer #630).
 * 직접 넣은 줄에는 칩 "직접 넣음"(11)을 상태 칩 앞에 붙인다. 편집 이상이면 줄 아래에 빼기·되돌리기(12)(13)를 둔다.
 */
export default function EventTransactionList({
  title,
  items,
  names,
  empty,
  editable,
  headingRef,
  onMoved,
  action,
}: EventTransactionListProps) {
  const headingId = useId()
  if (items.length === 0 && empty === undefined) return null
  const today = ledgerNow().date
  return (
    <section aria-labelledby={headingId} className={styles.transactions}>
      <div className={styles.sectionHead}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles.sectionTitle}>
          {title} {items.length}건
        </h2>
        {items.length > 0 && action}
      </div>
      {items.length === 0 ? (
        <EmptyState description={empty ?? ''}>{action}</EmptyState>
      ) : (
        groupsOf(items).map(([date, group]) => (
          <DayGroup
            showEvent={false}
            key={date}
            date={date}
            today={today}
            total={undefined}
            items={group}
            names={names}
            leadChipOf={(item) => (item.eventMode === 'INCLUDED' ? '직접 넣음' : undefined)}
            afterRow={editable ? (item) => <EventRowActions item={item} names={names} onMoved={onMoved} /> : undefined}
            headingLevel={3}
            card
          />
        ))
      )}
    </section>
  )
}

/** 같은 날짜가 이어지는 줄끼리 묶는다. 서버 순서를 바꾸지 않는다 */
function groupsOf(items: EventTransaction[]): [string, EventTransaction[]][] {
  const groups: [string, EventTransaction[]][] = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last?.[0] === item.occurredOn) last[1].push(item)
    else groups.push([item.occurredOn, [item]])
  }
  return groups
}
