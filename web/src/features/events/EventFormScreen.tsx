import { useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import FullScreenForm from '../../components/FullScreenForm'
import RetryMessage from '../../components/RetryMessage'
import type { LeaveGuard } from '../../components/useLeaveGuard'
import { failureTextOf, isConnectionLost, offlineReasonOf, SAVE } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import EventFields from './EventFields'
import { isOverlap, overlappingEvents, rejectedEventFields, toEventRequest } from './eventForm'
import { endOf, ledgerNow, periodText, startOf } from './eventPeriod'
import type { EventRequest, LedgerEvent } from './events'
import type { EventForm } from './useEventForm'
import { useEvents } from './useEvents'
import styles from './EventFields.module.css'

/** 겹침 안내에 이름을 보이는 이벤트 수(F-02 (11)) */
const OVERLAP_SHOWN = 3

/** 저장 요청. 만들기와 수정이 각자 준다 */
export interface EventSave {
  /** 보내는 중이거나 저장하고 떠나는 중. 칸을 잠근다 */
  busy: boolean
  /** 지난 요청의 상태를 지운다 */
  reset: () => void
  /** 검사를 마친 값을 보낸다. 이 화면이 다룰 실패면 onError를 부른다 */
  send: (request: EventRequest, onError: (error: Error) => void) => void
}

interface EventFormScreenProps {
  title: string
  form: EventForm
  guard: LeaveGuard
  save: EventSave
  /** 고치는 이벤트의 id. 겹침 안내에서 뺀다(F-403) */
  selfId?: string
  /** 저장 버튼 바로 위에 실패 줄 대신 보이는 것(수정 중 지워짐) */
  notice?: ReactNode
  /** 복제(F-412)면 원본 길이(분). 종료가 시작을 따라온다 */
  follow?: number
}

/**
 * F-02 이벤트 만들기·수정의 칸과 저장. 연결이 없어도 열리고 값을 쓸 수 있지만 저장은 비활성이고 바로 위에 "연결되면 저장할 수 있어요"를 보인다.
 * 겹침을 미리 묻는 경로가 없어 저장이 겹침(OVERLAP)으로 거부되면 목록을 다시 받아 겹친 이벤트를 찾는다. 기간을 바꾸면 안내가 사라진다.
 */
export default function EventFormScreen({ title, form, guard, save, selfId, notice, follow }: EventFormScreenProps) {
  const events = useEvents()
  const online = useConnection() === 'online'
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()
  const [sender, setSender] = useState<'save' | 'retry'>('save')
  // 겹침으로 거부된 기간. 기간을 바꾸면 지운다
  const [overlapOf, setOverlapOf] = useState<string>()

  const { busy } = save
  const period = `${startOf(form.values)}~${endOf(form.values)}`
  if (!online && failure && !failure.lost) setFailure(undefined)
  if (overlapOf !== undefined && overlapOf !== period) setOverlapOf(undefined)
  const shown = notice === undefined ? failure : undefined

  function submit(from: 'save' | 'retry' = 'save') {
    if (busy || !online) return
    if (!form.checkAll()) {
      save.reset()
      setFailure(undefined)
      return
    }
    setSender(from)
    save.send(toEventRequest(form.values), showFailure)
  }

  function showFailure(error: Error) {
    if (isOverlap(error)) {
      setFailure(undefined)
      setOverlapOf(period)
      void events.refetch()
      return
    }
    const rejected = rejectedEventFields(error, ledgerNow().date)
    if (rejected) form.reject(rejected)
    setFailure((last) =>
      rejected ? undefined : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, SAVE), lost: isConnectionLost(error) },
    )
  }

  return (
    <FullScreenForm
      title={title}
      guard={guard}
      onSubmit={submit}
      bottom={
        <>
          {overlapOf !== undefined && (
            <OverlapNotice events={overlappingEvents(events.data ?? [], form.values, selfId)} found={!events.isFetching} />
          )}
          {notice}
          {shown !== undefined && (
            <RetryMessage
              failures={shown.count}
              onRetry={() => submit('retry')}
              busy={busy && sender === 'retry'}
              disabled={(busy && sender === 'save') || !online}
            >
              {shown.text}
            </RetryMessage>
          )}
          {!online && shown === undefined && notice === undefined && <DisabledReason>{offlineReasonOf(SAVE)}</DisabledReason>}
          <Button kind="primary" type="submit" busy={busy && sender === 'save'} disabled={(busy && sender === 'retry') || !online}>
            저장
          </Button>
        </>
      }
    >
      <EventFields form={form} readOnly={busy} follow={follow} />
    </FullScreenForm>
  )
}

/**
 * 겹침 안내(F-02 (11)). 겹친 이벤트마다 `이름 · 기간`, 3개까지이고 더 있으면 "외 n개". 다시 받은 목록에 겹친 것이 없으면
 * 그사이에 지워진 것이라 다시 저장해 보라고 한다(architect #674).
 */
function OverlapNotice({ events, found }: { events: LedgerEvent[]; found: boolean }) {
  const today = ledgerNow().date
  const rest = events.length - OVERLAP_SHOWN
  return (
    <div role="alert" className={styles.overlap}>
      <p>기간이 겹치는 이벤트가 있어요</p>
      {events.length > 0 ? (
        <ul>
          {events.slice(0, OVERLAP_SHOWN).map((event) => (
            <li key={event.id}>
              {event.name} · {periodText(event, today)}
            </li>
          ))}
          {rest > 0 && <li>외 {rest}개</li>}
        </ul>
      ) : (
        found && <p>겹친 이벤트를 찾지 못했어요. 다시 저장해 보세요.</p>
      )}
    </div>
  )
}
