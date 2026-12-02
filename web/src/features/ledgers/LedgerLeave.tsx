import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../../api/apiError'
import { request } from '../../api/request'
import { sessionUserId } from '../../api/session'
import { Button, ButtonLink } from '../../components/Button'
import ConfirmDialog, { type ConfirmFailure } from '../../components/ConfirmDialog'
import { Users } from '../../components/icons'
import { ListGroup, ListLink } from '../../components/ListRow'
import { useToast } from '../../components/ToastContext'
import { failureTextOf, LEAVE_LEDGER, offlineReasonOf } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { chosenKey, pickLedger } from '../me/chosenLedger'
import type { Me } from '../me/me'
import { LEDGERS_KEY, type LedgerSummary } from './ledgers'
import styles from './LedgerSettingsPage.module.css'
import { switchLedger } from './switchLedger'

const LAST = '마지막 장부는 나갈 수 없어요. 다른 장부를 만들거나 참여한 뒤 나갈 수 있어요.'
const membersPath = (id: string) => `/ledgers/${id}/members`

/** L-04 (3) 구성원 줄. 구성원 전체에게 보이고 누르면 그 장부의 구성원 목록(L-05)이다(F-809) */
export function MembersRow({ ledger }: { ledger: LedgerSummary }) {
  return (
    <div className={styles.rows}>
      <ListGroup>
        <ListLink icon={Users} to={membersPath(ledger.id)} value={`${ledger.memberCount}명`}>
          구성원
        </ListLink>
      </ListGroup>
    </div>
  )
}

/**
 * L-04 (7) 장부 나가기와 (8) 소유자가 나갈 수 없는 이유. 화면 맨 아래다. 마지막 장부는 나갈 수 없다(P-307).
 * 소유자는 다른 구성원이 있으면 넘긴 뒤 나가고, 혼자면 삭제를 권한다(P-306). 마지막 장부면 삭제 자리(9)가 안내하므로 앞 문장만이다.
 */
export function LeaveLedger({ ledger, last }: { ledger: LedgerSummary; last: boolean }) {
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
      {open && <LeaveDialog ledger={ledger} onClosed={() => setOpen(false)} />}
    </div>
  )
}

/** 나가기 확인 창 (11)(12)(14). 위험 버튼이라 첫 초점은 닫기다(00-common 5.6). 끝날 때까지 창이 남는다(R2) */
function LeaveDialog({ ledger, onClosed }: { ledger: LedgerSummary; onClosed: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const showToast = useToast()
  const online = useConnection() === 'online'
  const [open, setOpen] = useState(true)
  const [failure, setFailure] = useState<ConfirmFailure>()
  const [ended, setEnded] = useState(false)
  const mutation = useMutation({ mutationFn: () => request(`/ledgers/${ledger.id}/leave`, { method: 'POST' }) })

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
    />
  )
}

/** 창을 연 사이 소유권을 넘겨받았거나 이 장부가 마지막이 됐다(서버 409). 실행 버튼을 숨긴다 */
function changedMeanwhile(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined
  if (error.code === 'OWNER_MUST_TRANSFER') return '소유자는 바로 나갈 수 없어요. 소유권을 넘긴 뒤 나갈 수 있어요.'
  if (error.code === 'LAST_LEDGER') return LAST
  return undefined
}
