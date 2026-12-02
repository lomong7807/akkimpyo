import { Activity, useSyncExternalStore, type ReactNode } from 'react'
import { Outlet, useLocation, useMatches } from 'react-router'
import { LedgerNameContext } from '../components/LedgerNameContext'
import { isOpenedFromList } from '../components/openedFromList'
import { ShellContext, type ShellParts } from '../components/ShellContext'
import { keyboardShown, onKeyboardChange } from '../components/visibleArea'
import { MainScreen } from '../components/Screen'
import { DenialShownContext, type Denial } from '../features/access/denial'
import { lazyScreen } from './lazyScreen'
import Loading from './Loading'
import { QUICK_ENTRY, type MainNavigationItem, type Navigation } from './navigation'
import Sidebar from './Sidebar'
import TabBar from './TabBar'
import { useCurrentTab } from './useCurrentTab'
import { useScreenHandle } from './useScreenHandle'
import { useSidebarItem } from './useSidebarItem'
import styles from './AppLayout.module.css'

/** N-02(F-906). 권한을 잃었을 때만 보여 첫 화면 JS에서 뺀다. 받는 동안은 상단 바만 있는 빈 화면이다 */
const accessDenied = lazyScreen(() => import('../features/access/AccessDenied'), { Frame: MainScreen, Placeholder: Loading })

interface AppLayoutProps {
  navigation: Navigation
  ledgerName?: string
  /** 거래를 쓸 수 있다(편집 이상). 아니면 하단 탭의 거래 입력 칸과 사이드바의 "거래 입력"을 두지 않는다(B-03). */
  canWrite?: boolean
  onLogout: () => void
  /**
   * 화면의 상단 바·머리에 넣는 것(연결 없음 띠, 동기화 상태 표시)과 사이드바 맨 아래 묶음(#235). 공통 틀을 쓰는 곳(LedgerLayout)이
   * 그려서 넘긴다.
   */
  shell?: ShellParts & { sidebarBottom?: ReactNode }
  /**
   * 접근 권한 없음(N-02). 있으면 지금 화면을 가리고 대신 보인다. 가린 화면은 적던 입력과 함께 남는다(N-02 (4)).
   * 보기 전용이 주소로 연 입력 화면(blocked)은 그리지 않는다. 하단 탭은 전체 화면 입력을 가렸을 때도 보인다
   */
  denied?: { denial: Denial; onBack?: () => void; blocked: boolean }
}

/**
 * 공통 틀. 하단 탭(휴대폰 배치)과 사이드바(넓은 화면)를 그린다.
 * 상단 바의 형태는 안쪽 화면이 MainScreen이나 SubScreen으로 고른다.
 * 휴대폰 배치에서 화면 키보드가 올라오면 하단 탭을 숨기고 내려가면 다시 보인다(00-common 6.2, 홈의 한 줄 입력 #233).
 */
export default function AppLayout({
  navigation,
  ledgerName,
  canWrite = false,
  onLogout,
  shell = {},
  denied,
}: AppLayoutProps) {
  const { band, syncStatus, sidebarBottom } = shell
  const { navigationItem: screenItem, fullScreen, entryInPane, followsOpener, editOnly } = useScreenHandle()
  const sidebarItem = useSidebarItem(screenItem, followsOpener)
  const { state, pathname, search } = useLocation()
  // 상세·입력처럼 항목 하나를 보는 화면. 장부를 바꾸면 그 항목이 없으므로 지금 탭의 첫 화면으로 간다(0.1 장부 전환 규칙)
  const params = useMatches().at(-1)?.params ?? {}
  const itemScreen = editOnly === true || Object.keys(params).length > 0
  const screenTabs = navigation.tabs.filter((tab): tab is MainNavigationItem => tab !== QUICK_ENTRY)
  const currentTab = useCurrentTab({ tabs: screenTabs, fallbackTab: navigation.fallbackTab }, screenItem)
  const quickEntry = canWrite ? navigation.quickEntry : undefined
  // 두 칸 화면에 목록이 보이면(전체 화면 입력이 아니거나 그 칸에 연 입력이면) "거래 입력"도 그 오른쪽 칸에 연다
  const quickEntryInPane = entryInPane === true && (!fullScreen || isOpenedFromList(state))
  const keyboard = useSyncExternalStore(onKeyboardChange, keyboardShown)
  const tabs = (denied !== undefined || !fullScreen) && !keyboard
  return (
    <div className={tabs ? `${styles.frame} ${styles.withTabs}` : styles.frame}>
      <Sidebar
        items={navigation.sidebar}
        current={sidebarItem}
        ledgerName={ledgerName}
        quickEntry={quickEntry}
        quickEntryInPane={quickEntryInPane}
        onLogout={onLogout}
        bottom={sidebarBottom}
      />
      <div className={styles.screen}>
        <LedgerNameContext value={ledgerName}>
          <ShellContext value={{ band, syncStatus }}>
            {denied && (
              <DenialShownContext
                value={{
                  denial: denied.denial,
                  onBack: denied.onBack,
                  afterSwitch: itemScreen ? (currentTab?.to ?? '/home') : pathname + search,
                }}
              >
                <accessDenied.Screen />
              </DenialShownContext>
            )}
            {/* 가린 동안은 효과를 걷어 떠날 때 묻기, Esc 같은 것이 보이지 않는 화면에서 돌지 않는다 */}
            {!denied?.blocked && (
              <Activity mode={denied ? 'hidden' : 'visible'}>
                <Outlet />
              </Activity>
            )}
          </ShellContext>
        </LedgerNameContext>
      </div>
      {tabs && <TabBar tabs={navigation.tabs} current={currentTab} quickEntry={quickEntry} />}
    </div>
  )
}
