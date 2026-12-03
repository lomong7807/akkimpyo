import { Navigate, useLocation } from 'react-router'
import { FileText, ShieldCheck, UserMinus } from '../../components/icons'
import { ListGroup, ListLink } from '../../components/ListRow'
import { SubScreen } from '../../components/Screen'
import { useWideScreen } from '../../components/wideScreen'

/** 줄 하나. 아이콘은 더보기(M-01)의 같은 줄과 같다 */
const terms = { icon: FileText, to: '/terms', label: '이용약관' }
const privacy = { icon: ShieldCheck, to: '/privacy', label: '개인정보 처리방침' }
const withdrawal = { icon: UserMinus, to: '/settings/withdrawal', label: '회원 탈퇴' }

/**
 * 설정 목록(M-02 (13), F-914, #784). 넓은 화면에만 있고 사이드바의 "설정"이 연다. 휴대폰은 더보기(M-01)가 같은 줄을 가지므로
 * 더보기로 보낸다(창을 좁혀도 같다).
 * - 지금 있는 [출시] 줄만 둔다. 프로필(M-02)과 화면 설정(M-03)은 그 화면이 들어올 때 앞에 더하고, 그때 "설정"은 프로필을
 *   고른 상태로 연다(#557). 그 전까지는 고르기 전에 목록 한 칸이다.
 * - 회원 탈퇴는 더보기와 같이 위 묶음과 떨어진 맨 아래 묶음이다(M-01 (15)). 목록 옆 오른쪽 칸에 연다.
 * - 이용약관·개인정보 처리방침은 지금 주소(A-08, A-09)의 한 칸 화면으로 간다.
 */
export default function SettingsPage() {
  const wide = useWideScreen()
  const { pathname } = useLocation()
  if (!wide) return <Navigate to="/more" replace />

  const row = ({ icon, to, label }: typeof terms) => (
    <ListLink key={to} icon={icon} to={to} current={pathname === to}>
      {label}
    </ListLink>
  )
  return (
    <SubScreen title="설정" parent="/more">
      <ListGroup>{[terms, privacy].map(row)}</ListGroup>
      <ListGroup>{row(withdrawal)}</ListGroup>
    </SubScreen>
  )
}
