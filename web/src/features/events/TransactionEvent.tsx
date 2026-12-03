import { Link } from '../../components/Link'
import type { NameBook } from '../transactions/listedText'
import EventRowActions from './EventRowActions'
import type { EventTransaction } from './eventTransactions'
import { useEvents } from './useEvents'
import styles from './EventDetail.module.css'

/* 거래 상세(D-06)의 (12) 이벤트와 (13) 이벤트 소속 바꾸기. 이벤트 화면의 부품을 쓰므로 이벤트 폴더에 둔다 */

const MODE_TEXT: Record<EventTransaction['eventMode'], string> = { AUTO: '자동', INCLUDED: '직접 포함', EXCLUDED: '직접 제외' }

/**
 * (12)의 값. `제주 여행 · 자동`, `제주 여행 · 직접 포함`, `이벤트 없음 · 직접 제외`, `이벤트 없음`이고 이벤트 이름을 누르면 이벤트 상세(F-03)다.
 * 원 거래를 따르는 환불(`원 거래를 따름`)은 원 거래 연결(3단계)과 함께 한다.
 */
export function EventValue({ item }: { item: EventTransaction }) {
  if (!item.event) return item.eventMode === 'EXCLUDED' ? `이벤트 없음 · ${MODE_TEXT.EXCLUDED}` : '이벤트 없음'
  return (
    <>
      <Link to={`/events/${encodeURIComponent(item.event.id)}`} className={styles.eventLink}>
        {item.event.name}
      </Link>
      {` · ${MODE_TEXT[item.eventMode]}`}
    </>
  )
}

/** (13) 편집 이상에게 (12) 아래 글자 버튼. 넣기는 장부에 이벤트가 하나 이상일 때다 */
export function EventActions({ item, names }: { item: EventTransaction; names: NameBook }) {
  const events = useEvents()
  return <EventRowActions item={item} names={names} place="detail" events={events.data ?? []} />
}
