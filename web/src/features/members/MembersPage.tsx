import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { ApiError } from '../../api/apiError'
import { sessionUserId } from '../../api/session'
import { Button, ButtonLink } from '../../components/Button'
import EmptyState from '../../components/EmptyState'
import { SubScreen } from '../../components/Screen'
import { SidePaneContext } from '../../components/sidePane'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import StatusChip from '../../components/StatusChip'
import { useWideScreen } from '../../components/wideScreen'
import { isUuid } from '../../lib/isUuid'
import { denialOf } from '../access/denial'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import LedgerGone from '../ledgers/LedgerGone'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import NotFoundPage from '../not-found/NotFoundPage'
import { useMemberActions, type Ask, type Kind } from './MemberActions'
import { memberRoleText, membersKey, membersQuery, type Member } from './members'
import styles from './Members.module.css'

/**
 * L-05 구성원 목록(F-809). 주소의 장부(지금 장부가 아니어도 된다)의 구성원을 서버가 준 순서로 보인다. 목록은 기기에 남기지 않는다.
 * 소유자에게는 다른 구성원마다 권한 바꾸기(4), 소유권 넘기기(5)(6), 내보내기(7)가 있다. 휴대폰 배치는 줄 안에, 넓은 화면은 줄을
 * 골랐을 때 오른쪽 칸에 둔다.
 */
export default function MembersPage() {
  const { ledgerId = '' } = useParams()
  // 주소의 id는 요청 경로에 넣기 전에 본다(security #86 b)
  if (!isUuid(ledgerId)) return <NotFoundPage />
  return <Members key={ledgerId} ledgerId={ledgerId} />
}

function Members({ ledgerId }: { ledgerId: string }) {
  const current = useCurrentLedger().id === ledgerId
  const query = useQuery(membersQuery(ledgerId, current))
  const shown = useShown(query, membersKey(ledgerId), null)
  const actions = useMemberActions(ledgerId, current)
  const [selectedId, setSelectedId] = useState<string>()
  const wide = useWideScreen()
  const me = sessionUserId()
  const members = shown.state === 'ready' ? shown.data : undefined
  // 이메일(3)과 버튼(4)~(7)은 소유자에게만 있다. 서버도 막지만 화면도 내 권한으로 가린다(F-809)
  const owner = members?.some(({ id, role }) => id === me && role === 'OWNER') ?? false
  const missing = query.error instanceof ApiError && query.error.status === 404
  if (missing && shown.state !== 'ready') return <NotFoundPage />
  // 지금 장부가 아닌 이 장부를 그사이 볼 수 없게 됐다. 앱 전체 N-02 대신 화면 안에 알린다(L-04와 같다, #711)
  const gone = !current && (actions.gone || denialOf(query.error) === 'ledger')
  const selected = members?.find(({ id }) => id === selectedId)
  const manage: Manage = { me, owner, onAsk: actions.start, disabledFor: ({ id }) => !actions.online || actions.busyId === id }
  // 넓은 화면의 오른쪽 칸은 소유자에게만 있다. 고른 사람이 목록에서 빠지면 다시 안내다
  const pane =
    wide && owner && !gone ? (
      selected ? (
        <MemberPane key={selected.id} member={selected} manage={manage} />
      ) : (
        <EmptyState description="구성원을 고르면 여기에서 권한을 바꿀 수 있어요" />
      )
    ) : undefined
  return (
    <>
      <SidePaneContext value={pane}>
        <SubScreen title="구성원" parent={`/ledgers/${ledgerId}`}>
          {gone ? (
            <LedgerGone />
          ) : members ? (
            <MemberList members={members} basis={shown.state === 'ready' ? shown.basis : undefined} invitePath={owner ? `/ledgers/${ledgerId}/invites/new` : undefined}>
              {wide ? (
                <MemberTable members={members} manage={manage} selectedId={selected?.id} onSelect={setSelectedId} />
              ) : (
                <MemberRows members={members} manage={manage} />
              )}
            </MemberList>
          ) : shown.state === 'failed' ? (
            <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
          ) : (
            <MembersSkeleton />
          )}
        </SubScreen>
      </SidePaneContext>
      {/* 볼 수 없게 됐으면 닫는 움직임을 기다리지 않고 뺀다. 모달이 남아 있는 동안 안내 제목이 초점을 받지 못한다 */}
      {!gone && actions.dialog}
    </>
  )
}

/** 목록과 버튼이 쓰는 내 자리 */
interface Manage {
  me: string | undefined
  /** 내가 이 장부의 소유자다 */
  owner: boolean
  onAsk: (ask: Ask) => void
  /** 연결이 없거나 그 사람의 동작을 처리하는 중이면 버튼을 막는다 */
  disabledFor: (member: Member) => boolean
}

interface ListProps {
  members: Member[]
  basis: number | undefined
  /** 소유자에게만 있는 데이터 없음 상태의 초대 만들기(L-06) */
  invitePath: string | undefined
  children: ReactNode
}

