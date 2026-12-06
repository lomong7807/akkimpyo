import { Navigate, Outlet, type RouteObject } from 'react-router'
import { MainScreen } from '../components/Screen'
import HomePage from '../features/home/HomePage'
import AccountsLayout from './AccountsLayout'
import ClearStaleCaret from './ClearStaleCaret'
import LedgerLayout from './LedgerLayout'
import LegalArea, { LegalLayout } from './LegalArea'
import ListDetailLayout from './ListDetailLayout'
import {
  accountsItem,
  categoriesItem,
  eventsItem,
  exportItem,
  homeItem,
  ledgersItem,
  moreItem,
  settingsItem,
  statsItem,
  transactionsItem,
} from './navigation'
import PlainLayout from './PlainLayout'
import ResetLinkAddress from './ResetLinkAddress'
import ScreenError from './ScreenError'
import {
  accountAddScreen,
  accountEditScreen,
  categoriesScreen,
  eventDetailScreen,
  eventEditScreen,
  eventNewScreen,
  eventsScreen,
  exportScreen,
  inviteNewScreen,
  invitesScreen,
  ledgerNewScreen,
  ledgerSettingsScreen,
  ledgersScreen,
  loginScreen,
  membersScreen,
  monthlyStatsScreen,
  moreScreen,
  newPasswordScreen,
  notFoundScreen,
  passwordResetRequestScreen,
  pendingFixScreen,
  pendingScreen,
  privacyScreen,
  settingsScreen,
  signupScreen,
  termsScreen,
  transactionCalendarScreen,
  transactionDetailScreen,
  transactionEditScreen,
  transactionListScreen,
  transactionNewScreen,
  welcomeScreen,
  withdrawalScreen,
} from './screens'
import ScreenMotionLoader from './ScreenMotionLoader'
import ScrollPosition from './ScrollPosition'
import SessionProvider from './SessionProvider'
import SignedInArea from './SignedInArea'
import SignedOutArea from './SignedOutArea'

/**
 * 개발 모드에서만 있는 주소(#449). 공통 컴포넌트를 상태별로 늘어놓은 카탈로그를 로그인과 공통 틀 없이 연다.
 * 운영 빌드는 import.meta.env.DEV를 false로 바꾸므로 이 주소와 동적 import가 함께 빠져 카탈로그 코드가 dist에 들지 않는다.
 */
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/components',
        // 첫 주소가 이 화면이면 조각을 받는 동안 그릴 것. 없으면 라우터가 경고한다
        HydrateFallback: () => null,
        lazy: async () => ({ Component: (await import('../dev/ComponentCatalog')).default }),
      },
    ]
  : []

/**
 * 주소는 화면설계서 00-common 12절을 따른다. 화면을 만드는 이슈가 자기 주소를 더한다.
 * 홈 말고는 화면 코드를 따로 싣는다(screens.tsx, #251, 로그인은 #355). 라우트와 handle은 묶음을 받기 전에도 공통 틀이 맞게 그려지도록 여기 둔다.
 */
