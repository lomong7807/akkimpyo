import { useEffect, useId, useRef, useState } from 'react'
import { amountText } from '../../components/amountDisplay'
import Amount from '../../components/Amount'
import EmptyState from '../../components/EmptyState'
import Icon from '../../components/Icon'
import { CaretRight } from '../../components/icons'
import { ButtonLink } from '../../components/Button'
import { Link } from '../../components/Link'
import { openedFromList } from '../../components/openedFromList'
import { MainScreen } from '../../components/Screen'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { canEdit } from '../me/me'
import { groupEvents, ledgerNow, periodText } from './eventPeriod'
import type { LedgerEvent } from './events'
import EventsSkeleton from './EventsSkeleton'
import { eventsKey, useEvents } from './useEvents'
import styles from './Events.module.css'

/** 지난 것을 한 번에 더 보이는 건수(F-01 (5)) */
const PAST_PAGE = 50

/**
 * F-01 이벤트 목록. 이벤트 목록은 기기에 남기지 않는다. 불러온 뒤 연결이 끊기면 목록을 두고 위에 기준 시각을 붙이고, 처음부터
 * 없으면 불러오지 못했다고 보인다(F-908).
 */
export default function EventsPage() {
  return (
    <MainScreen title="이벤트" titleHidden>
      <Events />
    </MainScreen>
  )
}

function Events() {
  const ledger = useCurrentLedger()
  const query = useEvents()
  const shown = useShown(query, eventsKey(ledger.id), null)
  // (3)은 불러오는 중에도, 연결이 없어도 보인다. 이벤트가 하나도 없으면 빈 상태의 버튼만 둔다(F-01 데이터 없음)
  const empty = shown.state === 'ready' && shown.data.length === 0
  return (
    <>
      {canEdit(ledger) && !empty && (
        <div className={styles.create}>
          <CreateEventLink />
        </div>
      )}
      {shown.state === 'ready' ? (
        <EventList events={shown.data} basis={shown.basis} />
      ) : shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : (
        <EventsSkeleton />
      )}
    </>
  )
}

/** 이벤트 만들기(F-02)를 여는 버튼. 넓은 화면에서는 오른쪽 칸에 열린다 */
function CreateEventLink({ children = '+ 이벤트 만들기' }: { children?: string }) {
  return (
    <ButtonLink kind="primary" to="/events/new" state={openedFromList}>
      {children}
    </ButtonLink>
  )
}

/** 묶음(4)과 이벤트 줄(5). 그릴 때마다 기기의 지금을 장부의 시간대로 바꿔 다시 나눈다(화면에 돌아올 때마다, F-401) */
function EventList({ events, basis }: { events: LedgerEvent[]; basis: number | undefined }) {
  const editable = canEdit(useCurrentLedger())
  if (events.length === 0) {
    if (!editable) return <EmptyState description="아직 만든 이벤트가 없어요" />
    return (
      <EmptyState description="여행이나 데이트처럼 기간이 있는 지출을 묶어 보세요">
        <CreateEventLink>이벤트 만들기</CreateEventLink>
      </EmptyState>
    )
  }
  const now = ledgerNow()
  const groups = groupEvents(events, `${now.date}T${now.time}`)
  return (
    <div className={styles.events}>
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      <EventGroup name="진행 중" events={groups.ongoing} today={now.date} />
      <EventGroup name="예정" events={groups.upcoming} today={now.date} />
      <PastGroup events={groups.past} today={now.date} />
    </div>
  )
}

interface GroupProps {
  name: string
  events: LedgerEvent[]
  today: string
  end?: React.ReactNode
}

/** 비어 있는 묶음은 숨긴다 */
function EventGroup({ name, events, today, end }: GroupProps) {
  const headingId = useId()
  if (events.length === 0) return null
  return (
    <section className={styles.group} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.head}>
        {name}
      </h2>
      {/* Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다 */}
      <ul role="list" aria-labelledby={headingId} className={styles.list}>
        {events.map((event) => (
          <li key={event.id}>
            <EventRow event={event} today={today} />
          </li>
        ))}
      </ul>
      {end}
    </section>
  )
}

/** 지난 것은 50건씩 보이고 목록 끝이 가까워지면 50건을 더 보인다. 서버는 모두 주므로 받지 않고 그리기만 늘린다 */
function PastGroup({ events, today }: Omit<GroupProps, 'name' | 'end'>) {
  const [limit, setLimit] = useState(PAST_PAGE)
  const end = useRef<HTMLDivElement>(null)
  const more = events.length > limit
  useEffect(() => {
    const target = end.current
    if (!more || !target) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLimit((current) => current + PAST_PAGE)
      },
      // 목록 끝이 화면 아래 한 화면 안에 들어오면 더 보인다(내역의 쪽 받기와 같다)
      { rootMargin: '0px 0px 100% 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [more, limit])
  return <EventGroup name="지난 것" events={events.slice(0, limit)} today={today} end={more && <div ref={end} />} />
}

/** 이벤트 줄(5). 첫 줄 이름과 `>`, 둘째 줄 기간, 셋째 줄 오른쪽 총액. 총액은 서버가 주기 시작하면(E3, #620) 보인다 */
function EventRow({ event, today }: { event: LedgerEvent; today: string }) {
  const period = periodText(event, today)
  const total = event.totalAmount
  const label = [event.name, period, total === undefined ? undefined : `총액 ${amountText('expense', total)}`]
  return (
    <Link to={`/events/${event.id}`} className={styles.row} aria-label={label.filter(Boolean).join(', ')}>
      <span className={styles.name}>{event.name}</span>
      <Icon icon={CaretRight} size={20} />
      <span className={`${styles.period} tabular-nums`}>{period}</span>
      {total !== undefined && (
        <span className={styles.total}>
          <Amount kind="expense" value={total} />
        </span>
      )}
    </Link>
  )
}
