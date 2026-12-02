import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import FieldsSkeleton, { FieldSkeleton } from '../../components/FieldsSkeleton'
import FullScreenFormShell from '../../components/FullScreenFormShell'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import NotFoundPage from '../not-found/NotFoundPage'
import type { LedgerEvent } from './events'
import { eventsKey, useEvents } from './useEvents'

/**
 * 수정과 복제가 여는 원본 이벤트(F-02). 상세와 같이 이벤트 목록에서 찾고(연결이 없으면 기기에 남긴 목록), 목록에 없으면 찾을 수 없음(N-01)이다.
 * 받는 동안은 입력칸 모양의 뼈대다(F-02 불러오는 중). 한 번 찾은 뒤에는 목록이 다시 와도 칸을 바꾸지 않는다.
 */
export default function OpenedEvent({ title, children }: { title: string; children: (event: LedgerEvent) => ReactNode }) {
  const { id = '' } = useParams()
  const ledger = useCurrentLedger()
  const query = useEvents()
  const shown = useShown(query, eventsKey(ledger.id), null)
  const [opened, setOpened] = useState<LedgerEvent>()
  const found = shown.state === 'ready' ? shown.data.find((event) => event.id === id) : undefined
  if (!opened && found) setOpened(found)

  if (opened) return children(opened)
  if (shown.state === 'ready') return <NotFoundPage />
  return (
    <FullScreenFormShell title={title} parent={`/events/${id}`}>
      {shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : (
        // 이름, 시작 일시, 종료 일시, 반복 거래 제외
        <FieldsSkeleton>
          <FieldSkeleton />
          <FieldSkeleton />
          <FieldSkeleton />
          <FieldSkeleton />
        </FieldsSkeleton>
      )}
    </FullScreenFormShell>
  )
}
