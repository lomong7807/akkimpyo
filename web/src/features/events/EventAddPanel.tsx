import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { sessionUserId } from '../../api/session'
import Amount from '../../components/Amount'
import { Button } from '../../components/Button'
import Checkbox from '../../components/Checkbox'
import { ConfirmQuestion } from '../../components/ConfirmDialog'
import DialogFrame from '../../components/DialogFrame'
import DisabledReason from '../../components/DisabledReason'
import EmptyState from '../../components/EmptyState'
import ErrorMessage from '../../components/ErrorMessage'
import Skeleton from '../../components/Skeleton'
import { TextField } from '../../components/TextField'
import { useToast } from '../../components/ToastContext'
import { formatDate } from '../../lib/calendarDate'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { ledgerScope } from '../me/ledgerKey'
import ListEnd from '../transactions/ListEnd'
import { detailOf, titleOf, type NameBook } from '../transactions/listedText'
import { amountKindOf } from '../transactions/refundText'
import { RowsSkeleton } from '../transactions/TransactionListSkeleton'
import { SEARCH_MAX_LENGTH } from './eventCandidates'
import { ledgerNow } from './eventPeriod'
import type { EventTransaction } from './eventTransactions'
import { includeAll, resultTextOf } from './includeInEvent'
import { useEventCandidates } from './useEventCandidates'
import list from '../transactions/TransactionList.module.css'
import styles from './EventDetail.module.css'

/** 검색어를 다 쓰기를 기다리는 시간(designer #630) */
const SEARCH_DELAY_MS = 400

interface EventAddPanelProps {
  eventId: string
  names: NameBook
  open: boolean
  onClose: () => void
}

/**
 * 거래 넣기 판(F-03 (8)(18)~(21), F-408). 검색어가 없으면 기간 앞뒤 7일의 넣을 수 있는 지출, 있으면 기간과 관계없는 지출 검색
 * 결과다. 고른 것은 검색어를 바꿔도 남는다. 다른 이벤트에 속한 거래가 있으면 같은 틀 안에서 옮기기를 묻는다.
 * 고른 거래마다 차례로 직접 포함을 보내고, 모두 들어가면(먼저 고친 거래만 빠졌어도) 판을 닫고 토스트를 띄운다. 넣지 못한 것이
 * 있으면 판을 열어 두고 넣기 버튼 바로 위 한 곳에 원인과 건수를 쓴다. 넣은 줄은 빠지고 못 넣은 줄은 고른 채로 남는다(designer #630).
 */
