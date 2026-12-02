import { useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import ScreenMessage from '../../components/ScreenMessage'

/**
 * 지금 장부가 아닌 이 장부를 볼 수 없게 됐다. 그 화면(L-04, L-05) 안에 둔다. N-02 (1)(2)와 같은 문구이고 버튼만 장부 목록으로
 * 간다(designer #102, #711). 누른 버튼과 창이 함께 없어지므로 뜨면 초점을 안내 제목으로 옮긴다(designer #721)
 */
export default function LedgerGone() {
  const navigate = useNavigate()
  return (
    <ScreenMessage headingLevel={2} headingRef={focusElement} title="이 장부를 볼 수 없어요." description="장부에서 나갔거나 내보내졌거나, 장부가 삭제됐어요.">
      <Button kind="primary" onClick={() => void navigate('/ledgers', { replace: true })}>
        장부 목록으로
      </Button>
    </ScreenMessage>
  )
}

function focusElement(element: HTMLElement | null) {
  element?.focus()
}
