import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { sessionUserId } from '../../api/session'
import { Button } from '../../components/Button'
import DialogFrame from '../../components/DialogFrame'
import ErrorMessage from '../../components/ErrorMessage'
import { useToast } from '../../components/ToastContext'
import { formatAmount } from '../../lib/amountText'
import { today as todayOfDevice } from '../../lib/calendarDate'
import { failureTextOf, type ActionWords } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { ledgerScope } from '../me/ledgerKey'
import ConflictPanel, { AgainQuestion, LatestRow, type PanelFailure } from '../transactions/ConflictPanel'
import { updatedTextOf } from '../transactions/conflictValues'
import { titleOf, type NameBook } from '../transactions/listedText'
import type { TransactionDetail } from '../transactions/transactions'
import { staleVersionOf } from '../transactions/transactionWrites'
import EventPicker from './EventPicker'
import type { LedgerEvent } from './events'
import { changeTransactionEvent, type EventTransaction } from './eventTransactions'
import styles from './EventDetail.module.css'

/** 보내는 소속. 넣기는 직접 포함, 빼기는 직접 제외, 되돌리기는 자동이다(F-408, F-409, F-410) */
type Action = 'INCLUDED' | 'EXCLUDED' | 'AUTO'

/** 넣기로 고른 이벤트 */
type Target = Pick<LedgerEvent, 'id' | 'name'>

const ACTIONS: Record<Action, { label: string; question: string; words: ActionWords }> = {
  INCLUDED: { label: '이벤트에 넣기', question: '그래도 이벤트에 넣을까요?', words: { failed: '이벤트에 넣지', able: '이벤트에 넣을' } },
  EXCLUDED: { label: '이벤트에서 빼기', question: '그래도 이벤트에서 뺄까요?', words: { failed: '이벤트에서 빼지', able: '이벤트에서 뺄' } },
  AUTO: { label: '자동으로 되돌리기', question: '그래도 자동으로 되돌릴까요?', words: { failed: '자동으로 되돌리지', able: '자동으로 되돌릴' } },
}

const CONFLICT = '다른 기기에서 먼저 고쳤어요'

/** 성공 토스트(F-03 (12)(13)). 되돌린 뒤의 이벤트 이름은 응답 거래의 것이다(designer #630) */
function toastOf(action: Action, changed: EventTransaction, target: Target | undefined): string {
  if (action === 'INCLUDED') return `${changed.event?.name ?? target?.name}에 넣었어요`
  if (action === 'EXCLUDED') return '이벤트에서 뺐어요. 이제 어떤 이벤트에도 자동으로 묶이지 않아요.'
  return changed.event ? `자동으로 되돌렸어요. 지금은 ${changed.event.name}에 속해요.` : '자동으로 되돌렸어요. 지금은 속한 이벤트가 없어요.'
}

interface Stale {
  action: Action
  target?: Target
  current: TransactionDetail
  today: string
  redraws: number
  failure?: PanelFailure
}

/**
 * 거래 줄 바로 아래의 글자 버튼(F-03 (12)(13), designer #630). 묶인 줄은 "이벤트에서 빼기", 직접 넣은 줄과 제외한 줄은
 * "자동으로 되돌리기"다. 버튼 이름이 줄마다 같으므로 화면 읽기 이름에 거래 제목과 금액을 붙인다. 확인 없이 PUT .../event를 보내고
 * 성공하면 토스트를 띄운 뒤 숫자와 두 목록을 다시 받고, 누른 버튼이 줄과 함께 옮겨 사라지므로 초점을 목록 머리로 옮긴다(onMoved). 실패하면 그 줄의 버튼 아래에 00-common 4.3 문구와 "다시 시도",
 * 다른 기기가 먼저 고쳤으면(STALE_VERSION) 동작 충돌 판(N-04)이다. 연결이 없으면 누를 수 없다(띠가 알린다).
 */
interface EventRowActionsProps {
  item: EventTransaction
  names: NameBook
  /** 이벤트 상세의 줄 아래(row)인지 거래 상세의 이벤트 아래(detail, D-06 (13))인지. 거래 상세는 버튼 이름에 거래를 붙이지 않고, 실패 문구를 버튼 바로 위에 두며, 넣기가 있다 */
  place?: 'row' | 'detail'
  /** 장부의 이벤트. 하나 이상이면 "이벤트에 넣기"가 있다(detail) */
  events?: LedgerEvent[]
  onMoved?: () => void
}

