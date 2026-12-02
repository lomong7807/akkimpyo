import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { request } from '../../api/request'
import { Button } from '../../components/Button'
import FieldsSkeleton, { FieldSkeleton } from '../../components/FieldsSkeleton'
import { EnvelopeSimple, UserPlus } from '../../components/icons'
import { ListLink } from '../../components/ListRow'
import RetryMessage from '../../components/RetryMessage'
import { SubScreen } from '../../components/Screen'
import ScreenMessage from '../../components/ScreenMessage'
import { TextField } from '../../components/TextField'
import { useToast } from '../../components/ToastContext'
import { useFormFields } from '../../components/useFormFields'
import { isUuid } from '../../lib/uuid'
import { normalizeName } from '../../lib/visibleText'
import { denialOf, type Denial } from '../access/denial'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { failureTextOf, SAVE } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import { invitesQuery } from '../invites/invites'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import type { Me } from '../me/me'
import NotFoundPage from '../not-found/NotFoundPage'
import { ledgerNameError, rejectedLedgerName } from './ledgerName'
import { LeaveLedger, MembersRow } from './LedgerLeave'
import { fetchLedgers, LEDGERS_KEY, type LedgerSummary } from './ledgers'
import styles from './LedgerSettingsPage.module.css'

/**
 * L-04 장부 설정(F-804). L-01에서 고른 장부의 설정이며 현재 장부와 다를 수 있다. 장부 목록에서 그 장부를 찾고 기기에 남기지 않는다.
 * 이름 바꾸기, 구성원 줄(3), 소유자의 초대 만들기(4)와 대기 중인 초대(5) 줄, 나가기(7)(8)가 있다. 삭제(9)는 W6 #614가 더한다.
 * 목록에 없거나 주소가 UUID 모양이 아니면 찾을 수 없음(N-01)이다(designer 결정 2026-12-02, #102).
 */
export default function LedgerSettingsPage() {
  const { ledgerId } = useParams()
  const valid = isUuid(ledgerId)
  const query = useQuery({ queryKey: LEDGERS_KEY, queryFn: fetchLedgers, enabled: valid })
  const shown = useShown(query, LEDGERS_KEY, null)
  // 지금 장부가 아닌 이 장부를 저장하다 볼 수 없게 됐다. 목록을 다시 받아 빠져도 찾을 수 없음이 아니라 이 안내다
  const [gone, setGone] = useState(false)
  const ledger = shown.state === 'ready' ? shown.data.find(({ id }) => id === ledgerId) : undefined
  if (!valid || (shown.state === 'ready' && !ledger && !gone)) return <NotFoundPage />
  return (
    <SubScreen title="장부 설정" parent="/ledgers">
      {gone ? (
        <Gone />
      ) : shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : !ledger ? (
        <div className={styles.skeleton}>
          <FieldsSkeleton>
            <FieldSkeleton />
          </FieldsSkeleton>
        </div>
      ) : (
        <>
          {ledger.role === 'OWNER' ? (
            <Rename ledger={ledger} onGone={() => setGone(true)} />
          ) : (
            // (10) 소유자가 아니면 이름 글자만
            <dl className={styles.name}>
              <dt className={styles.label}>장부 이름</dt>
              <dd>{ledger.name}</dd>
            </dl>
          )}
          <MembersRow ledger={ledger}>
            {ledger.role === 'OWNER' && (
              <>
                <ListLink icon={UserPlus} to={`/ledgers/${ledger.id}/invites/new`}>
                  초대 만들기
                </ListLink>
                <InvitesRow ledgerId={ledger.id} />
              </>
            )}
          </MembersRow>
          <LeaveLedger ledger={ledger} last={shown.state === 'ready' && shown.data.length === 1} />
        </>
      )}
    </SubScreen>
  )
}

/** (5) 대기 중인 초대 줄. 오른쪽은 받은 뒤의 개수 "2개" 또는 "없음"이고 누르면 L-07이다(F-814) */
function InvitesRow({ ledgerId }: { ledgerId: string }) {
  const count = useQuery(invitesQuery(ledgerId)).data?.length
  return (
    <ListLink icon={EnvelopeSimple} to={`/ledgers/${ledgerId}/invites`} value={count === undefined ? undefined : count > 0 ? `${count}개` : '없음'}>
      대기 중인 초대
    </ListLink>
  )
}

/** 화면이 다루는 거부. 앱 전체 N-02로 넘기지 않으려고 ApiError가 아닌 오류로 바꾼다(queryClient의 동작 거부 알림) */
class Denied extends Error {
  constructor(readonly denial: Denial) {
    super(denial)
  }
}

