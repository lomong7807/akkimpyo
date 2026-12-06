import type { Ref } from 'react'
import { ButtonLink } from '../../components/Button'
import { closingTo } from '../../components/useGoBack'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import WelcomeStep from './WelcomeStep'
import styles from './Welcome.module.css'

/** 안내를 마치고 가는 곳. 셋째 장에서 연 초대 만들기(L-06)를 닫아도 여기로 간다(C-02 (15), 작성자 판단 49) */
const HOME = '/home'

/**
 * 셋째 장: 사람 초대하기(C-02 (14)~(16), `[2]`). 첫 실행 안내를 마치는 자리이고 장부 소유자에게만 보인다(F-119, F-813).
 * 계좌는 이미 생겼으므로 어느 쪽을 눌러도 안내로 돌아오지 않는다.
 */
export default function InviteStep({ heading }: { heading: Ref<HTMLHeadingElement> }) {
  const ledger = useCurrentLedger()
  return (
    <WelcomeStep
      step={3}
      steps={3}
      title="함께 쓸 사람을 초대해 보세요"
      heading={heading}
      bottom={
        <>
          <ButtonLink kind="primary" to={`/ledgers/${ledger.id}/invites/new`} state={closingTo(HOME)}>
            사람 초대하기
          </ButtonLink>
          <div className={styles.later}>
            <ButtonLink kind="text" to={HOME} replace>
              나중에
            </ButtonLink>
          </div>
        </>
      }
    >
      <p className={styles.description}>배우자나 모임 사람을 초대하면 같은 장부를 함께 써요</p>
    </WelcomeStep>
  )
}
