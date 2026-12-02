import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../../api/apiError'
import { Button } from '../../components/Button'
import RetryMessage from '../../components/RetryMessage'
import { MainScreen } from '../../components/Screen'
import ScreenMessage from '../../components/ScreenMessage'
import { useGoBack } from '../../components/useGoBack'
import type { Denial } from './denial'

interface AccessDeniedProps {
  denial: Denial
  /** 장부를 바꾼 뒤 갈 곳. 장부 단위 화면이면 그 화면, 항목 화면이면 지금 탭의 첫 화면이다(N-02 (2), 0.1 장부 전환 규칙) */
  afterSwitch: string
  /** "돌아가기"가 이전 화면을 적던 그대로 다시 보인다. 없으면 이전 기록으로 가고, 기록이 없으면 홈으로 간다 */
  onBack?: () => void
}

/** N-02 접근 권한 없음(F-906). 공통 틀 안에서 지금 화면 대신 보인다 */
export default function AccessDenied({ denial, afterSwitch, onBack }: AccessDeniedProps) {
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

/** (1), (2). 내 정보를 다시 받아 볼 수 없게 된 장부를 빼고 남은 장부로 간다 */
function LedgerDenied({ afterSwitch }: { afterSwitch: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ text: string; count: number }>()
  async function moveToOtherLedger() {
    setBusy(true)
    try {
      await queryClient.refetchQueries({ queryKey: ['me'] }, { throwOnError: true })
      // 주소가 바뀌면 공통 틀이 이 안내를 걷는다
      void navigate(afterSwitch, { replace: true })
    } catch (error) {
      setFailure({ text: failureText(error), count: (failure?.count ?? 0) + 1 })
      setBusy(false)
    }
  }
  return (
    <ScreenMessage title="이 장부를 볼 수 없어요." description="장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.">
      {failure && (
        <RetryMessage onRetry={() => void moveToOtherLedger()} busy={busy} failures={failure.count} autoFocus>
          {failure.text}
        </RetryMessage>
      )}
      <Button kind="primary" busy={busy && !failure} disabled={busy} onClick={() => void moveToOtherLedger()}>
        다른 장부로 가기
      </Button>
    </ScreenMessage>
  )
}

function failureText(error: unknown): string {
  return error instanceof ApiError && error.kind === 'connection'
    ? '연결이 끊겨 다른 장부로 가지 못했어요. 연결되면 다시 시도해 주세요.'
    : '문제가 생겨 다른 장부로 가지 못했어요. 잠시 후 다시 시도해 주세요.'
}
