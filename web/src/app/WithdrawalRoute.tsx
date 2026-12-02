import WithdrawalPage from '../features/withdrawal/WithdrawalPage'
import { useSession } from './SessionContext'

/** 회원 탈퇴(M-05)를 이 탭의 세션과 잇는다. 신청이 되면 기기 데이터를 지우고 로그인(A-02)으로 간다 */
export default function WithdrawalRoute() {
  const { withdrew } = useSession()
  return <WithdrawalPage onWithdrawn={withdrew} />
}
