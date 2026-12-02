import { useQueryClient } from '@tanstack/react-query'
import { use, useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../../api/apiError'
import { sessionUserId } from '../../api/session'
import { Button } from '../../components/Button'
import RetryMessage from '../../components/RetryMessage'
import { MainScreen } from '../../components/Screen'
import ScreenMessage from '../../components/ScreenMessage'
import { useGoBack } from '../../components/useGoBack'
import { useConnection } from '../connection/useConnection'
import { switchLedger } from '../ledgers/switchLedger'
import { chosenKey, pickLedger } from '../me/chosenLedger'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { deviceKey } from '../me/deviceKey'
import type { Me } from '../me/me'
import { DenialShownContext } from './denial'

/** N-02 접근 권한 없음(F-906). 공통 틀 안에서 지금 화면 대신 보인다. 보일 것은 공통 틀이 DenialShownContext로 준다 */
export default function AccessDenied() {
  const { denial, afterSwitch, onBack } = use(DenialShownContext)
  return (
    <MainScreen>
      {denial === 'ledger' ? <LedgerDenied afterSwitch={afterSwitch} /> : <ActionDenied onBack={onBack} />}
    </MainScreen>
  )
}

/** (3), (4). 이전 화면은 새 권한으로 다시 그려져 권한 없는 버튼이 숨는다 */
function ActionDenied({ onBack }: { onBack?: () => void }) {
  const goBack = useGoBack('/home')
  return (
    <ScreenMessage
      title="이 동작을 할 권한이 없어요."
      description="권한이 바뀌었을 수 있어요. 필요하면 장부 소유자에게 요청해 주세요."
    >
      <Button kind="primary" onClick={onBack ?? goBack}>
        돌아가기
      </Button>
    </ScreenMessage>
  )
}

/**
 * (1), (2). 내 정보를 다시 받아 볼 수 없게 된 장부를 뺀 장부 가운데 이 기기에서 마지막으로 고른 것, 없으면 가장 먼저 속한
 * 장부로 간다(판단 65). 연결이 없거나 받다 끊기면 기기에 있는 내 정보의 다른 장부로 간다. 그것도 없으면 연결이 없는 동안 누를 수 없다.
 */
function LedgerDenied({ afterSwitch }: { afterSwitch: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const current = useCurrentLedger()
  const online = useConnection() === 'online'
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ text: string; count: number }>()
  const user = sessionUserId()
  function otherLedger() {
    const me = queryClient.getQueryData<Me>(['me']) ?? queryClient.getQueryData<Me>(deviceKey(user, 'me'))
    const others = me?.ledgers.filter(({ id }) => id !== current.id) ?? []
    return pickLedger(others, queryClient.getQueryData<string[]>(chosenKey(user)) ?? [])
  }
  async function moveToOtherLedger() {
    setBusy(true)
    try {
      if (online) await queryClient.refetchQueries({ queryKey: ['me'] }, { throwOnError: true })
    } catch (error) {
      if (!(isConnection(error) && otherLedger())) {
        setFailure({ text: failureText(error), count: (failure?.count ?? 0) + 1 })
        setBusy(false)
        return
      }
    }
    const other = otherLedger()
    if (other && user !== undefined) switchLedger(queryClient, user, other.id)
    // 주소가 바뀌면 공통 틀이 이 안내를 걷는다
    void navigate(afterSwitch, { replace: true })
  }
  return (
    <ScreenMessage title="이 장부를 볼 수 없어요." description="장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.">
      {failure && (
        <RetryMessage
          onRetry={() => void moveToOtherLedger()}
          busy={busy}
          disabled={!online}
          failures={failure.count}
          autoFocus
        >
          {failure.text}
        </RetryMessage>
      )}
      <Button
        kind="primary"
        busy={busy && !failure}
        disabled={busy || (!online && !otherLedger())}
        onClick={() => void moveToOtherLedger()}
      >
        다른 장부로 가기
      </Button>
    </ScreenMessage>
  )
}

function isConnection(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'connection'
}

function failureText(error: unknown): string {
  return isConnection(error)
    ? '연결이 끊겨 다른 장부로 가지 못했어요. 연결되면 다시 시도해 주세요.'
    : '문제가 생겨 다른 장부로 가지 못했어요. 잠시 후 다시 시도해 주세요.'
}
