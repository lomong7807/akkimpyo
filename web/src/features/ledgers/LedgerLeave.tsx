import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { sessionUserId } from '../../api/session'
import { Button, ButtonLink } from '../../components/Button'
import ConfirmDialog, { type ConfirmFailure } from '../../components/ConfirmDialog'
import DisabledReason from '../../components/DisabledReason'
import { Users } from '../../components/icons'
import { ListGroup, ListLink } from '../../components/ListRow'
import RetryMessage from '../../components/RetryMessage'
import { useToast } from '../../components/ToastContext'
import { DeniedHere, denialOf, goneHere } from '../access/denial'
import { DOWNLOAD, failureTextOf, LEAVE_LEDGER, offlineReasonOf } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { exportLedger } from '../export/exportFile'
import { chosenKey, pickLedger } from '../me/chosenLedger'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import type { Me } from '../me/me'
import { useAllPending } from '../transactions/pendingTransactions'
import { LEDGERS_KEY, type LedgerSummary } from './ledgers'
import styles from './LedgerSettingsPage.module.css'
import { switchLedger } from './switchLedger'

const LAST = '마지막 장부는 나갈 수 없어요. 다른 장부를 만들거나 참여한 뒤 나갈 수 있어요.'
const membersPath = (id: string) => `/ledgers/${id}/members`

/**
 * L-04 (3) 구성원 줄. 구성원 전체에게 보이고 누르면 그 장부의 구성원 목록(L-05)이다(F-809).
 * 소유자의 (4)(5) 줄(`children`)은 같은 묶음의 이 줄 아래다(와이어프레임 L-04, designer 결정 2026-12-02)
 */
export function MembersRow({ ledger, children }: { ledger: LedgerSummary; children?: ReactNode }) {
  return (
    <div className={styles.rows}>
      <ListGroup>
        <ListLink icon={Users} to={membersPath(ledger.id)} value={`${ledger.memberCount}명`}>
          구성원
        </ListLink>
        {children}
      </ListGroup>
    </div>
  )
}

/**
 * L-04 (7) 장부 나가기와 (8) 소유자가 나갈 수 없는 이유. 화면 맨 아래다. 마지막 장부는 나갈 수 없다(P-307).
 * 소유자는 다른 구성원이 있으면 넘긴 뒤 나가고, 혼자면 삭제를 권한다(P-306). 마지막 장부면 삭제 자리(9)가 안내하므로 앞 문장만이다.
 * 지금 장부가 아닌 이 장부에서 그사이 빠졌으면 `onGone`으로 화면이 그 자리에 알린다(#711).
 */
export function LeaveLedger({ ledger, last, onGone }: { ledger: LedgerSummary; last: boolean; onGone: () => void }) {
  const online = useConnection() === 'online'
  const [open, setOpen] = useState(false)
  if (ledger.role === 'OWNER') {
    if (ledger.memberCount > 1) {
      return (
        <div className={styles.leave}>
          <p className={styles.reason}>소유권을 넘긴 뒤 나갈 수 있어요</p>
          <ButtonLink kind="text" to={membersPath(ledger.id)}>
            구성원 목록
          </ButtonLink>
        </div>
      )
    }
    return (
      <div className={styles.leave}>
        <p className={styles.reason}>
          {last ? '혼자 쓰는 장부는 나갈 수 없어요' : '혼자 쓰는 장부는 나갈 수 없어요. 그만 쓰려면 장부를 삭제해 주세요.'}
        </p>
      </div>
    )
  }
  return (
    <div className={styles.leave}>
      {last ? (
        <p className={styles.reason}>{LAST}</p>
      ) : (
        <Button kind="text-danger" disabled={!online} onClick={() => setOpen(true)}>
          장부 나가기
        </Button>
      )}
      {open && <LeaveDialog ledger={ledger} onClosed={() => setOpen(false)} onGone={onGone} />}
    </div>
  )
}

/**
 * 나가기 확인 창 (11)(12)(14). 위험 버튼이라 첫 초점은 닫기다(00-common 5.6). 끝날 때까지 창이 남는다(R2).
 * 그사이 이 장부에서 빠졌으면(403 NO_LONGER_MEMBER) 다시 해 볼 것이 없으므로 창을 닫는다. 지금 장부가 아니면 화면이 그 자리에,
 * 지금 장부면 앱 전체 N-02가 알린다(#711)
 */
