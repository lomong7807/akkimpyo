import { useQuery } from '@tanstack/react-query'
import { use, useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useParams } from 'react-router'
import { ApiError } from '../../api/apiError'
import { Button, ButtonLink } from '../../components/Button'
import EmptyState from '../../components/EmptyState'
import { SubScreen } from '../../components/Screen'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import { useToast } from '../../components/ToastContext'
import { now } from '../../lib/clock'
import { isUuid } from '../../lib/uuid'
import { BlockScreenContext, denialOf } from '../access/denial'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import NotFoundPage from '../not-found/NotFoundPage'
import { useMyLedgers } from '../pending/ledgerMove'
import { copyText } from './copyText'
import { expiryText, inviteLink, inviteRoleText, invitesQuery, type Invite } from './invites'
import styles from './Invites.module.css'

/** setTimeout이 받는 가장 긴 기다림(약 24.8일). 30일 초대는 한 번 더 잰다 */
const LONGEST_WAIT = 2 ** 31 - 1

/**
 * L-07 대기 중인 초대 목록(F-814, F-815). 소유자만 쓴다. 주소의 장부가 내 장부가 아니면 N-01, 소유자가 아니면 N-02다.
 * 토큰과 코드는 조회 캐시와 화면에만 있다(invites.ts). 만료 시각이 지난 줄은 연 채로도 뺀다.
 */
export default function InvitesPage() {
  const { ledgerId = '' } = useParams()
  const ledger = useMyLedgers()?.find(({ id }) => id === ledgerId)
  const owner = ledger?.role === 'OWNER'
  const block = use(BlockScreenContext)
  const { key } = useLocation()
  useEffect(() => {
    if (ledger && !owner) block({ key, always: true })
  }, [ledger, owner, block, key])
  if (!isUuid(ledgerId) || !ledger) return <NotFoundPage />
  if (!owner) return null
  return <Invites ledgerId={ledgerId} />
}

function Invites({ ledgerId }: { ledgerId: string }) {
  const query = useQuery(invitesQuery(ledgerId))
  const shown = useShown(query, invitesQuery(ledgerId).queryKey, null)
  const block = use(BlockScreenContext)
  const { key } = useLocation()
  const denied = denialOf(query.error) !== undefined
  useEffect(() => {
    if (denied) block({ key, always: true })
  }, [denied, block, key])
  const usable = useUsable(shown.state === 'ready' ? shown.data : undefined)
  const [openLink, setOpenLink] = useState<string>()
  const gone = query.error instanceof ApiError && query.error.status === 404
  if (gone && !usable) return <NotFoundPage />
  return (
    <SubScreen title="대기 중인 초대" parent={`/ledgers/${ledgerId}`}>
      {usable && usable.length > 0 ? (
        // Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다
        <ul role="list" aria-label="대기 중인 초대" className={styles.list}>
          {usable.map((invite) => (
            <InviteRow
              key={invite.id}
              invite={invite}
              linkOpen={openLink === invite.id}
              onOpenLink={() => flushSync(() => setOpenLink(invite.id))}
            />
          ))}
        </ul>
      ) : usable ? (
        <EmptyState description="대기 중인 초대가 없어요">
          <ButtonLink kind="primary" to={`/ledgers/${ledgerId}/invites/new`}>
            초대 만들기
          </ButtonLink>
        </EmptyState>
      ) : shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : (
        <InvitesSkeleton />
      )}
    </SubScreen>
  )
}

/** 만료 시각이 지나지 않은 초대. 가장 먼저 만료되는 때에 다시 잰다(F-819) */
function useUsable(invites: Invite[] | undefined): Invite[] | undefined {
  const [at, setAt] = useState(now)
  useEffect(() => {
    const next = Math.min(...(invites ?? []).map(({ expiresAt }) => Date.parse(expiresAt)).filter((time) => time > at))
    if (!Number.isFinite(next)) return
    let timer: ReturnType<typeof setTimeout>
    const wait = () => {
      const left = next - now()
      if (left <= 0) return setAt(now())
      timer = setTimeout(wait, Math.min(left, LONGEST_WAIT))
    }
    wait()
    return () => clearTimeout(timer)
  }, [invites, at])
  return invites?.filter(({ expiresAt }) => Date.parse(expiresAt) > at)
}

interface RowProps {
  invite: Invite
  /** 클립보드를 쓸 수 없어 이 줄의 링크를 펼쳤다. 다른 줄을 펼치면 접는다(designer 결정 2026-12-02, #102) */
  linkOpen: boolean
  onOpenLink: () => void
}

/** 초대 줄: (1) 권한, (2) 코드, (3) 만료, (4) 들어온 인원, (6)(7) 복사. (5) 초대 취소는 다음 PR이 더한다 */
function InviteRow({ invite, linkOpen, onOpenLink }: RowProps) {
  const showToast = useToast()
  const code = useRef<HTMLSpanElement>(null)
  const link = useRef<HTMLParagraphElement>(null)
  const codeId = useId()

  async function copyLink() {
    const opened = () => {
      onOpenLink()
      return link.current!
    }
    showToast(await copyText(inviteLink(invite.token), opened))
  }

  return (
    <li className={styles.row}>
      <div className={styles.head}>
        <span className={styles.role}>{inviteRoleText(invite.role)}</span>
      </div>
      <p id={codeId} className={styles.code}>
        코드{' '}
        <span ref={code} className={`${styles.codeText} tabular-nums`}>
          {invite.code}
        </span>
      </p>
      <p className={styles.meta}>{expiryText(invite.expiresAt)} 만료</p>
      <p className={styles.meta}>{invite.joinedCount}명 들어옴</p>
      {linkOpen && (
        <p ref={link} className={styles.link}>
          {inviteLink(invite.token)}
        </p>
      )}
      <div className={styles.copies}>
        <Button kind="secondary" aria-describedby={codeId} onClick={() => void copyLink()}>
          링크 복사
        </Button>
        <Button kind="secondary" aria-describedby={codeId} onClick={async () => showToast(await copyText(invite.code, code.current!))}>
          코드 복사
        </Button>
      </div>
    </li>
  )
}

/** 불러오는 중: 초대 줄 2개 모양 */
function InvitesSkeleton() {
  return (
    <Skeleton>
      <div className={styles.list}>
        {[0, 1].map((index) => (
          <span key={index} className={styles.row}>
            <SkeletonBar kind="name" text="body" />
            <SkeletonBar kind="amount" text="body" />
          </span>
        ))}
      </div>
    </Skeleton>
  )
}
