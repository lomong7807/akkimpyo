import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import FullScreenFormShell from '../components/FullScreenFormShell'
import { SubScreen, TitleBar } from '../components/Screen'
import styles from './screenFrames.module.css'

/* 따로 싣는 화면(screens.tsx)의 틀 가운데 주소나 배치가 다른 것 */

/** 거래 수정을 닫으면 그 거래의 상세로 간다 */
export function TransactionEditFrame({ children }: { children: ReactNode }) {
  const { id } = useParams()
  return (
    <FullScreenFormShell title="거래 수정" parent={`/transactions/${id}`}>
      {children}
    </FullScreenFormShell>
  )
}

/** 초대 만들기(L-06, #625)를 닫으면 그 장부의 설정(L-04)으로 간다 */
export function InviteNewFrame({ children }: { children: ReactNode }) {
  const { ledgerId } = useParams()
  return (
    <FullScreenFormShell title="초대 만들기" parent={`/ledgers/${ledgerId}`}>
      {children}
    </FullScreenFormShell>
  )
}

/** L-07 대기 중인 초대(#625). 앞 화면이 없으면 "뒤로"가 주소의 장부 설정(L-04)으로 간다 */
export function InvitesFrame({ children }: { children: ReactNode }) {
  const { ledgerId } = useParams()
  return (
    <SubScreen title="대기 중인 초대" parent={`/ledgers/${ledgerId}`}>
      {children}
    </SubScreen>
  )
}

/** L-05 구성원 목록(#624). 앞 화면이 없으면 "뒤로"가 주소의 장부 설정(L-04)으로 간다 */
export function MembersFrame({ children }: { children: ReactNode }) {
  const { ledgerId } = useParams()
  return (
    <SubScreen title="구성원" parent={`/ledgers/${ledgerId}`}>
      {children}
    </SubScreen>
  )
}

/** 가입은 공통 틀이 없다. 기다림 글은 상단 바 아래 남은 영역의 가운데다(designer #257). */
export function SignupFrame({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <TitleBar title="가입" parent="/login" />
      <main className={styles.content}>{children}</main>
    </div>
  )
}

/** 비밀번호 재설정 요청(A-05)은 가입과 같은 틀이다 */
export function PasswordResetRequestFrame({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <TitleBar title="비밀번호 재설정" parent="/login" />
      <main className={styles.content}>{children}</main>
    </div>
  )
}

/** 틀 없이 내용 자리만 둔다. 바깥 라우트가 이미 틀을 그리는 화면(로그인은 PlainLayout 안)이 쓴다 */
export function NoFrame({ children }: { children: ReactNode }) {
  return children
}