function LeaveDialog({ ledger, onClosed, onGone }: { ledger: LedgerSummary; onClosed: () => void; onGone: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const showToast = useToast()
  const online = useConnection() === 'online'
  const [open, setOpen] = useState(true)
  const [failure, setFailure] = useState<ConfirmFailure>()
  const [ended, setEnded] = useState(false)
  const current = useCurrentLedger().id === ledger.id
  const mutation = useMutation({ mutationFn: () => leave(ledger.id, current) })

  function close() {
    setOpen(false)
    onClosed()
    // 그사이 바뀐 것을 다시 불러와 (7)(8) 자리에 맞는 안내를 보인다
    if (ended) {
      void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY })
      void queryClient.invalidateQueries({ queryKey: ['me'] })
    }
  }

  /** 이 기기에서 마지막으로 고른 다른 장부(없으면 가장 먼저 들어간 장부)로 바꾸고 그 장부의 홈으로 간다 */
  function left() {
    const user = sessionUserId()
    const others = queryClient.getQueryData<Me>(['me'])?.ledgers.filter(({ id }) => id !== ledger.id) ?? []
    const next = pickLedger(others, user === undefined ? [] : (queryClient.getQueryData<string[]>(chosenKey(user)) ?? []))
    queryClient.setQueryData<LedgerSummary[]>(LEDGERS_KEY, (list) => list?.filter(({ id }) => id !== ledger.id))
    if (next && user !== undefined) switchLedger(queryClient, user, next.id)
    void queryClient.invalidateQueries({ queryKey: ['me'] })
    void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY })
    showToast(`'${ledger.name}'에서 나왔어요`)
    void navigate('/home', { replace: true })
  }

  function act() {
    mutation.mutate(undefined, {
      onSuccess: left,
      onError(error) {
        if (error instanceof DeniedHere) {
          onClosed()
          onGone()
          void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY })
          void queryClient.invalidateQueries({ queryKey: ['me'] })
          return
        }
        // 지금 장부를 볼 수 없게 됐다. 앱 전체 N-02가 알리므로 창에 다시 시도를 남기지 않는다
        if (denialOf(error)) return onClosed()
        const changed = changedMeanwhile(error)
        setEnded(changed !== undefined)
        setFailure({ message: changed ?? failureTextOf(error, LEAVE_LEDGER), focus: changed ? 'close' : 'action' })
      },
    })
  }

  return (
    <ConfirmDialog
      open={open}
      title={`'${ledger.name}'에서 나갈까요?`}
      description="내가 적은 거래는 장부에 남아요. 나가면 이 장부를 볼 수 없어요."
      closeLabel="닫기"
      actionLabel={failure ? '다시 시도' : '나가기'}
      actionHidden={ended}
      busy={mutation.isPending || mutation.isSuccess}
      failure={failure}
      actionDisabled={!online}
      reason={!online ? offlineReasonOf(LEAVE_LEDGER) : undefined}
      onClose={close}
      onAction={act}
    >
      <UnsentLine ledgerId={ledger.id} />
      <ExportBeforeLeaving ledger={ledger} leaving={mutation.isPending || mutation.isSuccess} />
    </ConfirmDialog>
  )
}

/** 장부에서 나간다. 지금 장부가 아닌 이 장부를 그사이 볼 수 없게 됐으면 화면이 그 자리에 알리도록 바꿔 던진다 */
async function leave(id: string, current: boolean): Promise<void> {
  try {
    await request(`/ledgers/${id}/leave`, { method: 'POST' })
  } catch (error) {
    throw goneHere(error, current)
  }
}

/** (12) 이 기기에 쌓인 이 장부의 보내지 않은 입력(대기와 보낼 수 없음, B-05의 목록)은 나가면 보낼 수 없다(F-808) */
function UnsentLine({ ledgerId }: { ledgerId: string }) {
  const count = useAllPending().filter((item) => item.ledgerId === ledgerId).length
  if (count === 0) return null
  return <p className={styles.unsent}>이 기기에서 보내지 않은 입력 {count}건은 보낼 수 없게 돼요.</p>
}

type Exported = { kind: 'saved' | 'empty' } | { kind: 'failed'; text: string; count: number }

/**
 * (13) K-01을 열지 않고 이 장부의 전체 기간 엑셀을 바로 내려받는다(F-701, 파일 이름은 K-01 (5)). 창은 남고 결과는 버튼 아래,
 * 연결이 없다는 것과 실패는 버튼 바로 위다(R1, 00-common 4.3). 나가는 동안은 누를 수 없다.
 */
function ExportBeforeLeaving({ ledger, leaving }: { ledger: LedgerSummary; leaving: boolean }) {
  const online = useConnection() === 'online'
  const [outcome, setOutcome] = useState<Exported>()
  const [sender, setSender] = useState<'export' | 'retry'>('export')
  const mutation = useMutation({ mutationFn: () => exportLedger(ledger, { format: 'xlsx' }, sessionUserId()) })
  const busy = mutation.isPending

  function start(by: 'export' | 'retry') {
    setSender(by)
    // 앞 결과의 안내는 지우고 실패 문구는 다시 보내는 동안에도 남긴다(K-01과 같다)
    setOutcome((last) => (last?.kind === 'failed' ? last : undefined))
    mutation.mutate(undefined, {
      onSuccess: ({ kind }) => setOutcome({ kind }),
      onError: (error) =>
        setOutcome((last) => ({ kind: 'failed', text: failureTextOf(error, DOWNLOAD), count: (last?.kind === 'failed' ? last.count : 0) + 1 })),
    })
  }

  return (
    <div className={styles.exportBefore}>
      {!online ? (
        <DisabledReason>{offlineReasonOf(DOWNLOAD)}</DisabledReason>
      ) : (
        outcome?.kind === 'failed' && (
          <RetryMessage
            failures={outcome.count}
            onRetry={() => start('retry')}
            busy={busy && sender === 'retry'}
            disabled={(busy && sender === 'export') || leaving}
          >
            {outcome.text}
          </RetryMessage>
        )
      )}
      <Button kind="secondary" busy={busy && sender === 'export'} disabled={!online || leaving || (busy && sender === 'retry')} onClick={() => start('export')}>
        나가기 전에 엑셀로 내보내기
      </Button>
      {(outcome?.kind === 'saved' || outcome?.kind === 'empty') && (
        <p role="status" className={styles.exported}>
          {outcome.kind === 'saved' ? '파일을 내려받았어요' : '내보낼 거래가 없어요'}
        </p>
      )}
    </div>
  )
}

/** 창을 연 사이 소유권을 넘겨받았거나 이 장부가 마지막이 됐다(서버 409). 실행 버튼을 숨긴다 */
function changedMeanwhile(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined
  if (error.code === 'OWNER_MUST_TRANSFER') return '소유자는 바로 나갈 수 없어요. 소유권을 넘긴 뒤 나갈 수 있어요.'
  if (error.code === 'LAST_LEDGER') return LAST
  return undefined
}
