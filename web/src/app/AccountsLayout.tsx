import { useCurrentLedger } from '../features/me/CurrentLedgerContext'
import { canEdit } from '../features/me/me'
import ListDetailLayout from './ListDetailLayout'
import { accountsScreen } from './screens'

/**
 * G-01 계좌 목록의 배치. 넓은 화면은 오른쪽 칸이 있는 두 칸이다(G-01 넓은 화면, #244).
 * 1B 동안 계좌 줄은 누를 수 없어 오른쪽 칸에는 안내만 보인다(#82). 보기 전용은 계좌 줄을 고를 수 없으므로 안내 없이 목록 한 칸이다
 * (designer #669). 목록에서 연 계좌 추가(G-02)는 넓은 화면에서 오른쪽 칸이고, 보기 전용에게는 공통 틀이 N-02로 막는다.
 */
export default function AccountsLayout() {
  const list = <accountsScreen.Screen />
  if (!canEdit(useCurrentLedger())) return list
  return <ListDetailLayout list={list} empty="계좌를 고르면 여기에 자세히 보여요" />
}
