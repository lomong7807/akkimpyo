import type { IconSvg } from '../components/Icon'
import { CalendarBlank, ChartBar, DotsThree, House, ListBullets } from '../components/icons'

export interface NavigationItem {
  label: string
  /** 누르면 가는 첫 화면의 주소 */
  to: string
}

export interface MainNavigationItem extends NavigationItem {
  icon: IconSvg
}

/** 하단 탭에서 거래 입력 칸(빠른 입력 버튼, B-03)이 놓이는 자리 */
export const QUICK_ENTRY = 'quick-entry'

export interface Navigation {
  /** 하단 탭의 칸. 적은 순서대로 같은 폭으로 놓인다: 홈, 내역, 거래 입력(QUICK_ENTRY), 통계, 이벤트, 더보기 */
  tabs: (MainNavigationItem | typeof QUICK_ENTRY)[]
  /** 거래 입력을 여는 곳. 하단 탭의 거래 입력 칸과 사이드바의 "거래 입력" 버튼이 연다. */
  quickEntry?: NavigationItem
  /** tabs 가운데 하나. 어느 탭에도 속하지 않는 화면에서 강조한다(더보기). */
  fallbackTab?: MainNavigationItem
  sidebar: {
    /** 주 메뉴: 홈, 내역, 통계, 이벤트 */
    main: MainNavigationItem[]
    /** 구분선 아래 더보기 항목 */
    more: NavigationItem[]
  }
}

/** 라우트의 handle */
export interface ScreenHandle {
  /** 화면이 속한 항목. 하단 탭과 사이드바가 강조한다. */
  navigationItem?: NavigationItem
  /** 전체 화면 입력. 하단 탭이 없다. */
  fullScreen?: boolean
  /** 넓은 화면에서 사이드바의 "거래 입력"을 목록 옆 오른쪽 칸에 연다(00-common 5.5) */
  entryInPane?: boolean
  /** 사이드바는 이 화면을 연 화면의 항목을 고른 것으로 보인다. 연 화면을 모르면 navigationItem이다(거래 입력·수정, designer #415) */
  followsOpener?: boolean
  /** 편집 이상만 쓰는 입력 화면. 보기 전용이 주소로 열면 화면 대신 접근 권한 없음(N-02)이다(F-906, 1.3) */
  editOnly?: boolean
}

export const homeItem: MainNavigationItem = { label: '홈', to: '/home', icon: House }
export const transactionsItem: MainNavigationItem = { label: '내역', to: '/transactions', icon: ListBullets }
/** 통계 탭(B-01 5-3). 누르면 월별 통계(E-01)이고, 화면이 주소에 기억한 달이나 이번 달을 붙인다 */
export const statsItem: MainNavigationItem = { label: '통계', to: '/stats/monthly', icon: ChartBar }
/** 이벤트 탭(00-common 5-4, 2단계). 누르면 이벤트 목록(F-01) */
export const eventsItem: MainNavigationItem = { label: '이벤트', to: '/events', icon: CalendarBlank }
export const moreItem: MainNavigationItem = { label: '더보기', to: '/more', icon: DotsThree }
export const accountsItem: NavigationItem = { label: '계좌', to: '/accounts' }
export const categoriesItem: NavigationItem = { label: '카테고리', to: '/categories' }
/** K-01(#240). 1·2단계 이름은 "내보내기"이고 3단계부터 "가져오기·내보내기"다(F-901, M-01 (6)) */
export const exportItem: NavigationItem = { label: '내보내기', to: '/export' }
/** L-01(#623). 사이드바 더보기 항목은 내보내기 다음이다(5-6) */
export const ledgersItem: NavigationItem = { label: '장부와 공유', to: '/ledgers' }
/**
 * 설정 목록(M-02 (13), #784). 넓은 화면 사이드바 더보기 항목의 끝이다(00-common 6.1). 회원 탈퇴는 이 안으로 간다(guide 10.10 C-8).
 * 휴대폰에는 이 줄이 없고 더보기가 같은 줄을 가진다
 */
export const settingsItem: NavigationItem = { label: '설정', to: '/settings' }
/** 거래 입력(D-04)을 지출 유형으로 연다. 화면이 아니라 여는 버튼이라 강조하지 않는다. */
export const quickEntryItem: NavigationItem = { label: '거래 입력', to: '/transactions/new' }

/**
 * 하단 탭과 사이드바의 항목. 화면을 만드는 이슈가 자기 항목을 더한다.
 * 1단계의 하단 탭은 [홈, 내역, 거래 입력, 통계, 더보기] 다섯 칸이었고(00-common 6.2, #242), 2단계부터 통계 뒤에 이벤트를 더한
 * 여섯 칸이다(00-common 5, #629).
 */
export const navigation: Navigation = {
  tabs: [homeItem, transactionsItem, QUICK_ENTRY, statsItem, eventsItem, moreItem],
  quickEntry: quickEntryItem,
  fallbackTab: moreItem,
  sidebar: {
    main: [homeItem, transactionsItem, statsItem, eventsItem],
    more: [accountsItem, categoriesItem, exportItem, ledgersItem, settingsItem],
  },
}