export default function EventAddPanel({ eventId, names, open, onClose }: EventAddPanelProps) {
  const ledger = useCurrentLedger()
  const online = useConnection() === 'online'
  const queryClient = useQueryClient()
  const showToast = useToast()
  const [user] = useState(sessionUserId)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const tooLong = text.length > SEARCH_MAX_LENGTH
  const candidates = useEventCandidates(eventId, q, open)
  // 고른 거래는 고를 때의 모습(버전, 소속)으로 둔다. 검색어를 바꿔 목록에서 사라져도 넣는다
  const [picked, setPicked] = useState<ReadonlyMap<string, EventTransaction>>(new Map())
  // 다른 기기에서 먼저 고친 거래의 최신 모습. 줄 아래 알림은 다시 고를 때까지 둔다
  const [redrawn, setRedrawn] = useState<ReadonlyMap<string, EventTransaction>>(new Map())
  const [staleIds, setStaleIds] = useState<ReadonlySet<string>>(new Set())
  // 넣은 줄과 휴지통에 간 줄. 다시 받은 목록에 아직 남아 있어도 뺀다
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const [missing, setMissing] = useState(false)
  const [result, setResult] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (tooLong) return
    const wait = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(wait)
  }, [text, tooLong])

  // 열 때와 옮기기 물음에서 돌아올 때 초점은 판 제목이다. 검색 칸에 주면 휴대폰에서 자판이 목록을 가린다
  useEffect(() => {
    if (asking) return
    const dialog = content.current?.closest('dialog')
    const title = dialog && document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')
    title?.focus()
  }, [asking])

  const items = useMemo(
    () =>
      (candidates.data?.pages ?? [])
        .flatMap((page) => page.items)
        .map((item) => {
          const newer = redrawn.get(item.id)
          return newer && newer.version >= item.version ? newer : item
        })
        .filter((item) => item.event?.id !== eventId && !gone.has(item.id)),
    [candidates.data, redrawn, gone, eventId],
  )
  const moving = [...picked.values()].filter((item) => item.event && item.event.id !== eventId)

  function toggle(item: EventTransaction) {
    setPicked((last) => {
      const next = new Map(last)
      if (!next.delete(item.id)) next.set(item.id, item)
      return next
    })
    setStaleIds((last) => (last.has(item.id) ? new Set([...last].filter((id) => id !== item.id)) : last))
    setMissing(false)
  }

  function submit() {
    if (picked.size === 0) setMissing(true)
    else if (moving.length > 0) setAsking(true)
    else void send()
  }

  async function send() {
    setAsking(false)
    setBusy(true)
    const outcome = await includeAll(ledger.id, eventId, [...picked.values()], user)
    await queryClient.invalidateQueries({ queryKey: ledgerScope(ledger.id) })
    setBusy(false)
    const words = resultTextOf(outcome)
    if ('toast' in words) {
      showToast(words.toast)
      onClose()
      return
    }
    const staleNow = outcome.stale.filter((stale) => stale.current)
    const settled = new Set([...outcome.done, ...outcome.stale.map((stale) => stale.id)])
    setPicked((last) => new Map([...last].filter(([id]) => !settled.has(id))))
    setGone((last) => new Set([...last, ...outcome.done, ...outcome.stale.filter((stale) => !stale.current).map((stale) => stale.id)]))
    setRedrawn((last) => new Map([...last, ...staleNow.map((stale) => [stale.id, stale.current!] as const)]))
    setStaleIds(new Set(staleNow.map((stale) => stale.id)))
    setResult(words.message)
  }

  const count = picked.size > 0 ? ` (${picked.size}건)` : ''
  return (
    <DialogFrame
      open={open}
      title={asking ? '이 이벤트로 옮길까요?' : '거래 넣기'}
      busy={busy}
      titleFocusable={!asking}
      closeButton={!asking}
      onClose={asking ? () => setAsking(false) : onClose}
    >
      {asking ? (
        <ConfirmQuestion
          description={`${moving.length}건은 다른 이벤트에 속해 있어요.`}
          closeLabel="닫기"
          actionLabel="옮기고 넣기"
          actionKind="primary"
          busy={busy}
          actionDisabled={!online}
          reason={online ? undefined : '연결되면 넣을 수 있어요'}
          onClose={() => setAsking(false)}
          onAction={() => void send()}
        >
          <ul className={styles.movingFrom}>
            {[...new Set(moving.map((item) => item.event!.name))].map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </ConfirmQuestion>
      ) : (
        <div ref={content} className={styles.addPanel}>
          <TextField
            label="검색"
            placeholder="가맹점, 메모, 금액"
            enterKeyHint="search"
            value={text}
            readOnly={busy}
            error={tooLong ? `${SEARCH_MAX_LENGTH}자까지 쓸 수 있어요` : undefined}
            onChange={(event) => setText(event.target.value)}
          />
          <div ref={rows}>
            {candidates.data === undefined ? (
              candidates.isError || !online ? (
                <LoadFailureHere size="card" onRetry={() => void candidates.refetch()} busy={candidates.isFetching} />
              ) : (
                <Skeleton>
                  <RowsSkeleton count={4} />
                </Skeleton>
              )
            ) : items.length === 0 ? (
              <EmptyState
                description={q === '' ? '기간 앞뒤 7일 안에 넣을 지출이 없어요. 검색으로 찾아보세요.' : '조건에 맞는 거래가 없어요'}
              />
            ) : (
              <ul className={styles.candidates}>
                {items.map((item) => (
                  <CandidateRow
                    key={item.id}
                    item={item}
                    names={names}
                    checked={picked.has(item.id)}
                    stale={staleIds.has(item.id)}
                    disabled={busy}
                    onToggle={() => toggle(item)}
                  />
                ))}
              </ul>
            )}
            {candidates.data !== undefined && <ListEnd list={candidates} rows={rows} />}
          </div>
          <div className={styles.addFooter}>
            {result ? (
              <ErrorMessage role="alert">{result}</ErrorMessage>
            ) : (
              missing && <ErrorMessage role="alert">넣을 거래를 골라 주세요</ErrorMessage>
            )}
            {!online && <DisabledReason>연결되면 넣을 수 있어요</DisabledReason>}
            <Button kind="primary" busy={busy} disabled={!online} onClick={submit}>
              {(result ? '다시 시도' : '넣기') + count}
            </Button>
          </div>
        </div>
      )}
    </DialogFrame>
  )
}

interface CandidateRowProps {
  item: EventTransaction
  names: NameBook
  checked: boolean
  /** 다른 기기에서 먼저 고쳐 넣지 못했다. 다시 고르면 알림이 사라진다 */
  stale: boolean
  disabled: boolean
  onToggle: () => void
}

/**
 * 판의 거래 줄(designer #630). 확인란이 카테고리 아이콘 자리이고 줄 전체가 확인란을 바꾼다. 첫 줄은 제목과 금액(0.4),
 * 둘째 줄은 날짜(0.3)·카테고리·계좌, 셋째 줄은 지금 속한 이벤트다. 고른 줄을 따로 칠하지 않는다.
 */
function CandidateRow({ item, names, checked, stale, disabled, onToggle }: CandidateRowProps) {
  const noteId = useId()
  const detail = detailOf(item, names)
  return (
    <li>
      <Checkbox
        checked={checked}
        disabled={disabled}
        aria-describedby={stale ? noteId : undefined}
        onChange={onToggle}
        label={
          <span className={`${list.body} ${styles.candidate}`}>
            <span className={list.first}>
              <span className={list.title}>{titleOf(item, names)}</span>
              <span className={list.amount}>
                <Amount kind={amountKindOf(item)} value={item.amount} />
              </span>
            </span>
            <span className={list.detail}>{[formatDate(item.occurredOn, ledgerNow().date), detail].filter(Boolean).join(' · ')}</span>
            <span className={list.detail}>{belongingOf(item)}</span>
          </span>
        }
      />
      {stale && (
        <p id={noteId} className={`${styles.note} ${styles.staleNote}`}>
          다른 기기에서 먼저 고쳤어요
        </p>
      )}
    </li>
  )
}

/** 지금 속한 이벤트. 직접 뺀 거래는 어느 이벤트에도 속하지 않는다 */
function belongingOf(item: EventTransaction): string {
  if (item.event) return item.event.name
  return item.eventMode === 'EXCLUDED' ? '직접 뺀 거래' : '이벤트 없음'
}
