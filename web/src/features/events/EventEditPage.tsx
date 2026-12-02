import { useState } from 'react'
import { useNavigate } from 'react-router'
import RetryMessage from '../../components/RetryMessage'
import { useToast } from '../../components/ToastContext'
import { useGoBack } from '../../components/useGoBack'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import EventFormScreen from './EventFormScreen'
import type { EventValues } from './eventForm'
import type { EventRequest, LedgerEvent } from './events'
import OpenedEvent from './OpenedEvent'
import { isGone } from './useDeleteEvent'
import { useEventForm } from './useEventForm'
import { useUpdateEvent } from './useUpdateEvent'

const LIST = '/events'
const TITLE = '이벤트 수정'

/**
 * F-02 이벤트 수정(F-403). 상세(F-03)의 "수정"이 연다. 고칠 이벤트는 OpenedEvent가 찾는다.
 * 이벤트는 수정 충돌 검사가 없어 나중에 저장한 값이 남는다(F-02 버전 충돌).
 */
export default function EventEditPage() {
  return <OpenedEvent title={TITLE}>{(event) => <EditForm event={event} />}</OpenedEvent>
}

/** 저장하면 상세로 돌아가 토스트 "저장했어요"다. 바꾼 값이 없으면 보내지 않고 돌아간다. */
function EditForm({ event }: { event: LedgerEvent }) {
  const navigate = useNavigate()
  const showToast = useToast()
  const detail = `${LIST}/${event.id}`
  const goBack = useGoBack(detail)
  const updating = useUpdateEvent(event.id)
  const [original] = useState(() => valuesOf(event))
  const form = useEventForm(original)
  // 그사이 지워져 저장할 수 없다(F-02 데이터 없음)
  const [gone, setGone] = useState(false)
  const busy = updating.isPending || updating.isSuccess
  const guard = useLeaveGuard({ parent: detail, changed: form.changed, busy })

  function send(request: EventRequest, onError: (error: Error) => void) {
    // 칸의 글자는 달라도 보낼 값이 연 때와 같으면(앞뒤 공백) 바꾼 것이 없다
    if (isSame(request, original)) return guard.leave(goBack)
    setGone(false)
    updating.mutate(request, {
      onSuccess: () => {
        showToast('저장했어요')
        guard.leaveAfterSave(goBack)
      },
      onError: (error) => (isGone(error) ? setGone(true) : onError(error)),
    })
  }

  return (
    <EventFormScreen
      title={TITLE}
      form={form}
      guard={guard}
      save={{ busy, reset: updating.reset, send }}
      selfId={event.id}
      notice={
        gone ? (
          <RetryMessage autoFocus onRetry={() => guard.leave(() => navigate(LIST, { replace: true }))} actionLabel="닫기">
            이벤트가 삭제되어 저장할 수 없어요
          </RetryMessage>
        ) : undefined
      }
    />
  )
}

function valuesOf({ name, startDate, startTime, endDate, endTime, excludeRecurring }: LedgerEvent): EventValues {
  return { name, startDate, startTime, endDate, endTime, excludeRecurring }
}

function isSame(request: EventRequest, original: EventValues): boolean {
  return (Object.keys(request) as (keyof EventRequest)[]).every((field) => request[field] === original[field])
}
