import { use, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Button, ButtonLink } from '../../components/Button'
import ConfirmDialog, { type ConfirmFailure } from '../../components/ConfirmDialog'
import { openedFromList } from '../../components/openedFromList'
import { SubScreen } from '../../components/Screen'
import { InPaneContext } from '../../components/sidePane'
import { useToast } from '../../components/ToastContext'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { DELETE, failureTextOf, offlineReasonOf } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { canEdit } from '../me/me'
import NotFoundPage from '../not-found/NotFoundPage'
import EventDetailBody from './EventDetailBody'
import { dayCount, ledgerNow, periodText } from './eventPeriod'
import type { LedgerEvent } from './events'
import EventsSkeleton from './EventsSkeleton'
import { isGone, useDeleteEvent } from './useDeleteEvent'
import { eventsKey, useEvents } from './useEvents'
import styles from './EventDetail.module.css'

/**
 * F-03 이벤트 상세. 이름과 기간(2)은 이벤트 목록에서 찾아 먼저 보이고, 숫자와 거래 목록은 이벤트 상세(E3)로 받는다(EventDetailBody).
 * 목록에 없으면 찾을 수 없음(N-01)이다.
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
      <SubScreen
        title={event.name}
        parent="/events"
        action={
          canEdit(ledger) && (
            <PaneLink kind="text" to={`/events/${event.id}/edit`}>
              수정
            </PaneLink>
          )
        }
      >
        <EventSummary event={event} basis={shown.basis} />
        <EventDetailBody key={event.id} eventId={event.id} />
        {canEdit(ledger) && (
          <>
            {/* (15) 복제(F-412). 반복 중지(16)가 생기면 옆에 둔다 */}
            <div className={styles.copySlot}>
              <PaneLink kind="secondary" to={`/events/${event.id}/copy`}>
                복제
              </PaneLink>
            </div>
            <DeleteEvent key={event.id} event={event} />
          </>
        )}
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

/**
 * (1) 수정(F-403)과 (15) 복제(F-412). 이벤트 수정·만들기(F-02)를 연다. 편집 이상만 본다.
 * F-02는 연결이 없어도 열리고 저장만 막으므로 이 버튼은 막지 않는다. 넓은 화면 오른쪽 칸의 상세면 F-02도 그 칸에 연다.
 */
function PaneLink({ kind, to, children }: { kind: 'text' | 'secondary'; to: string; children: ReactNode }) {
  const inPane = use(InPaneContext)
  return (
    <ButtonLink kind={kind} to={to} state={inPane ? openedFromList : undefined} preventScrollReset={inPane}>
      {children}
    </ButtonLink>
  )
}

/**
 * 이벤트 삭제(17, F-411). 화면 맨 아래에 떼어 둔 위험색 글자 버튼이고 편집 이상만 본다. 연결이 없으면 누를 수 없다(띠가 알린다).
 * 지우면 이벤트 목록으로 가고 토스트다. 그사이 지워졌으면(404) 목록에서 빠져 이 화면이 찾을 수 없음(N-01)이 된다.
 */
function DeleteEvent({ event }: { event: LedgerEvent }) {
  const navigate = useNavigate()
  const showToast = useToast()
  const deletion = useDeleteEvent(event.id)
  const online = useConnection() === 'online'
  const [asking, setAsking] = useState(false)
  const [failure, setFailure] = useState<ConfirmFailure>()

  function close() {
    setAsking(false)
    setFailure(undefined)
  }

  function send() {
    deletion.mutate(undefined, {
      onSuccess: () => {
        showToast('이벤트를 삭제했어요')
        navigate('/events', { replace: true })
      },
      onError: (error) => {
        if (!isGone(error)) setFailure({ message: failureTextOf(error, DELETE), focus: 'action' })
      },
    })
  }

  return (
    <>
      <div className={styles.deleteSlot}>
        <Button kind="text-danger" disabled={!online} onClick={() => setAsking(true)}>
          이벤트 삭제
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        title="이벤트를 삭제할까요?"
        description="이벤트만 지워지고 거래는 남아요. 묶였던 거래는 자동 상태로 돌아가요."
        closeLabel="닫기"
        actionLabel={failure ? '다시 시도' : '삭제'}
        busy={deletion.isPending || deletion.isSuccess}
        failure={failure}
        // 열린 채 연결이 끊기면 실행 버튼을 누를 수 없고 바로 위에 까닭을 보인다(00-common 5.6)
        actionDisabled={!online}
        reason={!online ? offlineReasonOf(DELETE) : undefined}
        onClose={close}
        onAction={send}
      />
    </>
  )
}
