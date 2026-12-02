import { ApiError } from '../../api/apiError'
import { hasUnusableCharacter, lengthOf, normalizeName } from '../../lib/visibleText'

/* 장부 이름(L-02 (1), P-302). 서버와 같이 앞뒤 공백을 지우고 코드포인트로 센다. 거부된 칸의 code도 이 파일에만 있다 */

export const LEDGER_NAME_MAX = 30

const messages: Record<string, string> = {
  REQUIRED: '장부 이름을 입력해 주세요',
  TOO_LONG: `${LEDGER_NAME_MAX}자까지 쓸 수 있어요`,
  // 계좌·이벤트 이름과 같은 문구다
  INVALID_FORMAT: '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.',
}

/** 칸의 오류 문구. 맞으면 없다 */
export function ledgerNameError(value: string): string | undefined {
  const name = normalizeName(value)
  if (name === '') return messages.REQUIRED
  if (hasUnusableCharacter(name)) return messages.INVALID_FORMAT
  return lengthOf(name) > LEDGER_NAME_MAX ? messages.TOO_LONG : undefined
}

/** 서버가 이름을 거부한 문구. 아는 code가 아니면 없다 */
export function rejectedLedgerName(error: Error): string | undefined {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_FAILED') return undefined
  const code = error.fieldErrors.find(({ field }) => field === 'name')?.code
  return code === undefined ? undefined : messages[code]
}
