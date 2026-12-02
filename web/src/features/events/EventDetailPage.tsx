import { useParams } from 'react-router'
import { SubScreen } from '../../components/Screen'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import NotFoundPage from '../not-found/NotFoundPage'
import { dayCount, ledgerNow, periodText } from './eventPeriod'
import type { LedgerEvent } from './events'
import EventsSkeleton from './EventsSkeleton'
import { eventsKey, useEvents } from './useEvents'
import styles from './EventDetail.module.css'

/**
 * F-03 이벤트 상세. W8(#629)에서는 기간과 일수(2)만 둔다. 숫자와 묶인 거래는 W9(#630)이 이벤트 숫자(E3)로 더한다.
 * 이벤트 하나를 받는 경로가 아직 없어 이벤트 목록에서 찾는다. 목록에 없으면 찾을 수 없음(N-01)이다.
 */
export default function EventDetailPage() {
  const { id } = useParams()
  const ledger = useCurrentLedger()
  const query = useEvents()
  const shown = useShown(query, eventsKey(ledger.id), null)
  if (shown.state === 'ready') {
    const event = shown.data.find((item) => item.id === id)
    if (!event) return <NotFoundPage />
    return (
      <SubScreen title={event.name} parent="/events">
        <EventSummary event={event} basis={shown.basis} />
      </SubScreen>
    )
  }
  return (
    <SubScreen title="이벤트" parent="/events">
      {shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : (
        <EventsSkeleton />
      )}
    </SubScreen>
  )
}

/** 기간과 일수(2). 일수는 서버 값이 있으면 그것을 쓰고 없으면 센다(#673). 반복 거래 제외가 켜져 있으면 그 아래 보조 글자. 불러온 뒤 연결이 끊기면 그 아래에 기준 시각 */
function EventSummary({ event, basis }: { event: LedgerEvent; basis: number | undefined }) {
  return (
    <div className={styles.summary}>
      <p className="tabular-nums">{periodText(event, ledgerNow().date)}</p>
      <p className={`${styles.days} tabular-nums`}>{event.days ?? dayCount(event)}일</p>
      {event.excludeRecurring && <p className={styles.note}>반복 거래는 자동으로 묶지 않아요</p>}
      {basis !== undefined && (
        <p className={styles.note}>
          <BasisTime at={basis} />
        </p>
      )}
    </div>
  )
}
