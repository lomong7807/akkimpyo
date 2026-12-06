import { useMutation, useQueryClient } from '@tanstack/react-query'
import { use, useEffect, useId, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router'
import { ApiError } from '../../api/apiError'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import ErrorMessage from '../../components/ErrorMessage'
import Field from '../../components/Field'
import FullScreenForm from '../../components/FullScreenForm'
import RetryMessage from '../../components/RetryMessage'
import SegmentedChoice from '../../components/SegmentedChoice'
import { useToast } from '../../components/ToastContext'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { BlockScreenContext, denialOf } from '../access/denial'
import { failureTextOf, isConnectionLost, offlineReasonOf, type ActionWords } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { useKeepDraft } from '../drafts/useKeepDraft'
import NotFoundPage from '../not-found/NotFoundPage'
import { useMyLedgers } from '../pending/ledgerMove'
import { copyText } from './copyText'
import {
  createInvite,
  expiryText,
  inviteLink,
  inviteRoleText,
  invitesQuery,
  type Invite,
  type InviteDays,
  type InviteRole,
} from './invites'
import styles from './InviteNewPage.module.css'

const CREATE: ActionWords = { failed: '초대를 만들지', able: '초대를 만들' }
const FULL = '구성원은 20명까지라 초대를 만들 수 없어요. 구성원이 줄면 다시 만들 수 있어요.'

const roleOptions = [
  { value: 'MEMBER', label: '편집 가능' },
  { value: 'VIEWER', label: '보기 전용' },
] as const satisfies readonly { value: InviteRole; label: string }[]
/** (2) 아래 고른 칸의 보조 글자 한 줄(designer 결정 2026-12-02, #102) */
const roleHelps: Record<InviteRole, string> = {
  MEMBER: '거래와 계좌를 만들고 고칠 수 있어요',
  VIEWER: '보고 내보내기만 할 수 있어요',
}
const dayOptions = [
  { value: '1', label: '1일' },
  { value: '7', label: '7일' },
  { value: '30', label: '30일' },
] as const
type Days = (typeof dayOptions)[number]['value']

interface Choice {
  role: InviteRole
  days: Days
}

const DEFAULT: Choice = { role: 'MEMBER', days: '7' }

/**
 * L-06 초대 만들기(F-813). 소유자만 쓴다. 주소의 장부가 내 장부가 아니면 찾을 수 없음(N-01), 소유자가 아니면 접근 권한 없음(N-02)이다.
 * 만들면 같은 화면에 링크와 코드를 보인다. 토큰과 코드는 화면 상태와 조회 캐시에만 둔다(invites.ts).
 */
export default function InviteNewPage() {
  const { ledgerId } = useParams()
  const ledger = useMyLedgers()?.find(({ id }) => id === ledgerId)
  const owner = ledger?.role === 'OWNER'
  const block = use(BlockScreenContext)
  const { key } = useLocation()
  useEffect(() => {
    if (ledger && !owner) block({ key, always: true })
  }, [ledger, owner, block, key])
  if (!ledger) return <NotFoundPage />
  if (!owner) return null
  return <InviteForm ledgerId={ledger.id} />
}

function InviteForm({ ledgerId }: { ledgerId: string }) {
  const queryClient = useQueryClient()
  const online = useConnection() === 'online'
  const [choice, setChoice] = useState(DEFAULT)
  const creation = useMutation({
    mutationFn: ({ role, days }: Choice) => createInvite(ledgerId, role, Number(days) as InviteDays),
  })
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean; retry: boolean }>()
  const [sender, setSender] = useState<'create' | 'retry'>('create')
  const invite = creation.data
  const busy = creation.isPending
  const changed = invite === undefined && (choice.role !== DEFAULT.role || choice.days !== DEFAULT.days)
  if (!online && failure && !failure.lost) setFailure(undefined)
  const guard = useLeaveGuard({ parent: `/ledgers/${ledgerId}`, changed, busy })
  // 로그인이 풀리면 고른 권한과 만료만 남긴다. 만든 초대(토큰과 코드)는 남기지 않는다
  useKeepDraft('invite-new', () => (changed ? choice : undefined))
  useRestoredDraft('invite-new', (saved) => {
    const restored = choiceOf(saved)
    if (restored) setChoice(restored)
  })

  function submit(from: 'create' | 'retry' = 'create') {
    if (busy || invite || !online) return
    setSender(from)
    creation.mutate(choice, { onSuccess: added, onError: showFailure })
  }

  /** 장부 설정의 대기 중인 초대 수(L-04 (5))와 목록(L-07)에 바로 넣고 다시 받는다 */
  function added(made: Invite) {
    const { queryKey } = invitesQuery(ledgerId)
    const byExpiry = (a: Invite, b: Invite) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt)
    queryClient.setQueryData<Invite[]>(queryKey, (invites) => invites && [...invites, made].sort(byExpiry))
    void queryClient.invalidateQueries({ queryKey })
  }

  function showFailure(error: Error) {
    // 거부(소유자가 아니게 됨, 장부를 볼 수 없음)는 공통 틀이 N-02로 보인다
    if (denialOf(error)) return setFailure(undefined)
    if (error instanceof ApiError && error.code === 'MEMBER_LIMIT_REACHED') {
      return setFailure({ count: 1, text: FULL, lost: false, retry: false })
    }
    setFailure((last) => ({
      count: (last?.count ?? 0) + 1,
      text: failureTextOf(error, CREATE),
      lost: isConnectionLost(error),
      retry: true,
    }))
  }

  return (
    <FullScreenForm
      title="초대 만들기"
      notice="이 장부의 모든 내역이 상대에게 보여요"
      guard={guard}
      onSubmit={submit}
      bottom={
        invite === undefined ? (
          <>
            {failure?.retry === true && (
              <RetryMessage
                failures={failure.count}
                onRetry={() => submit('retry')}
                busy={busy && sender === 'retry'}
                disabled={(busy && sender === 'create') || !online}
              >
                {failure.text}
              </RetryMessage>
            )}
            {failure?.retry === false && <ErrorMessage role="alert">{failure.text}</ErrorMessage>}
            {!online && failure === undefined && <DisabledReason>{offlineReasonOf(CREATE)}</DisabledReason>}
            <Button kind="primary" type="submit" busy={busy && sender === 'create'} disabled={(busy && sender === 'retry') || !online}>
              초대 만들기
            </Button>
          </>
        ) : undefined
      }
    >
      {invite === undefined ? (
        <>
          <Field group label="권한" help={roleHelps[choice.role]}>
            {(group) => (
              <SegmentedChoice
                label="권한"
                options={roleOptions}
                value={choice.role}
                onChange={(role) => setChoice((last) => ({ ...last, role }))}
                readOnly={busy}
                aria-describedby={group['aria-describedby']}
              />
            )}
          </Field>
          <Field group label="만료">
            {() => (
              <SegmentedChoice
                label="만료"
                options={dayOptions}
                value={choice.days}
                onChange={(days) => setChoice((last) => ({ ...last, days }))}
                readOnly={busy}
              />
            )}
          </Field>
        </>
      ) : (
        <MadeInvite invite={invite} />
      )}
    </FullScreenForm>
  )
}

