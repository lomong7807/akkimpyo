import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import ErrorMessage from '../../components/ErrorMessage'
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
  /** 고치는 이벤트의 id. 겹침 검사에서 뺀다(F-403) */
  selfId?: string
  /** 저장 버튼 바로 위에 실패 줄 대신 보이는 것(수정 중 지워짐) */
  notice?: ReactNode
  /** 복제(F-412)면 원본 길이(분). 종료가 시작을 따라온다 */
  follow?: number
}

/**
 * F-02 이벤트 만들기·수정의 칸과 저장. 연결이 없어도 열리고 값을 쓸 수 있지만 저장은 비활성이고 바로 위에 "연결되면 저장할 수 있어요"를 보인다.
 * 겹침(F-404)은 서버에 미리 묻는 곳이 없어, 시작과 종료가 모두 맞으면 이 장부의 이벤트 목록(F-01과 같은 쿼리)과 견줘 기기에서 검사한다.
 * 저장은 늘 보내고, 서버가 겹침(OVERLAP)으로 거부하면 목록을 다시 받아 같은 안내를 보이며 그 자리로 화면을 옮긴다. 기간을 바꾸면
 * 거부된 표시는 지우고 다시 기기에서 검사한다.
 */
export default function EventFormScreen({ title, form, guard, save, selfId, notice, follow }: EventFormScreenProps) {
  const events = useEvents()
  const online = useConnection() === 'online'
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()
  const [sender, setSender] = useState<'save' | 'retry'>('save')
  // 겹침으로 거부된 기간. 기간을 바꾸면 지운다
  const [overlapOf, setOverlapOf] = useState<string>()
  // 거부된 뒤 그려지면 겹침 안내가 보이게 옮긴다
  const overlapNotice = useRef<HTMLDivElement>(null)
  const scrollToOverlap = useRef(false)

  const { busy } = save
  const period = `${startOf(form.values)}~${endOf(form.values)}`
  if (!online && failure && !failure.lost) setFailure(undefined)
  if (overlapOf !== undefined && overlapOf !== period) setOverlapOf(undefined)
  const shown = notice === undefined ? failure : undefined
  const overlapping = overlappingEvents(events.data ?? [], form.values, selfId)

  useEffect(() => {
    if (!scrollToOverlap.current || !overlapNotice.current) return
    scrollToOverlap.current = false
    overlapNotice.current.scrollIntoView({ block: 'nearest' })
  })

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
      scrollToOverlap.current = true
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
          {(overlapping.length > 0 || overlapOf !== undefined) && <OverlapNotice ref={overlapNotice} events={overlapping} />}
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
 * 겹침 안내(F-02 (11)). 저장 실패 안내와 같은 위험색 문구(WarningCircle) 아래에 겹친 이벤트마다 보조 글자 한 줄 `이름 · 기간`을
 * 시작이 이른 순으로 모두 둔다. 서버가 거부했는데 목록에서 겹친 이벤트를 찾지 못하면(그사이 지워졌거나 목록을 받지 못함) 첫 문장만 보인다.
 */
function OverlapNotice({ events, ref }: { events: LedgerEvent[]; ref: Ref<HTMLDivElement> }) {
  const today = ledgerNow().date
  return (
    <div ref={ref} role="alert" className={styles.overlap}>
      <ErrorMessage>기간이 겹치는 이벤트가 있어요. 시작 일시나 종료 일시를 바꿔 주세요.</ErrorMessage>
      {events.length > 0 && (
        <ul className="tabular-nums">
          {events.map((event) => (
            <li key={event.id}>
              {event.name} · {periodText(event, today)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