/**
 * 이름을 바꾼다. 소유권을 그사이 넘겼으면(FORBIDDEN) 화면이 다시 불러와 이름 글자로 보이고, 지금 장부가 아닌 장부를 볼 수 없게
 * 됐으면(NO_LONGER_MEMBER) 화면이 그 자리에 알린다. 지금 장부를 볼 수 없게 된 것은 다른 화면처럼 앱 전체 N-02다(designer #102).
 */
async function rename(id: string, name: string, current: boolean): Promise<void> {
  try {
    await request(`/ledgers/${id}`, { method: 'PUT', body: { name } })
  } catch (error) {
    const denial = denialOf(error)
    if (denial === 'action' || (denial === 'ledger' && !current)) throw new Denied(denial)
    throw error
  }
}

/** (1), (2). 저장은 이름 칸 오른쪽이고, 실패 문구는 도움말 아래다(designer #102) */
function Rename({ ledger, onGone }: { ledger: LedgerSummary; onGone: () => void }) {
  const queryClient = useQueryClient()
  const showToast = useToast()
  const current = useCurrentLedger().id === ledger.id
  const online = useConnection() === 'online'
  const form = useFormFields({
    fields: ['name'],
    initialValues: { name: ledger.name },
    validate: ({ name }) => ({ name: ledgerNameError(name) }),
  })
  const saving = useMutation({ mutationFn: (name: string) => rename(ledger.id, name, current) })
  const [failure, setFailure] = useState<{ count: number; text: string }>()
  const [sender, setSender] = useState<'save' | 'retry'>('save')
  const busy = (from: typeof sender) => saving.isPending && sender === from
  useKeepDraft('ledger-settings', () => (form.changed ? form.values : undefined))
  useRestoredDraft('ledger-settings', (saved) => {
    const name = (saved as { name?: unknown } | null)?.name
    if (typeof name === 'string') form.change({ name })
  })

  function submit(from: 'save' | 'retry', event?: FormEvent) {
    event?.preventDefault()
    if (saving.isPending || !online) return
    if (!form.checkAll()) return setFailure(undefined)
    const name = normalizeName(form.values.name)
    if (name === ledger.name) return setFailure(undefined)
    setSender(from)
    saving.mutate(name, { onSuccess: () => renamed(name), onError: showFailure })
  }

  function renamed(name: string) {
    // 줄 수는 그대로라 내 정보의 비지 않은 장부 목록 모양도 그대로다
    const withName = <T extends { id: string; name: string }[]>(ledgers: T) =>
      ledgers.map((one) => (one.id === ledger.id ? { ...one, name } : one)) as T
    queryClient.setQueryData<LedgerSummary[]>(LEDGERS_KEY, (ledgers) => ledgers && withName(ledgers))
    queryClient.setQueryData<Me>(['me'], (me) => me && { ...me, ledgers: withName(me.ledgers) })
    refetch()
    form.reset({ name })
    setFailure(undefined)
    showToast('장부 이름을 바꿨어요')
  }

  function refetch() {
    void queryClient.invalidateQueries({ queryKey: ['me'] })
    void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY })
  }

  function showFailure(error: Error) {
    if (error instanceof Denied) {
      refetch()
      if (error.denial === 'ledger') onGone()
      return setFailure(undefined)
    }
    const rejected = rejectedLedgerName(error)
    if (rejected) form.reject({ name: rejected })
    setFailure((last) => (rejected ? undefined : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, SAVE) }))
  }

  return (
    <form className={styles.rename} onSubmit={(event) => submit('save', event)} noValidate>
      <TextField
        {...form.fieldProps('name')}
        readOnly={saving.isPending}
        label="장부 이름"
        help="1~30자"
        autoComplete="off"
        spellCheck={false}
      />
      <div className={styles.save}>
        <Button kind="secondary" type="submit" busy={busy('save')} disabled={busy('retry') || !online}>
          저장
        </Button>
      </div>
      {failure !== undefined && (
        <div className={styles.failure}>
          <RetryMessage failures={failure.count} onRetry={() => submit('retry')} busy={busy('retry')} disabled={busy('save') || !online}>
            {failure.text}
          </RetryMessage>
        </div>
      )}
    </form>
  )
}

/** 지금 장부가 아닌 이 장부를 볼 수 없게 됐다. N-02 (1)(2)와 같은 문구이고 버튼만 장부 목록으로 간다(designer #102) */
function Gone() {
  const navigate = useNavigate()
  return (
    <ScreenMessage headingLevel={2} title="이 장부를 볼 수 없어요." description="장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.">
      <Button kind="primary" onClick={() => void navigate('/ledgers', { replace: true })}>
        장부 목록으로
      </Button>
    </ScreenMessage>
  )
}
