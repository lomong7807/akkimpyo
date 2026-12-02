import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { ApiError } from '../../api/apiError'
import { sessionUserId } from '../../api/session'
import EmptyState from '../../components/EmptyState'
import { SubScreen } from '../../components/Screen'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import StatusChip from '../../components/StatusChip'
import { useWideScreen } from '../../components/wideScreen'
import { isUuid } from '../../lib/uuid'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import NotFoundPage from '../not-found/NotFoundPage'
import { memberRoleText, membersKey, membersQuery, type Member } from './members'
import styles from './Members.module.css'

/**
 * L-05 구성원 목록(F-809). 주소의 장부(지금 장부가 아니어도 된다)의 구성원을 서버가 준 순서로 보인다. 목록은 기기에 남기지 않는다.
 * 권한 바꾸기(4), 소유권 넘기기(5)(6), 내보내기(7)와 넓은 화면의 오른쪽 칸은 #624의 다음 PR이 더한다.
 */
export default function MembersPage() {
  const { ledgerId = '' } = useParams()
  // 주소의 id는 요청 경로에 넣기 전에 본다(security #86 b)
  if (!isUuid(ledgerId)) return <NotFoundPage />
  return <Members key={ledgerId} ledgerId={ledgerId} />
}

function Members({ ledgerId }: { ledgerId: string }) {
  const query = useQuery(membersQuery(ledgerId))
  const shown = useShown(query, membersKey(ledgerId), null)
  const gone = query.error instanceof ApiError && query.error.status === 404
  if (gone && shown.state !== 'ready') return <NotFoundPage />
  return (
    <SubScreen title="구성원" parent={`/ledgers/${ledgerId}`}>
      {shown.state === 'ready' ? (
        <MemberList members={shown.data} basis={shown.basis} />
      ) : shown.state === 'failed' ? (
        <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
      ) : (
        <MembersSkeleton />
      )}
    </SubScreen>
  )
}

function MemberList({ members, basis }: { members: Member[]; basis: number | undefined }) {
  const me = sessionUserId()
  // 이메일(3)은 소유자에게만 보인다. 서버도 소유자에게만 주지만 화면도 내 권한으로 가린다(F-809)
  const owner = members.some(({ id, role }) => id === me && role === 'OWNER')
  const wide = useWideScreen()
  return (
    <>
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      {wide ? <MemberTable members={members} me={me} owner={owner} /> : <MemberRows members={members} me={me} owner={owner} />}
      {members.length <= 1 && <EmptyState description="아직 다른 구성원이 없어요" />}
    </>
  )
}

interface ListProps {
  members: Member[]
  me: string | undefined
  owner: boolean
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

/** 휴대폰 배치: 첫 줄 이름과 권한(2), 둘째 줄 이메일(3) */
function MemberRows({ members, me, owner }: ListProps) {
  return (
    // Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다
    <ul role="list" aria-label="구성원" className={styles.list}>
      {members.map((member) => (
        <li key={member.id} className={styles.row}>
          <MemberName member={member} me={me} />
          <span className={styles.role}>{memberRoleText(member.role)}</span>
          {owner && member.email && <span className={styles.email}>{member.email}</span>}
        </li>
      ))}
    </ul>
  )
}

/** 넓은 화면: 이름, 이메일(소유자에게만 있는 열), 권한 열의 표 */
function MemberTable({ members, me, owner }: ListProps) {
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
          <tr key={member.id}>
            <td>
              <MemberName member={member} me={me} />
            </td>
            {owner && <td className={styles.emailCell}>{member.email}</td>}
            <td>{memberRoleText(member.role)}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
