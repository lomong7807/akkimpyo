import type { ReactNode } from 'react'
import FullScreenFormShell from '../components/FullScreenFormShell'
import { MainScreen, mainScreen, SubScreen } from '../components/Screen'
import AccountFieldsSkeleton from '../features/accounts/AccountFieldsSkeleton'
import AccountsSkeleton from '../features/accounts/AccountsSkeleton'
import AddAccountLink from '../features/accounts/AddAccountLink'
import EventsSkeleton from '../features/events/EventsSkeleton'
import { CategoriesScreenSkeleton } from '../features/categories/CategoriesSkeleton'
import { MonthlyStatsShell } from '../features/stats/MonthlyStatsSkeleton'
import CalendarSkeleton from '../features/transactions/CalendarSkeleton'
import { DetailSkeleton } from '../features/transactions/TransactionDetailSkeleton'
import TransactionFieldsSkeleton from '../features/transactions/TransactionFieldsSkeleton'
import { HistorySkeleton } from '../features/transactions/TransactionListSkeleton'
import { LegalFrame } from './LegalArea'
import { lazyScreen, type ScreenShell } from './lazyScreen'
import Loading from './Loading'
import PlainLayout from './PlainLayout'
import { InviteNewFrame, InvitesFrame, MembersFrame, NoFrame, PasswordResetRequestFrame, SignupFrame, TransactionEditFrame } from './screenFrames'

/*
 * 따로 싣는 화면(#251). 첫 묶음에는 세션과 로그인 가드, 공통 틀(사이드바, 하단 탭), 홈만 둔다. 로그인 화면도 따로 싣는다(#355).
 * 틀(shell)은 그 화면과 같은 상단 바와 그 화면이 받는 동안 보이는 뼈대다. 뼈대가 없는 화면(받을 데이터가 없는 화면)은
 * 보일 것이 아직 없는 동안의 글(Loading)을 둔다. 화면의 제목과 "뒤로"가 가는 곳을 바꾸면 여기도 바꾼다.
 */

type Frame = ScreenShell['Frame']

function subScreen(title: string, parent: string, action?: ReactNode, fullWidth = false): Frame {
  return function SubScreenFrame({ children }) {
    return (
      <SubScreen title={title} parent={parent} action={action} fullWidth={fullWidth}>
        {children}
      </SubScreen>
    )
  }
}

/** 문서 화면(A-08, A-09)의 틀. 로그인했으면 하위 화면, 아니면 공통 틀 없는 상단 바다 */
function legalFrame(title: string): Frame {
  return function LegalFrameWithTitle({ children }) {
    return <LegalFrame title={title}>{children}</LegalFrame>
  }
}

function fullScreenForm(title: string, parent: string): Frame {
  return function FullScreenFormFrame({ children }) {
    return (
      <FullScreenFormShell title={title} parent={parent}>
        {children}
      </FullScreenFormShell>
    )
  }
}

export const transactionListScreen = lazyScreen(() => import('../features/transactions/TransactionListPage'), {
  Frame: mainScreen('내역'),
  Placeholder: HistorySkeleton,
})

/** D-02. 넓은 화면은 두 칸이라 내용 영역 전체 폭이다. 화면은 앞 화면이 없을 때 "뒤로"가 그 달의 내역으로 간다 */
export const transactionCalendarScreen = lazyScreen(() => import('../features/transactions/CalendarPage'), {
  Frame: subScreen('달력', '/transactions', undefined, true),
  Placeholder: CalendarSkeleton,
  headingLevel: 2,
})

export const transactionNewScreen = lazyScreen(() => import('../features/transactions/TransactionNewPage'), {
  Frame: fullScreenForm('거래 입력', '/home'),
  // 칸은 거래 수정과 같다
  Placeholder: TransactionFieldsSkeleton,
  headingLevel: 2,
})

export const transactionDetailScreen = lazyScreen(() => import('../features/transactions/TransactionDetailPage'), {
  // 수정 버튼은 거래를 받은 뒤에 보이므로 틀에는 없다
  Frame: subScreen('거래 상세', '/transactions'),
  Placeholder: DetailSkeleton,
  headingLevel: 2,
})

