import { useState } from 'react'
import { logout, sessionUserId } from '../api/session'
import type ConfirmDialog from '../components/ConfirmDialog'
import { countPending } from '../device/pendingQueue'

/**
 * 확인 창의 코드. 보내지 않은 입력이 있을 때만 띄우므로 첫 화면 JS에 두지 않고 따로 싣는다(#252 기준값).
 * 공통 틀이 한가할 때 미리 받는다(LedgerLayout의 preloadWhenIdle). 받지 못해도 알리지 않고, 누를 때 다시 받는다.
 */
function loadDialog() {
  return import('../components/ConfirmDialog')
}

export const logoutDialogPreload = { preload: () => void loadDialog().catch(() => {}) }

/**
 * 로그아웃(F-016, M-02 (5)). 이 기기에 보내지 않은 입력(대기와 보낼 수 없음)이 있으면 먼저 확인 창을 띄운다. 없으면 확인 없이
 * 로그아웃한다. 연결이 없어도 된다(작성자 판단 55). 로그아웃은 그 계정의 사본, 대기열, 쓰던 값을 지운다(api/session).
 * 건수를 읽지 못하면(저장소를 쓸 수 없음) 지울 것도 없으므로 확인 없이 로그아웃한다.
 * 확인 창 코드를 받지 못하면 보내지 않은 입력을 지우지 않도록 로그아웃하지 않는다. 다시 누르면 다시 받는다.
 * 자리는 1A와 같은 더보기 맨 아래 줄과 사이드바 맨 아래다(#81). 둘이 이 훅을 쓴다.
 */
export function useLogout() {
  const [asking, setAsking] = useState(false)
  // 닫히는 움직임 동안에도 같은 건수를 보이게 남긴다
  const [count, setCount] = useState(0)
  // 확인 창은 처음 물을 때 코드를 받아 붙이고 그 뒤로는 닫히는 움직임을 위해 남긴다. 묻지 않는 동안 공통 틀에 창을 붙이지 않는다
  const [Dialog, setDialog] = useState<typeof ConfirmDialog>()

  async function onLogout() {
    const user = sessionUserId()
    const pending = user === undefined ? 0 : await countPending(user).then(
      ({ waiting, rejected }) => waiting + rejected,
      () => 0,
    )
    if (pending === 0) {
      logout()
      return
    }
    let loaded: typeof ConfirmDialog
    try {
      loaded = (await loadDialog()).default
    } catch {
      return
    }
    setDialog(() => loaded)
    setCount(pending)
    setAsking(true)
  }

  const dialog = Dialog && (
    <Dialog
      open={asking}
      title="로그아웃할까요?"
      description={`보내지 않은 입력 ${count}건이 이 기기에서 사라져요`}
      closeLabel="닫기"
      actionLabel="로그아웃"
      onClose={() => setAsking(false)}
      onAction={() => {
        setAsking(false)
        logout()
      }}
    />
  )

  return { onLogout: () => void onLogout(), dialog }
}