function MemberList({ members, basis, invitePath, children }: ListProps) {
  return (
    <>
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      {children}
      {members.length <= 1 && (
        <EmptyState description="아직 다른 구성원이 없어요">
          {invitePath && (
            <ButtonLink kind="primary" to={invitePath}>
              초대 만들기
            </ButtonLink>
          )}
        </EmptyState>
      )}
    </>
  )
}

/** (1) 이름과 내 줄의 "나" 배지 */
function MemberName({ member, me }: { member: Member; me: string | undefined }) {
  return (
    <span className={styles.name}>
      <span className={styles.nameText}>{member.displayName}</span>
      {member.id === me && <StatusChip>나</StatusChip>}
    </span>
  )
}

/** 휴대폰 배치: 첫 줄 이름과 권한(2), 둘째 줄 이메일(3), 그 아래 소유자의 버튼(4)~(7) */
function MemberRows({ members, manage }: { members: Member[]; manage: Manage }) {
  const { me, owner, onAsk, disabledFor } = manage
  return (
    // Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다
    <ul role="list" aria-label="구성원" className={styles.list}>
      {members.map((member) => (
        <li key={member.id} className={styles.row}>
          <MemberName member={member} me={me} />
          <span className={styles.role}>{memberRoleText(member.role)}</span>
          {owner && member.email && <span className={styles.email}>{member.email}</span>}
          {owner && <MemberButtons member={member} disabled={disabledFor(member)} onAsk={onAsk} />}
        </li>
      ))}
    </ul>
  )
}

interface TableProps {
  members: Member[]
  manage: Manage
  selectedId: string | undefined
  onSelect: (id: string) => void
}

/** 넓은 화면: 이름, 이메일(소유자에게만 있는 열), 권한 열의 표. 소유자는 이름을 눌러 그 사람을 오른쪽 칸에 연다 */
function MemberTable({ members, manage: { me, owner }, selectedId, onSelect }: TableProps) {
  return (
    <table aria-label="구성원" className={styles.table}>
      <thead>
        <tr>
          <th scope="col">이름</th>
          {owner && <th scope="col">이메일</th>}
          <th scope="col">권한</th>
        </tr>
      </thead>
      <tbody>
        {members.map((member) => (
          <tr key={member.id} className={member.id === selectedId ? styles.selected : undefined}>
            <td>
              {owner ? (
                <button
                  type="button"
                  className={styles.pick}
                  aria-pressed={member.id === selectedId}
                  onClick={() => onSelect(member.id)}
                >
                  <MemberName member={member} me={me} />
                </button>
              ) : (
                <MemberName member={member} me={me} />
              )}
            </td>
            {owner && <td className={styles.emailCell}>{member.email}</td>}
            <td className={styles.role}>{memberRoleText(member.role)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 넓은 화면의 오른쪽 칸: 고른 구성원의 이름, 이메일, 권한과 버튼(4)~(7) */
function MemberPane({ member, manage }: { member: Member; manage: Manage }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={styles.pane}>
      <h2 id={titleId} className={styles.paneTitle}>
        {member.displayName}
      </h2>
      {member.email && <p className={styles.email}>{member.email}</p>}
      <p className={styles.role}>{memberRoleText(member.role)}</p>
      <MemberButtons member={member} disabled={manage.disabledFor(member)} onAsk={manage.onAsk} />
    </section>
  )
}

interface MemberButtonsProps {
  member: Member
  /** 연결이 없거나 그 사람의 동작을 처리하는 중이다 */
  disabled: boolean
  onAsk: (ask: Ask) => void
}

/** (4) 권한 바꾸기, (5) 소유권 넘기기 또는 (6) 넘길 수 없는 까닭, (7) 내보내기. 소유자에게만, 소유자 줄에는 없다 */
export function MemberButtons({ member, disabled, onAsk }: MemberButtonsProps) {
  if (member.role === 'OWNER') return null
  const askFor = (kind: Kind) => () => onAsk({ kind, member })
  return (
    <div className={styles.actions}>
      <div className={styles.manage}>
        <Button kind="secondary" disabled={disabled} onClick={askFor('role')}>
          권한 바꾸기
        </Button>
        {member.role === 'MEMBER' && (
          <Button kind="secondary" disabled={disabled} onClick={askFor('transfer')}>
            소유권 넘기기
          </Button>
        )}
      </div>
      <div className={styles.remove}>
        <Button kind="text-danger" disabled={disabled} onClick={askFor('remove')}>
          내보내기
        </Button>
      </div>
      {member.role !== 'MEMBER' && <p className={styles.reason}>소유권을 넘기려면 먼저 편집 가능으로 바꿔 주세요</p>}
    </div>
  )
}

/** 불러오는 중: 구성원 줄 4개 모양 */
function MembersSkeleton() {
  return (
    <Skeleton>
      <div className={styles.list}>
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={styles.row}>
            <SkeletonBar kind="name" text="body" />
            <SkeletonBar kind="amount" text="body" />
          </span>
        ))}
      </div>
    </Skeleton>
  )
}