export const transactionEditScreen = lazyScreen(() => import('../features/transactions/TransactionEditPage'), {
  Frame: TransactionEditFrame,
  Placeholder: TransactionFieldsSkeleton,
  headingLevel: 2,
})

export const accountsScreen = lazyScreen(() => import('../features/accounts/AccountsPage'), {
  Frame: subScreen('계좌', '/more', <AddAccountLink kind="text">추가</AddAccountLink>),
  Placeholder: AccountsSkeleton,
  headingLevel: 2,
})

export const accountAddScreen = lazyScreen(() => import('../features/accounts/AccountAddPage'), {
  Frame: fullScreenForm('계좌 추가', '/accounts'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** G-02 수정 모드(#243). 1B 동안 닫거나 저장하면 계좌 목록으로 간다(1C에는 계좌 상세) */
export const accountEditScreen = lazyScreen(() => import('../features/accounts/AccountEditPage'), {
  Frame: fullScreenForm('계좌 수정', '/accounts'),
  // 칸은 계좌를 받는 동안의 뼈대와 같다
  Placeholder: AccountFieldsSkeleton,
  headingLevel: 2,
})

export const categoriesScreen = lazyScreen(() => import('../features/categories/CategoriesPage'), {
  Frame: subScreen('카테고리', '/more'),
  Placeholder: CategoriesScreenSkeleton,
  headingLevel: 2,
})

/** K-01 내보내기(#240). 받아 오는 데이터가 없어(장부 이름은 기기에 있다) 뼈대가 없다 */
export const exportScreen = lazyScreen(() => import('../features/export/ExportPage'), {
  Frame: subScreen('내보내기', '/more'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-05 구성원 목록(#624). 목록은 기기에 남기지 않아 뼈대는 화면이 그린다 */
export const membersScreen = lazyScreen(() => import('../features/members/MembersPage'), {
  Frame: MembersFrame,
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-01 장부 목록(#623). 뼈대는 화면이 그린다 */
export const ledgersScreen = lazyScreen(() => import('../features/ledgers/LedgersPage'), {
  Frame: subScreen('장부 목록', '/more'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-02 장부 만들기(#623). 판(B-02)이나 L-01에서 연다 */
export const ledgerNewScreen = lazyScreen(() => import('../features/ledgers/LedgerNewPage'), {
  Frame: fullScreenForm('장부 만들기', '/ledgers'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-04 장부 설정(#623). L-01의 줄에서 열고 넓은 화면은 목록 오른쪽 칸이다 */
export const ledgerSettingsScreen = lazyScreen(() => import('../features/ledgers/LedgerSettingsPage'), {
  Frame: subScreen('장부 설정', '/ledgers'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-06 초대 만들기(#625). L-04의 줄에서 연다 */
export const inviteNewScreen = lazyScreen(() => import('../features/invites/InviteNewPage'), {
  Frame: InviteNewFrame,
  Placeholder: Loading,
  headingLevel: 2,
})

/** L-07 대기 중인 초대(#625). 목록은 기기에 남기지 않아 뼈대는 화면이 그린다 */
export const invitesScreen = lazyScreen(() => import('../features/invites/InvitesPage'), {
  Frame: InvitesFrame,
  Placeholder: Loading,
  headingLevel: 2,
})

/** 설정 목록(M-02 (13), #784). 넓은 화면에만 있고 회원 탈퇴를 목록 옆 오른쪽 칸에 연다 */
export const settingsScreen = lazyScreen(() => import('../features/settings/SettingsPage'), {
  Frame: subScreen('설정', '/more'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** M-05 회원 탈퇴(#509). 휴대폰은 더보기, 넓은 화면은 설정 목록의 오른쪽 칸에서 연다(#784) */
export const withdrawalScreen = lazyScreen(() => import('./WithdrawalRoute'), {
  Frame: subScreen('회원 탈퇴', '/more'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** B-05. 기기 데이터라 뼈대가 없다(#236) */
export const pendingScreen = lazyScreen(() => import('../features/pending/PendingPage'), {
  Frame: subScreen('보내지 않은 입력', '/more'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** B-05의 "고쳐서 보내기"가 연 거래 입력(#237). 칸은 거래 입력과 같고 닫으면 B-05로 간다 */
export const pendingFixScreen = lazyScreen(() => import('../features/pending/PendingFixPage'), {
  Frame: fullScreenForm('거래 입력', '/pending'),
  Placeholder: TransactionFieldsSkeleton,
  headingLevel: 2,
})

/** E-01 월별 통계(#242). 탭의 첫 화면이라 상단 바는 장부 이름이고 화면 이름(h1)은 내용 맨 앞의 화면 읽기에만 있다(시안 E E-1) */
export const monthlyStatsScreen = lazyScreen(() => import('../features/stats/MonthlyStatsPage'), {
  Frame: mainScreen('통계', true),
  Placeholder: MonthlyStatsShell,
})

/** F-01 이벤트 목록(#629) */
export const eventsScreen = lazyScreen(() => import('../features/events/EventsPage'), {
  Frame: mainScreen('이벤트', true),
  Placeholder: EventsSkeleton,
  headingLevel: 2,
})

/** F-03 이벤트 상세. 제목은 이벤트 이름이라 받는 동안의 틀은 "이벤트"다 */
export const eventDetailScreen = lazyScreen(() => import('../features/events/EventDetailPage'), {
  Frame: subScreen('이벤트', '/events'),
  Placeholder: EventsSkeleton,
  headingLevel: 2,
})

export const moreScreen = lazyScreen(() => import('./MoreRoute'), { Frame: mainScreen('더보기', true), Placeholder: Loading })

export const notFoundScreen = lazyScreen(() => import('../features/not-found/NotFoundPage'), {
  Frame: MainScreen,
  Placeholder: Loading,
})

export const signupScreen = lazyScreen(() => import('./SignupRoute'), {
  Frame: SignupFrame,
  Placeholder: Loading,
  headingLevel: 2,
})

/** A-08. 앱과 함께 배포하는 문서라 뼈대가 없다 */
export const termsScreen = lazyScreen(() => import('./TermsRoute'), {
  Frame: legalFrame('이용약관'),
  Placeholder: Loading,
  headingLevel: 2,
})

/** A-09 */
export const privacyScreen = lazyScreen(() => import('./PrivacyRoute'), {
  Frame: legalFrame('개인정보 처리방침'),
  Placeholder: Loading,
  headingLevel: 2,
})

export const welcomeScreen = lazyScreen(() => import('./WelcomeRoute'), { Frame: PlainLayout, Placeholder: Loading })

/** A-05 비밀번호 재설정 요청(#508). 가입과 같이 공통 틀이 없다 */
export const passwordResetRequestScreen = lazyScreen(() => import('./PasswordResetRequestRoute'), {
  Frame: PasswordResetRequestFrame,
  Placeholder: Loading,
  headingLevel: 2,
})

/** A-06 새 비밀번호(#508). 링크 값은 이 화면의 코드를 받기 전에 ResetLinkAddress가 주소에서 지운다 */
export const newPasswordScreen = lazyScreen(() => import('./NewPasswordRoute'), { Frame: PlainLayout, Placeholder: Loading })

/**
 * A-02 로그인(#355). 화면과 폼만 따로 싣는다. 로그인이 끝날 때의 처리(쓰던 값 남기기, 기기 데이터 지우기, 탭 사이 알림)는
 * SessionProvider와 api/session에 있어 첫 묶음에 남는다(architect 기준 나). 기기에 로그인 기록이 없으면 SessionProvider가
 * 갱신의 답을 기다리지 않고 미리 받는다.
 */
/** F-02 이벤트 수정(#629). 고칠 이벤트를 받는 동안의 뼈대는 화면이 그린다. 닫으면 앞 화면(상세)으로 간다 */
export const eventEditScreen = lazyScreen(() => import('../features/events/EventEditPage'), {
  Frame: fullScreenForm('이벤트 수정', '/events'),
  Placeholder: Loading,
  headingLevel: 2,
})

export const loginScreen = lazyScreen(() => import('./LoginRoute'), { Frame: NoFrame, Placeholder: Loading })

/** F-02 이벤트 만들기(#629). 닫으면 이벤트 목록으로 간다 */
export const eventNewScreen = lazyScreen(() => import('../features/events/EventAddPage'), {
  Frame: fullScreenForm('이벤트 만들기', '/events'),
  Placeholder: Loading,
  headingLevel: 2,
})
