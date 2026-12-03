import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AmountRowSkeleton } from '../../components/AmountRow'
import { Button } from '../../components/Button'
import Card from '../../components/Card'
import Icon from '../../components/Icon'
import { Plus } from '../../components/icons'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import { useAccounts } from '../accounts/useAccounts'
import { useCategories } from '../categories/useCategories'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { canEdit } from '../me/me'
import { nameBookOf } from '../transactions/listedText'
import { DayHeadSkeleton, RowsSkeleton } from '../transactions/TransactionListSkeleton'
import EventAddPanel from './EventAddPanel'
import EventFigures from './EventFigures'
import EventTransactionList from './EventTransactionList'
import { useEventDetail, useEventTransactions } from './useEventDetail'
import list from '../transactions/TransactionList.module.css'
import styles from './EventDetail.module.css'

/**
 * 이벤트 상세(F-03)의 숫자(3)~(6), 묶인 거래(7)(9)~(11), 제외한 거래(14). 넷(숫자, 두 목록, 계좌·카테고리 이름)이 모두 오면 그린다.
 * 이벤트 상세는 기기에 남기지 않는다. 연결이 끊기면 받아 둔 것을 그대로 두고(기준 시각은 (2) 아래), 받은 것이 없으면
 * 이 자리에 "불러오지 못했어요."다(F-03 네트워크 오류, deviceFirst의 규칙).
 */
export default function EventDetailBody({ eventId }: { eventId: string }) {
  const online = useConnection() === 'online'
  const editable = canEdit(useCurrentLedger())
  const detail = useEventDetail(eventId)
  const bound = useEventTransactions(eventId, 'BOUND')
  const excluded = useEventTransactions(eventId, 'EXCLUDED')
  const accounts = useAccounts()
  const categories = useCategories()
  const names = useMemo(() => accounts.data && categories.data && nameBookOf(accounts.data, categories.data), [accounts.data, categories.data])
  // 빼기·되돌리기로 줄이 옮겨 가면 그 줄이 있던 목록의 머리로 초점을 옮긴다. 제외한 거래가 없어져 그 묶음이 사라졌으면
  // 묶인 거래 머리다(designer #735, WCAG 2.4.3). 다시 받은 목록을 그린 뒤 옮기도록 상태로 넘긴다
  const boundHeading = useRef<HTMLHeadingElement>(null)
  const excludedHeading = useRef<HTMLHeadingElement>(null)
  const [moved, setMoved] = useState<{ from: 'BOUND' | 'EXCLUDED' }>()
  const movedFromBound = useCallback(() => setMoved({ from: 'BOUND' }), [])
  const movedFromExcluded = useCallback(() => setMoved({ from: 'EXCLUDED' }), [])
  // 판은 묶인 거래 목록 밖에 둔다. 넣어서 빈 안내가 머리 줄로 바뀌어도 판이 남는다. 열 때마다 새로 그린다(key)
  const [adding, setAdding] = useState({ open: false, openings: 0 })
  useEffect(() => {
    if (!moved) return
    ;((moved.from === 'EXCLUDED' && excludedHeading.current) || boundHeading.current)?.focus()
  }, [moved])

  if (detail.data && bound.data && excluded.data && names) {
    return (
      <div className={styles.body}>
        <EventFigures detail={detail.data} names={names} />
        <EventTransactionList
          title="묶인 거래"
          items={bound.data}
          names={names}
          empty="아직 묶인 거래가 없어요. 기간 안에 쓴 지출은 자동으로 묶여요."
          editable={editable}
          headingRef={boundHeading}
          onMoved={movedFromBound}
          action={
            editable && (
              <Button kind="text" onClick={() => setAdding((last) => ({ open: true, openings: last.openings + 1 }))}>
                <span className={styles.withIcon}>
                  <Icon icon={Plus} size={16} />
                  거래 넣기
                </span>
              </Button>
            )
          }
        />
        <EventTransactionList
          title="제외한 거래"
          items={excluded.data}
          names={names}
          editable={editable}
          headingRef={excludedHeading}
          onMoved={movedFromExcluded}
        />
        {adding.openings > 0 && (
          <EventAddPanel
            key={adding.openings}
            eventId={eventId}
            names={names}
            open={adding.open}
            onClose={() => setAdding((last) => ({ ...last, open: false }))}
          />
        )}
      </div>
    )
  }
  // 다시 받는 동안에는 isError가 풀리므로 이 화면에서 받아 본 적이 있는지로 본다(deviceFirst)
  const queries = [detail, bound, excluded, accounts, categories]
  if (queries.some((query) => query.data === undefined && (query.isFetchedAfterMount || !online))) {
    return (
      <div className={styles.body}>
        <LoadFailureHere
          headingLevel={2}
          onRetry={() => queries.forEach((query) => query.data === undefined && void query.refetch())}
          busy={queries.some((query) => query.isFetching)}
        />
      </div>
    )
  }
  return <EventDetailSkeleton />
}

/** 불러오는 중(F-03 상태): 숫자 카드와 거래 줄 3개 모양. 이름과 기간(2)은 이벤트 목록의 값으로 먼저 보인다 */
function EventDetailSkeleton() {
  return (
    <Skeleton>
      <div className={styles.body}>
        <Card>
          <SkeletonBar kind="name" text="hero" />
          <div className={styles.average}>
            <AmountRowSkeleton nameTone="secondary" />
          </div>
        </Card>
        <Card>
          <div className={list.cardGroup}>
            <DayHeadSkeleton />
            <RowsSkeleton count={3} />
          </div>
        </Card>
      </div>
    </Skeleton>
  )
}
