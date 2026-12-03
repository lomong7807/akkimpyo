import { use, useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { BlockScreenContext, DenialContext, type BlockedScreen, type DenialStore } from '../features/access/denial'
import ConnectionBand from '../features/connection/ConnectionBand'
import { watchConnectionBand } from '../features/connection/bandState'
import { oneLinePreload } from '../features/home/oneLineLoader'
import { useCurrentLedger } from '../features/me/CurrentLedgerContext'
import { canEdit } from '../features/me/me'
import SidebarSync from '../features/sync/SidebarSync'
import SyncStatus from '../features/sync/SyncStatus'
import AppLayout from './AppLayout'
import { navigation } from './navigation'
import { preloadWhenIdle } from './preloadWhenIdle'
import { transactionListScreen, transactionNewScreen } from './screens'
import { logoutDialogPreload, useLogout } from './useLogout'
import { useScreenHandle } from './useScreenHandle'

/**
 * 현재 장부의 이름, 연결 없음 띠, 동기화 상태 표시(#235)를 보이는 공통 틀. 처음 그린 뒤 한가할 때 하단 탭에서 바로 가는 내역과 거래 입력(쓸 수 있을 때)의 코드를
 * 미리 받는다(#251). 쓸 수 있으면 홈의 한 줄 입력의 해석기와 결과 확인(D-05) 조각도 받는다(#233). 로그아웃 확인 창의 코드도 받는다.
 */
export default function LedgerLayout() {
  const ledger = useCurrentLedger()
  const canWrite = canEdit(ledger)
  const { onLogout, dialog } = useLogout()
  useEffect(
    () =>
      preloadWhenIdle(
        canWrite
          ? [transactionListScreen, transactionNewScreen, oneLinePreload, logoutDialogPreload]
          : [transactionListScreen, logoutDialogPreload],
      ),
    [canWrite],
  )
  // 연결 없음 띠의 2초는 화면을 옮겨도 이어서 센다(#235)
  useEffect(watchConnectionBand, [])
  const [blockedAt, block] = useState<BlockedScreen>()
  const denied = useDenied(canWrite, blockedAt)
  return (
    <>
      <BlockScreenContext value={block}>
        <AppLayout
          navigation={navigation}
          ledgerName={ledger.name}
          canWrite={canWrite}
          onLogout={onLogout}
          shell={SHELL}
          denied={denied}
        />
      </BlockScreenContext>
      {dialog}
    </>
  )
}

/**
 * 지금 화면 대신 보일 접근 권한 없음(N-02). 서버가 거부한 것과, 보기 전용이 주소로 연 입력 화면이다.
 * 서버가 거부한 것은 다른 화면으로 가면 걷는다. 동작이 거부된 화면을 아직 쓸 수 있으면 "돌아가기"가 그 화면을 다시 보인다.
 * 연 뒤에야 막을지 아는 화면은 그 주소(`blockedAt`) 동안 editOnly처럼 막고, `always`면 쓸 수 있어도 막는다(BlockScreenContext).
 */
function useDenied(canWrite: boolean, blockedAt?: BlockedScreen) {
  const denials = use(DenialContext) ?? NO_DENIALS
  const stored = useSyncExternalStore(denials.subscribe, denials.get)
  const { key } = useLocation()
  useEffect(() => () => denials.set(undefined), [key, denials])
  const editOnly = useScreenHandle().editOnly === true
  const at = blockedAt?.key === key ? blockedAt : undefined
  const blocked = ((editOnly || at) && !canWrite) || at?.always === true
  const denial = stored ?? (blocked ? 'action' : undefined)
  if (!denial) return undefined
  const onBack = stored === 'action' && !blocked ? () => denials.set(undefined) : undefined
  return { denial, onBack, blocked }
}

const NO_DENIALS: DenialStore = { get: () => undefined, set: () => {}, subscribe: () => () => {} }

/** 화면의 상단 바·머리에 넣는 것과 사이드바 맨 아래 묶음(00-common 6.1, 6.5). 모두 스스로 상태를 읽는다 */
const SHELL = { band: <ConnectionBand />, syncStatus: <SyncStatus />, sidebarBottom: <SidebarSync /> }