export const routes: RouteObject[] = [
  ...devRoutes,
  {
    element: (
      <SessionProvider>
        {/* 위치를 되살리기 전에 앞 화면의 커서를 지운다. 순서를 바꾸지 않는다 */}
        <ClearStaleCaret />
        <ScrollPosition />
        {/* 되살린 스크롤 위치를 지키며 뒤로 온 화면의 초점을 둔다. ScrollPosition 다음이다 */}
        <ScreenMotionLoader />
        <Outlet />
      </SessionProvider>
    ),
    errorElement: (
      <PlainLayout>
        <ScreenError />
      </PlainLayout>
    ),
    children: [
      {
        element: <SignedOutArea />,
        children: [
          { element: <PlainLayout />, children: [{ path: '/login', element: <loginScreen.Screen /> }] },
          { path: '/signup', element: <signupScreen.Screen /> },
        ],
      },
      // 로그인 여부와 상관없이 연다(A-05, A-06)
      { path: '/password-reset', element: <passwordResetRequestScreen.Screen /> },
      {
        path: '/password-reset/new',
        element: (
          <ResetLinkAddress>
            <newPasswordScreen.Screen />
          </ResetLinkAddress>
        ),
      },
      // 로그인 여부와 관계없이 연다(A-08, A-09, P-111). 로그인했으면 공통 틀 안에, 아니면 공통 틀 없이 보인다
      {
        element: <LegalArea />,
        children: [
          {
            element: <LegalLayout />,
            children: [
              { path: '/terms', element: <termsScreen.Screen /> },
              { path: '/privacy', element: <privacyScreen.Screen /> },
            ],
          },
        ],
      },
      {
        element: <SignedInArea />,
        children: [
          { path: '/', element: <Navigate to="/home" replace /> },
          // 공통 틀이 없다(가입 A-03과 같은 틀)
          { path: '/welcome', element: <welcomeScreen.Screen /> },
          {
            element: <LedgerLayout />,
            children: [
              {
                // 예외가 나도 공통 틀은 남겨 다른 화면으로 갈 수 있게 한다
                errorElement: (
                  <MainScreen>
                    <ScreenError />
                  </MainScreen>
                ),
                children: [
                  { path: '/home', element: <HomePage />, handle: { navigationItem: homeItem } },
                  { path: '/more', element: <moreScreen.Screen />, handle: { navigationItem: moreItem } },
                  // 넓은 화면은 오른쪽 칸이 있는 두 칸이다(G-01 넓은 화면, #244). 보기 전용은 목록 한 칸이다(AccountsLayout)
                  // 목록에서 연 계좌 추가(G-02)는 넓은 화면에서 오른쪽 칸이다(G-02 넓은 화면, #244)
                  {
                    path: '/accounts',
                    element: <AccountsLayout />,
                    handle: { navigationItem: accountsItem },
                    children: [{ path: 'new', element: <accountAddScreen.Screen />, handle: { fullScreen: true, editOnly: true } }],
                  },
                  // 1B 임시: 넓은 화면에서도 G-01 오른쪽 칸이 아닌 한 칸이다(#244)
                  {
                    path: '/accounts/:id/edit',
                    element: <accountEditScreen.Screen />,
                    handle: { navigationItem: accountsItem, fullScreen: true, editOnly: true },
                  },
                  { path: '/categories', element: <categoriesScreen.Screen />, handle: { navigationItem: categoriesItem } },
                  // K-01(#240). 하단 탭은 더보기, 넓은 화면은 사이드바의 "내보내기"를 강조한다
                  { path: '/export', element: <exportScreen.Screen />, handle: { navigationItem: exportItem } },
                  // L-01(#623). 넓은 화면은 고르기 전에는 목록 한 칸이다. L-02는 오른쪽 칸이 아니라 가운데 전체 화면이라 형제다
                  // L-04는 넓은 화면에서 목록 오른쪽 칸이다. 고르기 전에는 목록만 보인다
                  {
                    path: '/ledgers',
                    element: <ListDetailLayout list={<ledgersScreen.Screen />} />,
                    handle: { navigationItem: ledgersItem },
                    children: [{ path: ':ledgerId', element: <ledgerSettingsScreen.Screen /> }],
                  },
                  {
                    path: '/ledgers/new',
                    element: <ledgerNewScreen.Screen />,
                    handle: { navigationItem: ledgersItem, fullScreen: true, followsOpener: true },
                  },
                  // L-05(#624). 장부 설정(L-04)에서 연다. 지금 장부가 아닌 장부의 구성원도 본다
                  { path: '/ledgers/:ledgerId/members', element: <membersScreen.Screen />, handle: { navigationItem: ledgersItem } },
                  // L-07(#625). L-04의 "대기 중인 초대"에서 연다. 소유자가 아니면 화면이 열고 나서 막는다
                  { path: '/ledgers/:ledgerId/invites', element: <invitesScreen.Screen />, handle: { navigationItem: ledgersItem } },
                  // L-06(#625). 소유자가 아니면 화면이 열고 나서 막는다(주소의 장부가 지금 장부가 아닐 수 있다)
                  {
                    path: '/ledgers/:ledgerId/invites/new',
                    element: <inviteNewScreen.Screen />,
                    handle: { navigationItem: ledgersItem, fullScreen: true, followsOpener: true },
                  },
                  // 사이드바 항목이 없다. 주소로 열면 하단 탭은 더보기를 강조한다(00-common 6.2)
                  // 목록에서 연 고쳐서 보내기(planner #237 P1)는 넓은 화면에서 목록 옆 오른쪽 칸이고, 고르기 전에는 목록 한 칸이다
                  // (B-05 넓은 화면, 00-common 5.5, #647). 주소로 바로 열거나 휴대폰 배치면 전체 화면이다.
                  // 보기 전용도 다른 장부로 바꿔 보낼 수 있어(F-108, #623) editOnly 대신 화면이 열고 나서 막는다
                  {
                    path: '/pending',
                    element: <ListDetailLayout list={<pendingScreen.Screen />} />,
                    children: [{ path: ':id/edit', element: <pendingFixScreen.Screen />, handle: { fullScreen: true } }],
                  },
                  // 설정 목록(M-02 (13), #784). 넓은 화면은 사이드바의 "설정"이 열고 회원 탈퇴(M-05)는 목록 옆 오른쪽 칸이다.
                  // 고르기 전에는 목록 한 칸이다(프로필이 들어오면 그것을 고른 상태로 연다, #557). 휴대폰은 회원 탈퇴만 한 칸이고
                  // 하단 탭은 더보기를 강조한다
                  {
                    path: '/settings',
                    element: <ListDetailLayout list={<settingsScreen.Screen />} />,
                    handle: { navigationItem: settingsItem },
                    children: [{ path: 'withdrawal', element: <withdrawalScreen.Screen /> }],
                  },
                  // 넓은 화면은 목록 옆 오른쪽 칸에 거래 상세(D-01 (13), D-06 넓은 화면)를 두는 두 칸이다. 상세는 자식 라우트다(#244)
                  {
                    path: '/transactions',
                    element: (
                      <ListDetailLayout list={<transactionListScreen.Screen />} empty="거래를 고르면 여기에 자세히 보여요" />
                    ),
                    // 내역에서 누른 사이드바의 "거래 입력"은 오른쪽 칸에 연다(entryInPane)
                    handle: { navigationItem: transactionsItem, entryInPane: true },
                    // 목록에서 연 입력·수정(D-04)은 넓은 화면에서 오른쪽 칸이고, 아니면 전체 화면이다(00-common 5.5).
                    // 입력·수정 동안 사이드바는 그것을 연 화면을 고른 것으로 보인다(#415)
                    children: [
                      { path: ':id', element: <transactionDetailScreen.Screen /> },
                      {
                        path: 'new',
                        element: <transactionNewScreen.Screen />,
                        handle: { fullScreen: true, followsOpener: true, editOnly: true },
                      },
                      {
                        path: ':id/edit',
                        element: <transactionEditScreen.Screen />,
                        handle: { fullScreen: true, followsOpener: true, editOnly: true },
                      },
                    ],
                  },
                  // 거래 상세(/transactions/:id)보다 앞에 둔다(정적 경로가 이기지만 순서로도 분명히 한다, architect #300 C)
                  {
                    path: '/transactions/calendar',
                    element: <transactionCalendarScreen.Screen />,
                    handle: { navigationItem: transactionsItem },
                  },
                  // E-01(#242). 1C의 카테고리별(E-02)·연 단위(E-05) 통계도 이 아래 주소에 같은 항목으로 둔다
                  {
                    path: '/stats/monthly',
                    element: <monthlyStatsScreen.Screen />,
                    handle: { navigationItem: statsItem },
                  },
                  // F-01(#629). 넓은 화면은 왼쪽 목록, 오른쪽 상세(F-03)의 두 칸이고 주소로 상세에 들어와도 두 칸이다(2026-11-20 설계자 결정)
                  {
                    path: '/events',
                    element: <ListDetailLayout list={<eventsScreen.Screen />} empty="이벤트를 고르면 여기에 자세히 보여요" />,
                    handle: { navigationItem: eventsItem },
                    children: [
                      {
                        path: 'new',
                        element: <eventNewScreen.Screen />,
                        handle: { fullScreen: true, followsOpener: true, editOnly: true },
                      },
                      { path: ':id', element: <eventDetailScreen.Screen /> },
                      {
                        path: ':id/edit',
                        element: <eventEditScreen.Screen />,
                        handle: { fullScreen: true, followsOpener: true, editOnly: true },
                      },
                      // 복제(F-412)는 만들기 화면이 원본을 채워 연다
                      {
                        path: ':id/copy',
                        element: <eventNewScreen.Screen />,
                        handle: { fullScreen: true, followsOpener: true, editOnly: true },
                      },
                    ],
                  },
                  { path: '*', element: <notFoundScreen.Screen /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]
