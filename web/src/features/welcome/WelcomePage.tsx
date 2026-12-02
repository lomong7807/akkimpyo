import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { usePressShield } from '../../components/pressGuard'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import CategoriesStep from './CategoriesStep'
import FirstAccountStep from './FirstAccountStep'
import InviteStep from './InviteStep'
import { useFirstAccount } from './useFirstAccount'
import styles from './Welcome.module.css'

/** 안내는 연결이 필요하다(F-119). 들어올 때 연결이 없으면 안내 대신 이 한 줄만 화면 가운데에 둔다(C-02 네트워크 오류) */
const WAITING = '연결되면 시작할 수 있어요'

/**
 * C-02 첫 실행 안내. 장은 주소로 나눠(/welcome, /welcome?step=2, ?step=3) 브라우저의 뒤로가 앞 장으로 가고,
 * 새로 고쳐도 그 장이 열린다. 셋째 장(사람 초대하기)은 소유자가 이 안내에서 계좌를 만든 뒤에만 열린다. 언제 여는지는 앱이 정한다(app/welcomeEntry, app/WelcomeRoute).
 * 들어올 때 연결이 없으면 "연결되면 시작할 수 있어요"만 보이고, 연결이 돌아오면 저절로 첫 장을 보인다. 쓰는 중에 끊기면 장은
 * 그대로이고 둘째 장의 버튼만 비활성이 된다(FirstAccountStep).
 */
export default function WelcomePage() {
  const online = useConnection() === 'online'
  // 들어온 때만 본다. 연결이 돌아오면 다시 기다리지 않는다
  const [waiting, setWaiting] = useState(!online)
  if (waiting && online) setWaiting(false)
  if (waiting) {
    return (
      <main className={styles.waiting}>
        <p role="status" className={styles.waitingText}>
          {WAITING}
        </p>
      </main>
    )
  }
  return <WelcomeSteps />
}

function WelcomeSteps() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  // 초대는 소유자만 한다(F-813). 소유자가 아니면 셋째 장 없이 두 장이다(C-02 (1), F-119 `[2]`)
  const steps = useCurrentLedger().role === 'OWNER' ? 3 : 2
  const account = useFirstAccount()
  const asked = searchParams.get('step')
  // 셋째 장은 이 안내에서 계좌가 생긴 뒤에만 연다. 새로 고치면 계좌가 있으므로 앱이 홈으로 보낸다(app/welcomeEntry)
  const step = asked === '3' && steps === 3 && account.done ? 3 : asked === '2' ? 2 : 1
  const heading = useStepHeading(step)
  // 버튼은 다음 화면의 같은 자리에 다른 것이 있다(안내를 떠나면 하단 탭, 첫 장의 "다음" 뒤에는 "계좌 만들기", 그 뒤에는
  // "사람 초대하기"). 안내를 떠날 때와 장을 넘길 때 이어서 두드린 것이 거기 닿지 않게 잠깐 덮는다.
  // 덮개는 참이 되며 걷히므로 장을 넘길 때 거짓이 되는 것만 하나씩 둔다(1→2는 첫째, 2→3은 둘째)
  usePressShield(true)
  usePressShield(step === 1)
  usePressShield(step < 3)
  // 계좌가 생긴 뒤 셋째 장에서 뒤로 가면 앞 장이 아니라 홈이다. 안내는 다시 나오지 않는다(F-119)
  if (account.done && step === 1) return <Navigate to="/home" replace />
  return (
    <main className={styles.page}>
      {step === 1 ? (
        <CategoriesStep steps={steps} heading={heading} onNext={() => navigate({ search: '?step=2' })} />
      ) : step === 2 ? (
        <FirstAccountStep steps={steps} heading={heading} account={account} />
      ) : (
        <InviteStep heading={heading} />
      )}
    </main>
  )
}

/** 장을 옮기면 새 장의 제목에 초점을 둔다. 누른 버튼이 사라져 초점을 잃지 않게 하고, 화면 읽기가 새 장을 읽게 한다. */
function useStepHeading(step: number) {
  const heading = useRef<HTMLHeadingElement>(null)
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    heading.current?.focus()
  }, [step])
  return heading
}