export default function EventRowActions({ item, names, place = 'row', events = [], onMoved }: EventRowActionsProps) {
  const online = useConnection() === 'online'
  const ledger = useCurrentLedger()
  const queryClient = useQueryClient()
  const showToast = useToast()
  const [user] = useState(sessionUserId)
  const [failed, setFailed] = useState<{ action: Action; target?: Target; message: string; count: number }>()
  const [picking, setPicking] = useState(false)
  // 닫히는 동안에도 판의 내용을 그대로 두도록 내용과 열림을 나눈다
  const [stale, setStale] = useState<Stale>()
  const [asking, setAsking] = useState(false)
  const change = useMutation({
    mutationFn: ({ action, version, target }: { action: Action; version: number; target?: Target }) =>
      changeTransactionEvent(ledger.id, item.id, version, action === 'INCLUDED' ? { eventMode: action, eventId: target!.id } : { eventMode: action }, user),
    // 줄이 다른 목록으로 옮겨 사라져도 토스트와 다시 받기는 한다. 다시 받은 뒤 초점을 목록 머리로 옮긴다(designer #735)
    onSuccess: async (changed, { action, target }) => {
      showToast(toastOf(action, changed, target))
      await queryClient.invalidateQueries({ queryKey: ledgerScope(ledger.id) })
      onMoved?.()
    },
  })
  const detail = place === 'detail'
  const labelOf = (label: string) => (detail ? undefined : `${titleOf(item, names)} ${formatAmount(item.amount, false)}원, ${label}`)
  // 빼기는 지금 이벤트에 속해 있을 때(이벤트 상세의 묶인 줄은 늘 속해 있다), 되돌리기는 직접 정했을 때다
  const actions: Action[] = [
    ...(detail && events.length > 0 ? (['INCLUDED'] as const) : []),
    ...(item.eventMode !== 'EXCLUDED' && (item.event || !detail) ? (['EXCLUDED'] as const) : []),
    ...(item.eventMode !== 'AUTO' ? (['AUTO'] as const) : []),
  ]

  function send(action: Action, version: number, target?: Target) {
    change.mutate(
      { action, version, target },
      {
        onSuccess: () => {
          setFailed(undefined)
          setAsking(false)
        },
        onError: (error) => showFailure(error, action, target),
      },
    )
  }

  function showFailure(error: Error, action: Action, target: Target | undefined) {
    const latest = staleVersionOf(error, item.id)
    const current = latest?.current
    if (current && current.deletedAt === null) {
      // 판 뒤의 목록은 닫을 때 다시 받는다. 판을 연 채 줄이 사라지지 않게 한다
      void queryClient.invalidateQueries({ queryKey: ledgerScope(ledger.id), refetchType: 'none' })
      setFailed(undefined)
      setStale((last) => ({ action, target, current, today: todayOfDevice(), redraws: (last?.redraws ?? 0) + 1 }))
      setAsking(true)
      return
    }
    if (latest) {
      // 최신 거래가 없거나 휴지통에 있다. 다시 받아 지금 상태로 그린다
      void queryClient.invalidateQueries({ queryKey: ledgerScope(ledger.id) })
      setAsking(false)
      setFailed({ action, target, message: CONFLICT, count: (failed?.count ?? 0) + 1 })
      return
    }
    const message = failureTextOf(error, ACTIONS[action].words)
    if (asking && stale) setStale({ ...stale, failure: { message, count: (stale.failure?.count ?? 0) + 1 } })
    else setFailed({ action, target, message, count: (failed?.count ?? 0) + 1 })
  }

  function closePanel() {
    setAsking(false)
    void queryClient.invalidateQueries({ queryKey: ledgerScope(ledger.id) })
  }

  const busy = change.isPending
  const buttons = (
    <div className={styles.rowButtons}>
      {actions.map((action) => (
        <Button
          key={action}
          kind="text"
          aria-label={labelOf(ACTIONS[action].label)}
          busy={busy && !asking && change.variables?.action === action}
          disabled={!online || busy}
          onClick={() => (action === 'INCLUDED' ? setPicking(true) : send(action, item.version))}
        >
          {ACTIONS[action].label}
        </Button>
      ))}
    </div>
  )
  const failure = failed && (
    <div key={failed.count} className={styles.rowFailure}>
      <ErrorMessage role="alert">{failed.message}</ErrorMessage>
      <div className={styles.rowButtons}>
        <Button
          kind="text"
          aria-label={labelOf('다시 시도')}
          busy={busy && !asking}
          disabled={!online || busy}
          onClick={() => send(failed.action, item.version, failed.target)}
        >
          다시 시도
        </Button>
      </div>
    </div>
  )
  return (
    <div className={detail ? styles.detailActions : styles.rowActions}>
      {/* 거래 상세는 실패 문구가 버튼 바로 위다(D-06 네트워크 오류). 이벤트 상세의 줄은 그 줄 아래다 */}
      {detail ? failure : buttons}
      {detail ? buttons : failure}
      {detail && (
        <EventPicker
          open={picking}
          item={item}
          events={events}
          onClose={() => setPicking(false)}
          onPick={(event) => {
            setPicking(false)
            send('INCLUDED', item.version, { id: event.id, name: event.name })
          }}
        />
      )}
      <DialogFrame open={asking} title={CONFLICT} busy={busy} titleFocusable onClose={closePanel}>
        {stale && (
          <ConflictPanel
            description={updatedTextOf(stale.current.updatedAt, stale.today)}
            closeLabel="닫기"
            onCloseAction={closePanel}
            action={{ label: stale.failure ? '다시 시도' : '다시 하기', kind: 'primary', onClick: () => send(stale.action, stale.current.version, stale.target), disabled: !online }}
            busy={busy}
            failure={stale.failure}
            redraws={stale.redraws}
          >
            <LatestRow transaction={stale.current} names={names} today={stale.today} />
            <AgainQuestion>{ACTIONS[stale.action].question}</AgainQuestion>
          </ConflictPanel>
        )}
      </DialogFrame>
    </div>
  )
}
