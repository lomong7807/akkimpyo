import { useNavigate } from 'react-router'
import { useToast } from '../../components/ToastContext'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import EventFormScreen from './EventFormScreen'
import { eventValuesOf } from './eventForm'
import type { LedgerEvent } from './events'
import { useCreateEvent } from './useCreateEvent'
import { useEventForm } from './useEventForm'

const LIST = '/events'

/** F-02 이벤트 만들기. 저장하면 새 이벤트의 상세로 가고 토스트 "이벤트를 만들었어요"다. 칸과 저장은 수정과 같다(EventFormScreen). */
export default function EventAddPage() {
  const navigate = useNavigate()
  const showToast = useToast()
  const creation = useCreateEvent()
  const form = useEventForm()
  const busy = creation.isPending || creation.isSuccess
  const guard = useLeaveGuard({ parent: LIST, changed: form.changed, busy })
  // 로그인이 풀리면 쓰던 값을 이 기기에 남기고, 같은 계정으로 이 주소에 돌아오면 채운다(F-02 비로그인 상태, 00-common 4.1)
  useKeepDraft('event-add', () => (form.changed ? form.values : undefined))
  useRestoredDraft('event-add', (saved) => {
    const values = eventValuesOf(saved)
    if (values) form.change(values)
  })

  function finish(event: LedgerEvent) {
    showToast('이벤트를 만들었어요')
    guard.leaveAfterSave(() => navigate(`${LIST}/${event.id}`, { replace: true }))
  }

  return (
    <EventFormScreen
      title="이벤트 만들기"
      form={form}
      guard={guard}
      save={{
        busy,
        reset: creation.reset,
        send: (request, onError) => creation.mutate(request, { onSuccess: finish, onError }),
      }}
    />
  )
}
