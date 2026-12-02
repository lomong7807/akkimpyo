import { useQuery, useQueryClient } from '@tanstack/react-query'
import { sessionUserId } from '../../api/session'
import { ButtonLink } from '../../components/Button'
import { SubScreen } from '../../components/Screen'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import StatusChip from '../../components/StatusChip'
import { useToast } from '../../components/ToastContext'
import { towardParticle } from '../../lib/particle'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { fetchLedgers, LEDGERS_KEY, roleText, type LedgerSummary } from './ledgers'
import { switchLedger } from './switchLedger'
import styles from './LedgersPage.module.css'

/**
 * L-01 장부 목록(F-801). 기기에 남긴 목록은 보이지 않는다(00-common 4.3). 줄을 누르면 그 장부로 바꾸고 이 화면에 머문다(F-803).
 * 줄의 "장부 설정"(4)은 그 장부의 설정(L-04)을 연다. 지금 장부가 아니어도 바꾸지 않는다.
 * 삭제한 장부(5)~(7)와 "코드로 참여"(9)는 그 화면을 만드는 이슈가 더한다(designer #623).
 */
export default function LedgersPage() {
  return (
    <SubScreen title="장부 목록" parent="/more">
      {/* (8) 불러오지 못해도 화면으로 가는 버튼이라 남는다 */}
      <div className={styles.create}>
        <ButtonLink kind="primary" to="/ledgers/new">
          장부 만들기
        </ButtonLink>
      </div>
      <Ledgers />
    </SubScreen>
  )
}

function Ledgers() {
  const current = useCurrentLedger()
  const queryClient = useQueryClient()
  const showToast = useToast()
  const query = useQuery({ queryKey: LEDGERS_KEY, queryFn: fetchLedgers })
  const shown = useShown(query, LEDGERS_KEY, null)

  function choose({ id, name }: LedgerSummary) {
    const user = sessionUserId()
    if (id === current.id || user === undefined) return
    switchLedger(queryClient, user, id)
    showToast(`'${name}'${towardParticle(name)} 바꿨어요`)
  }

  if (shown.state === 'failed') return <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
  if (shown.state === 'loading') return <LedgersSkeleton />
  return (
    <ul className={styles.list}>
      {shown.data.map((ledger) => (
        <li key={ledger.id} className={styles.item}>
          <button
            type="button"
            className={styles.row}
            aria-current={ledger.id === current.id || undefined}
            onClick={() => choose(ledger)}
          >
            <span className={styles.name}>{ledger.name}</span>
            <span className={styles.sub}>
              {roleText(ledger.role)}, 구성원 {ledger.memberCount}명
            </span>
            {ledger.id === current.id && (
              <span className={styles.badge}>
                <StatusChip>지금 장부</StatusChip>
              </span>
            )}
          </button>
          {/* (4) 줄 버튼 안이 아니라 형제로 겹쳐, 누를 때 줄 전체에 눌림 바탕이 생기지 않는다(designer #102) */}
          <span className={styles.settings}>
            <ButtonLink kind="text" to={`/ledgers/${ledger.id}`}>
              장부 설정
            </ButtonLink>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** 장부 줄 3개 모양 */
function LedgersSkeleton() {
  return (
    <Skeleton>
      <div className={styles.list}>
        {[0, 1, 2].map((index) => (
          <span key={index} className={styles.skeleton}>
            <SkeletonBar kind="name" text="body" />
            <SkeletonBar kind="name" text="caption" />
          </span>
        ))}
      </div>
    </Skeleton>
  )
}