/** 남겨 둔 값을 다시 읽는다. 모양이 다르면 버린다 */
function choiceOf(saved: unknown): Choice | undefined {
  const { role, days } = (saved ?? {}) as Partial<Record<keyof Choice, unknown>>
  const roleOk = roleOptions.some(({ value }) => value === role)
  const daysOk = dayOptions.some(({ value }) => value === days)
  return roleOk && daysOk ? { role: role as InviteRole, days: days as Days } : undefined
}

/** 그림 나. (9)(10), 그 아래 (5)~(8) */
function MadeInvite({ invite }: { invite: Invite }) {
  const showToast = useToast()
  const link = useRef<HTMLParagraphElement>(null)
  const code = useRef<HTMLParagraphElement>(null)
  const linkLabel = useId()
  const codeLabel = useId()

  async function copy(text: string, shown: HTMLElement) {
    showToast(await copyText(text, shown))
  }

  return (
    <div className={styles.made}>
      <div className={styles.summary}>
        <p>권한: {inviteRoleText(invite.role)}</p>
        <p>만료: {expiryText(invite.expiresAt)}</p>
        <p className={styles.help}>이 화면을 닫은 뒤에는 대기 중인 초대에서 다시 복사할 수 있어요</p>
      </div>
      <div className={styles.copies}>
        <section className={styles.linkItem} aria-labelledby={linkLabel}>
          <h2 id={linkLabel} className={styles.label}>
            초대 링크
          </h2>
          <p ref={link} className={styles.link}>
            {inviteLink(invite.token)}
          </p>
          <Button kind="secondary" aria-label="초대 링크 복사" onClick={() => void copy(inviteLink(invite.token), link.current!)}>
            복사
          </Button>
        </section>
        <section className={styles.codeItem} aria-labelledby={codeLabel}>
          <h2 id={codeLabel} className={styles.label}>
            초대 코드
          </h2>
          <p ref={code} className={`${styles.code} tabular-nums`}>
            {invite.code}
          </p>
          <Button kind="secondary" aria-label="초대 코드 복사" onClick={() => void copy(invite.code, code.current!)}>
            복사
          </Button>
          <p className={styles.help}>상대가 &apos;코드로 참여&apos;에 이 코드를 넣어요</p>
        </section>
      </div>
    </div>
  )
}
