import type { ReactNode } from 'react'
import { Outlet } from 'react-router'
import layout from '../components/layout.module.css'
import { SubScreen, TitleBar } from '../components/Screen'
import LedgerLayout from './LedgerLayout'
import Loading from './Loading'
import PlainLayout from './PlainLayout'
import { useSession } from './SessionContext'
import type { Session } from './sessionState'
import SignedInArea from './SignedInArea'
import styles from './LegalArea.module.css'

/*
 * 이용약관(A-08)과 개인정보 처리방침(A-09)의 문. 로그인 여부와 관계없이 볼 수 있다(P-111).
 * 로그인했으면 공통 틀 안의 하위 화면이고, 아니면 공통 틀 없이 "뒤로"와 제목만 둔다.
 */

/** 공통 틀 안에 보일 로그인이다. 확인하지 못한 로그인(#234)도 공통 틀을 그린다 */
function inLedgerFrame(status: Session['status']): boolean {
  return status === 'signed-in' || status === 'unconfirmed'
}

/**
 * 로그인했으면 로그인한 화면의 문(SignedInArea)을 지난다. 확인하는 동안은 다른 화면처럼 기다림 글을 둔다.
 * 확인하지 못했거나(연결 없음, 서버 오류) 로그인하지 않았으면 문서를 바로 보인다. 앱에 든 문서라 서버가 필요 없다.
 */
export default function LegalArea() {
  const { status } = useSession().session
  if (inLedgerFrame(status)) return <SignedInArea />
  if (status === 'checking') {
    return (
      <PlainLayout>
        <Loading />
      </PlainLayout>
    )
  }
  return <Outlet />
}

/** 로그인했으면 공통 틀(사이드바, 하단 탭) 안에 둔다 */
export function LegalLayout() {
  const { status } = useSession().session
  return inLedgerFrame(status) ? <LedgerLayout /> : <Outlet />
}

/**
 * 문서 화면의 틀. 로그인했으면 하위 화면이고 앞서 본 화면이 없으면 "뒤로"가 더보기로 간다. 아니면 공통 틀 없이 같은 모양의
 * 상단 바를 두고 "뒤로"는 로그인 화면으로 간다(소개 A-01이 생기면 그리로 바꾼다).
 */
export function LegalFrame({ title, children }: { title: string; children: ReactNode }) {
  const { status } = useSession().session
  if (inLedgerFrame(status)) {
    return (
      <SubScreen title={title} parent="/more">
        {children}
      </SubScreen>
    )
  }
  return (
    <div className={styles.page}>
      <TitleBar title={title} parent="/login" />
      <main className={`${layout.contentWidth} ${styles.content}`}>{children}</main>
    </div>
  )
}
