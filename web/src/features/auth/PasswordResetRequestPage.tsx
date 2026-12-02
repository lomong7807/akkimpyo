import { useEffect, useState, type SubmitEvent } from 'react'
import { ApiError } from '../../api/apiError'
import { Button } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import { keepFocusInField } from '../../components/keepFocusInField'
import layout from '../../components/layout.module.css'
import Notice from '../../components/Notice'
import RetryMessage from '../../components/RetryMessage'
import { TitleBar } from '../../components/Screen'
import { TextField } from '../../components/TextField'
import { useFormFields } from '../../components/useFormFields'
import { failureTextOf, isConnectionLost, offlineReasonOf, SEND_MAIL } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { emailError, invalidEmail } from './email'
import own from './PasswordResetRequestPage.module.css'
// 가입(A-03)과 같은 배치다: 휴대폰은 버튼을 맨 아래에 고정하고 넓은 화면은 가운데 400px
import styles from './SignupPage.module.css'

/** 보낸 뒤 다시 보낼 수 있을 때까지. 서버는 거부하지 않고 화면이 센다(ledger #102) */
const WAIT_SECONDS = 60

const waitText = (seconds: number) => `${seconds}초 뒤에 다시 보낼 수 있어요`

interface PasswordResetRequestPageProps {
  requestMail: (email: string) => Promise<void>
  /** 로그인 화면에서 넘어온 이메일. 없으면 빈 글자다. */
  initialEmail: string
}

/**
 * A-05 비밀번호 재설정 요청(F-012). 보내면 가입 여부와 상관없이 같은 안내를 보이고 60초 동안 다시 보낼 수 없다.
 * 남은 초는 버튼 위 한 줄에만 두고 버튼 글자는 그대로다. 화면 읽기에는 기다림의 처음과 끝만 알린다(designer #508).
 */
export default function PasswordResetRequestPage({ requestMail, initialEmail }: PasswordResetRequestPageProps) {
  const online = useConnection() === 'online'
  const { values, fieldProps, checkAll, reject } = useFormFields({
    fields: ['email'],
    initialValues: { email: initialEmail },
    validate: validateEmail,
  })
  const [pending, setPending] = useState(false)
  const [sender, setSender] = useState<'send' | 'retry'>('send')
  // 보낸 횟수. 안내를 새로 그려 다시 보낼 때마다 다시 읽히게 한다
  const [sent, setSent] = useState(0)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()

  // 한 버튼 위에는 한 줄만. 연결이 끊기면 안내 줄이 앞선 실패 문구를 대신한다(가입과 같다)
  if (!online && failure && !failure.lost) setFailure(undefined)

  // 남은 초를 1초마다 줄인다
  useEffect(() => {
    if (secondsLeft === 0) return
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000)
    return () => clearTimeout(timer)
  }, [secondsLeft])

  async function submit(from: 'send' | 'retry' = 'send') {
    if (pending || secondsLeft > 0 || !online) return
    if (!checkAll()) {
      setFailure(undefined)
      return
    }
    setSender(from)
    setPending(true)
    try {
      await requestMail(values.email)
      setFailure(undefined)
      setSent((count) => count + 1)
      setSecondsLeft(WAIT_SECONDS)
    } catch (error) {
      const rejected = isRejectedEmail(error)
      if (rejected) reject({ email: invalidEmail })
      setFailure((last) =>
        rejected
          ? undefined
          : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, SEND_MAIL), lost: isConnectionLost(error) },
      )
    } finally {
      setPending(false)
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    void submit()
  }

  // 남은 초의 줄은 알리지 않고, 시작할 때와 다시 보낼 수 있게 됐을 때만 알린다
  const spoken = secondsLeft > 0 ? waitText(WAIT_SECONDS) : sent > 0 && online ? '재설정 메일을 다시 보낼 수 있어요' : ''

  return (
    <div className={styles.page} onMouseDown={keepFocusInField}>
      <TitleBar title="비밀번호 재설정" parent="/login" />
      <main>
        <form className={styles.form} noValidate onSubmit={handleSubmit}>
          <div className={`${layout.contentWidth} ${styles.fields}`}>
            <TextField
              {...fieldProps('email')}
              readOnly={pending}
              label="이메일"
              help="가입한 이메일을 적어 주세요. 비밀번호를 새로 정하는 링크를 보내 드려요."
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="name@example.com"
              autoFocus
            />
          </div>
          <div className={`${layout.contentWidth} ${styles.bottom}`}>
            {sent > 0 && failure === undefined && (
              <Notice key={sent} detail="링크는 30분 동안 쓸 수 있어요.">
                가입된 이메일이면 재설정 메일을 보냈어요.
              </Notice>
            )}
            {failure !== undefined ? (
              <RetryMessage
                failures={failure.count}
                onRetry={() => void submit('retry')}
                busy={pending && sender === 'retry'}
                disabled={(pending && sender === 'send') || !online}
                autoFocus
              >
                {failure.text}
              </RetryMessage>
            ) : secondsLeft > 0 ? (
              <DisabledReason announce={false}>{waitText(secondsLeft)}</DisabledReason>
            ) : (
              !online && <DisabledReason>{offlineReasonOf(SEND_MAIL)}</DisabledReason>
            )}
            <Button
              kind="primary"
              type="submit"
              busy={pending && sender === 'send'}
              disabled={secondsLeft > 0 || !online || (pending && sender === 'retry')}
            >
              재설정 메일 보내기
            </Button>
            <p role="status" className={own.spoken}>
              {spoken}
            </p>
          </div>
        </form>
      </main>
    </div>
  )
}

function validateEmail({ email }: { email: string }) {
  return { email: emailError(email) }
}

/** 서버가 이메일 형식을 거부했다. 그 밖의 400은 서버 오류와 같이 알린다 */
function isRejectedEmail(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code === 'VALIDATION_FAILED' &&
    error.fieldErrors.some(({ field }) => field === 'email')
  )
}
