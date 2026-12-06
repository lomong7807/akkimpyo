import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { sessionUserId } from '../../api/session'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import FullScreenForm from '../../components/FullScreenForm'
import RetryMessage from '../../components/RetryMessage'
import { TextField } from '../../components/TextField'
import { useFormFields } from '../../components/useFormFields'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { normalizeName } from '../../lib/visibleText'
import { failureTextOf, isConnectionLost, offlineReasonOf, type ActionWords } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import type { Me } from '../me/me'
import { ledgerNameError, rejectedLedgerName } from './ledgerName'
import { createLedger, fetchLedgers, LEDGERS_KEY, type LedgerSummary } from './ledgers'
import { switchLedger } from './switchLedger'

const CREATE: ActionWords = { failed: '장부를 만들지', able: '장부를 만들' }

/**
 * L-02 장부 만들기(F-802). 만들면 그 장부로 바꾸고 첫 실행 안내(C-02)로 간다. 토스트는 없다.
 * 두 번 만들기는 화면에서만 막는다(#102): 실패한 뒤 다시 보낼 때는 먼저 장부 목록을 받아, 첫 시도 전에 없던 내 소유 장부 가운데
 * 이름이 같은 것이 있으면 앞 요청이 만든 것으로 보고 다시 만들지 않는다.
 */
export default function LedgerNewPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const online = useConnection() === 'online'
  const form = useFormFields({
    fields: ['name'],
    initialValues: { name: '' },
    validate: ({ name }) => ({ name: ledgerNameError(name) }),
  })
  // 첫 시도 전에 알던 장부. 실패한 뒤에만 있다
  const known = useRef<ReadonlySet<string>>(undefined)
  const creation = useMutation({ mutationFn: (name: string) => createOnce(queryClient, name, known.current) })
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()
  const [sender, setSender] = useState<'create' | 'retry'>('create')

  const busy = creation.isPending || creation.isSuccess
  if (!online && failure && !failure.lost) setFailure(undefined)
  const guard = useLeaveGuard({ parent: '/ledgers', changed: form.changed, busy })
  useKeepDraft('ledger-new', () => (form.changed ? form.values : undefined))
  useRestoredDraft('ledger-new', (saved) => {
    const name = (saved as { name?: unknown } | null)?.name
    if (typeof name === 'string') form.change({ name })
  })

  function submit(from: 'create' | 'retry' = 'create') {
    if (busy || !online) return
    if (!form.checkAll()) {
      creation.reset()
      setFailure(undefined)
      return
    }
    setSender(from)
    const before = known.current ?? knownLedgers(queryClient)
    creation.mutate(normalizeName(form.values.name), {
      onSuccess: finish,
      onError: (error) => {
        known.current = before
        showFailure(error)
      },
    })
  }

  function finish(ledger: LedgerSummary) {
    const user = sessionUserId()
    const { id, name, role } = ledger
    // 다시 받는 동안에도 새 장부가 현재 장부가 되게 내 정보에 넣는다. 서버는 들어온 순으로 준다
    const has = (ledgers: { id: string }[]) => ledgers.some((one) => one.id === id)
    queryClient.setQueryData<Me>(['me'], (me) => me && (has(me.ledgers) ? me : { ...me, ledgers: [...me.ledgers, { id, name, role }] }))
    queryClient.setQueryData<LedgerSummary[]>(LEDGERS_KEY, (ledgers) => ledgers && (has(ledgers) ? ledgers : [...ledgers, ledger]))
    if (user !== undefined) switchLedger(queryClient, user, id)
    void queryClient.invalidateQueries({ queryKey: ['me'] })
    void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY })
    guard.leaveAfterSave(() => navigate('/welcome', { replace: true }))
  }

  function showFailure(error: Error) {
    const rejected = rejectedLedgerName(error)
    if (rejected) form.reject({ name: rejected })
    setFailure((last) =>
      rejected ? undefined : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, CREATE), lost: isConnectionLost(error) },
    )
  }

  return (
    <FullScreenForm
      title="장부 만들기"
      guard={guard}
      onSubmit={submit}
      bottom={
        <>
          {failure !== undefined && (
            <RetryMessage
              failures={failure.count}
              onRetry={() => submit('retry')}
              busy={busy && sender === 'retry'}
              disabled={(busy && sender === 'create') || !online}
            >
              {failure.text}
            </RetryMessage>
          )}
          {!online && failure === undefined && <DisabledReason>{offlineReasonOf(CREATE)}</DisabledReason>}
          <Button kind="primary" type="submit" busy={busy && sender === 'create'} disabled={(busy && sender === 'retry') || !online}>
            만들기
          </Button>
        </>
      }
    >
      <TextField
        {...form.fieldProps('name')}
        readOnly={busy}
        label="장부 이름"
        help="1~30자"
        placeholder="예: 데이트 장부"
        autoFocus
        autoComplete="off"
        spellCheck={false}
      />
    </FullScreenForm>
  )
}

/** 이 기기가 아는 내 장부 */
function knownLedgers(queryClient: QueryClient): ReadonlySet<string> {
  const me = queryClient.getQueryData<Me>(['me'])?.ledgers ?? []
  const listed = queryClient.getQueryData<LedgerSummary[]>(LEDGERS_KEY) ?? []
  return new Set([...me, ...listed].map(({ id }) => id))
}

/** 앞서 실패했으면(`known`이 있으면) 그사이 생긴 같은 이름의 내 소유 장부를 먼저 찾고, 없으면 만든다 */
async function createOnce(queryClient: QueryClient, name: string, known: ReadonlySet<string> | undefined): Promise<LedgerSummary> {
  if (known) {
    const ledgers = await queryClient.fetchQuery({ queryKey: LEDGERS_KEY, queryFn: fetchLedgers, staleTime: 0 })
    const made = ledgers.find((ledger) => ledger.role === 'OWNER' && ledger.name === name && !known.has(ledger.id))
    if (made) return made
  }
  return createLedger(name)
}
