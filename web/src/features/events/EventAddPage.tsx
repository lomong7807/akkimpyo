import { useNavigate, useParams } from 'react-router'
import { useToast } from '../../components/ToastContext'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import EventFormScreen from './EventFormScreen'
import { copiedValues, eventValuesOf, periodMinutes } from './eventForm'
import type { LedgerEvent } from './events'
import OpenedEvent from './OpenedEvent'
import { useCreateEvent } from './useCreateEvent'
import { useEventForm } from './useEventForm'

const LIST = '/events'
const TITLE = '이벤트 만들기'

/**
 * F-02 이벤트 만들기. 저장하면 새 이벤트의 상세로 가고 토스트 "이벤트를 만들었어요"다. 칸과 저장은 수정과 같다(EventFormScreen).
 * 상세의 "복제"로 열면(`/events/:id/copy`) 원본의 이름과 반복 거래 제외를 채우고 종료가 원본 길이만큼 시작을 따라온다(F-412).
 */
export default function EventAddPage() {
  const { id } = useParams()
  if (id === undefined) return <AddForm />
  return <OpenedEvent title={TITLE}>{(event) => <AddForm copyOf={event} />}</OpenedEvent>
}

function AddForm({ copyOf }: { copyOf?: LedgerEvent }) {
  const navigate = useNavigate()
  const showToast = useToast()
  const creation = useCreateEvent()
  const form = useEventForm(copyOf && copiedValues(copyOf))
  const busy = creation.isPending || creation.isSuccess
  const guard = useLeaveGuard({ parent: copyOf ? `${LIST}/${copyOf.id}` : LIST, changed: form.changed, busy })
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
      title={TITLE}
      form={form}
      follow={copyOf && periodMinutes(copyOf)}
      guard={guard}
      save={{
        busy,
        reset: creation.reset,
        send: (request, onError) => creation.mutate(request, { onSuccess: finish, onError }),
      }}
    />
  )
}
