import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import FullScreenForm from '../../components/FullScreenForm'
import RetryMessage from '../../components/RetryMessage'
import { useToast } from '../../components/ToastContext'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { failureTextOf, isConnectionLost, offlineReasonOf, SAVE } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import EventFields from './EventFields'
import { eventValuesOf, isOverlap, overlappingEvents, rejectedEventFields, toEventRequest } from './eventForm'
import { endOf, ledgerNow, periodText, startOf } from './eventPeriod'
import type { LedgerEvent } from './events'
import { useCreateEvent } from './useCreateEvent'
import { useEventForm } from './useEventForm'
import { useEvents } from './useEvents'
import styles from './EventFields.module.css'

const LIST = '/events'
/** 겹침 안내에 이름을 보이는 이벤트 수(F-02 (11)) */
const OVERLAP_SHOWN = 3

/**
 * F-02 이벤트 만들기. 연결이 없어도 열리고 값을 쓸 수 있지만 저장은 비활성이고 바로 위에 "연결되면 저장할 수 있어요"를 보인다.
 * 겹침을 미리 묻는 경로가 없어 저장이 겹침(OVERLAP)으로 거부되면 목록을 다시 받아 겹친 이벤트를 찾는다. 기간을 바꾸면 안내가 사라진다.
 */
export default function EventAddPage() {
  const navigate = useNavigate()
  const showToast = useToast()
  const creation = useCreateEvent()
  const events = useEvents()
  const form = useEventForm()
  const online = useConnection() === 'online'
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()
  const [sender, setSender] = useState<'save' | 'retry'>('save')
  // 겹침으로 거부된 기간. 기간을 바꾸면 지운다
  const [overlapOf, setOverlapOf] = useState<string>()

  const busy = creation.isPending || creation.isSuccess
  const period = `${startOf(form.values)}~${endOf(form.values)}`
  if (!online && failure && !failure.lost) setFailure(undefined)
  if (overlapOf !== undefined && overlapOf !== period) setOverlapOf(undefined)
  const guard = useLeaveGuard({ parent: LIST, changed: form.changed, busy })
  // 로그인이 풀리면 쓰던 값을 이 기기에 남기고, 같은 계정으로 이 주소에 돌아오면 채운다(F-02 비로그인 상태, 00-common 4.1)
  useKeepDraft('event-add', () => (form.changed ? form.values : undefined))
  useRestoredDraft('event-add', (saved) => {
    const values = eventValuesOf(saved)
    if (values) form.change(values)
  })

  function submit(from: 'save' | 'retry' = 'save') {
    if (busy || !online) return
    if (!form.checkAll()) {
      creation.reset()
      setFailure(undefined)
      return
    }
    setSender(from)
    creation.mutate(toEventRequest(form.values), { onSuccess: finish, onError: showFailure })
  }

  function finish(event: LedgerEvent) {
    showToast('이벤트를 만들었어요')
    guard.leaveAfterSave(() => navigate(`${LIST}/${event.id}`, { replace: true }))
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
      title="이벤트 만들기"
      guard={guard}
      onSubmit={submit}
      bottom={
        <>
          {overlapOf !== undefined && (
            <OverlapNotice events={overlappingEvents(events.data ?? [], form.values)} found={!events.isFetching} />
          )}
          {failure !== undefined && (
            <RetryMessage
              failures={failure.count}
              onRetry={() => submit('retry')}
              busy={busy && sender === 'retry'}
              disabled={(busy && sender === 'save') || !online}
            >
              {failure.text}
            </RetryMessage>
          )}
          {!online && failure === undefined && <DisabledReason>{offlineReasonOf(SAVE)}</DisabledReason>}
          <Button kind="primary" type="submit" busy={busy && sender === 'save'} disabled={(busy && sender === 'retry') || !online}>
            저장
          </Button>
        </>
      }
    >
      <EventFields form={form} readOnly={busy} />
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
