import { useEffect, useState, type ReactNode, type SubmitEvent } from 'react'
import { ApiError } from '../../api/apiError'
import { connection, onConnectionChange } from '../../api/connection'
import { Button, ButtonLink } from '../../components/Button'
import DisabledReason from '../../components/DisabledReason'
import { FieldSkeleton } from '../../components/FieldsSkeleton'
import { keepFocusInField } from '../../components/keepFocusInField'
import layout from '../../components/layout.module.css'
import RetryMessage from '../../components/RetryMessage'
import { LoadingStatus, SkeletonSpace } from '../../components/Skeleton'
import { PasswordField } from '../../components/TextField'
import { useFormFields } from '../../components/useFormFields'
import { useLoadingMessage } from '../../components/useLoadingMessage'
import { CHANGE_PASSWORD, failureTextOf, isConnectionLost, offlineReasonOf } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { newPasswordError, passwordConfirmError, passwordRule, passwordTooLong } from './signupForm'
import styles from './NewPasswordPage.module.css'
import signup from './SignupPage.module.css'

interface NewPasswordPageProps {
  /** 링크에서 읽은 값. 링크에 없었으면 없다. 화면 밖(주소, 저장소, 로그)에 두지 않는다 */
  token: string | undefined
  checkLink: (token: string) => Promise<void>
  changePassword: (token: string, newPassword: string) => Promise<void>
}

/** 확인하는 중, 쓸 수 있음(입력), 쓸 수 없음, 확인하지 못함, 바꿈 */
type LinkState = 'checking' | 'usable' | 'unusable' | 'failed' | 'changed'

/**
 * A-06 새 비밀번호 설정(F-013). 메일 링크로 열어 상단 바가 없다. 열면 링크를 확인하고, 쓸 수 있으면 새 비밀번호를 받는다.
 * 쓸 수 없는 링크(409)는 확인할 때든 바꿀 때든 같은 안내다. 결과로 바뀌면 결과 문구로 초점을 옮긴다(designer #508).
 */
export default function NewPasswordPage({ token, checkLink, changePassword }: NewPasswordPageProps) {
  const online = useConnection() === 'online'
  const [link, setLink] = useState<LinkState>(() =>
    token === undefined ? 'unusable' : connection() === 'offline' ? 'failed' : 'checking',
  )

  useEffect(() => {
    if (link !== 'checking' || token === undefined) return
    let current = true
    checkLink(token).then(
      () => current && setLink('usable'),
      (error: unknown) => current && setLink(isUnusable(error) ? 'unusable' : 'failed'),
    )
    return () => {
      current = false
    }
  }, [link, token, checkLink])

  // 연결이 없어 확인하지 못했으면 연결되면 저절로 다시 확인한다
  useEffect(() => {
    if (link !== 'failed') return
    return onConnectionChange((next) => {
      if (next === 'online') setLink('checking')
    })
  }, [link])

  let content: ReactNode
  if (link === 'usable') content = <NewPasswordForm token={token!} changePassword={changePassword} onResult={setLink} />
  else if (link === 'checking') content = <CheckingLink />
  else if (link === 'changed')
    content = (
      <Result action={<ButtonLink kind="primary" to="/login">로그인</ButtonLink>}>
        비밀번호를 바꿨어요. 모든 기기에서 로그아웃됐어요. 새 비밀번호로 다시 로그인해 주세요.
      </Result>
    )
  else if (link === 'unusable')
    content = (
      <Result action={<ButtonLink kind="primary" to="/password-reset">다시 요청</ButtonLink>}>
        이 링크는 쓸 수 없어요. 30분이 지났거나 이미 쓴 링크예요.
      </Result>
    )
  else
    content = (
      <Result
        secondLine={online ? '잠시 후 다시 시도해 주세요.' : '연결되면 자동으로 확인할게요.'}
        action={
          online && (
            <Button kind="primary" onClick={() => setLink('checking')}>
              다시 시도
            </Button>
          )
        }
      >
        링크를 확인하지 못했어요.
      </Result>
    )

  return (
    <div className={styles.page} onMouseDown={keepFocusInField}>
      <main>{content}</main>
    </div>
  )
}

function Title() {
  return <h1 className={styles.title}>새 비밀번호 설정</h1>
}

/** 제목 아래 결과 문구(본문 글자)와 내용 폭 전체의 주 버튼. 휴대폰에서도 버튼을 고정하지 않는다(designer #508) */
function Result({ children, secondLine, action }: { children: string; secondLine?: string; action: ReactNode }) {
  return (
    <div className={`${layout.contentWidth} ${styles.result}`}>
      <Title />
      <p ref={focusElement} tabIndex={-1} className={styles.message}>
        {children}
        {secondLine && <span className={styles.secondLine}>{secondLine}</span>}
      </p>
      {action}
    </div>
  )
}

function focusElement(element: HTMLElement | null) {
  element?.focus()
}

/** 링크를 확인하는 동안: 두 칸과 버튼 자리의 뼈대. 300ms 뒤에 보이고 알린다 */
function CheckingLink() {
  const message = useLoadingMessage()
  return (
    <div className={styles.form}>
      <div className={`${layout.contentWidth} ${signup.fields}`}>
        <Title />
        <LoadingStatus message={message} />
        <SkeletonSpace shown={message !== undefined}>
          <div className={styles.skeleton}>
            <FieldSkeleton />
            <FieldSkeleton />
          </div>
        </SkeletonSpace>
      </div>
      <div className={`${layout.contentWidth} ${signup.bottom}`}>
        <SkeletonSpace shown={message !== undefined}>
          <div className={styles.buttonSkeleton} />
        </SkeletonSpace>
      </div>
    </div>
  )
}

interface NewPasswordFormProps {
  token: string
  changePassword: NewPasswordPageProps['changePassword']
  onResult: (result: 'changed' | 'unusable') => void
}

function NewPasswordForm({ token, changePassword, onResult }: NewPasswordFormProps) {
  const online = useConnection() === 'online'
  const { values, fieldProps, check, checkAll, reject } = useFormFields({
    fields: ['password', 'passwordConfirm'],
    initialValues: { password: '', passwordConfirm: '' },
    validate: validateNewPassword,
  })
  const [pending, setPending] = useState(false)
  const [sender, setSender] = useState<'change' | 'retry'>('change')
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()

  // 한 버튼 위에는 한 줄만. 연결이 끊기면 안내 줄이 앞선 실패 문구를 대신한다(가입과 같다)
  if (!online && failure && !failure.lost) setFailure(undefined)

  function leavePassword() {
    check('password')
    if (values.passwordConfirm !== '') check('passwordConfirm')
  }

  async function submit(from: 'change' | 'retry' = 'change') {
    if (pending || !online) return
    if (!checkAll()) {
      setFailure(undefined)
      return
    }
    setSender(from)
    setPending(true)
    try {
      // 쓴 그대로 보낸다. 맞추는 것은 서버다(가입과 같다)
      await changePassword(token, values.password)
      onResult('changed')
    } catch (error) {
      if (isUnusable(error)) return onResult('unusable')
      const rejected = rejectedNewPassword(error)
      if (rejected) reject({ password: rejected })
      setFailure((last) =>
        rejected
          ? undefined
          : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, CHANGE_PASSWORD), lost: isConnectionLost(error) },
      )
    } finally {
      setPending(false)
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    void submit()
  }

  return (
    <form className={styles.form} noValidate onSubmit={handleSubmit}>
      <div className={`${layout.contentWidth} ${signup.fields}`}>
        <Title />
        <PasswordField
          {...fieldProps('password')}
          onBlur={leavePassword}
          readOnly={pending}
          label="새 비밀번호"
          help={passwordRule}
          autoComplete="new-password"
          autoFocus
        />
        <PasswordField
          {...fieldProps('passwordConfirm')}
          readOnly={pending}
          label="새 비밀번호 확인"
          autoComplete="new-password"
        />
      </div>
      <div className={`${layout.contentWidth} ${signup.bottom}`}>
        {failure !== undefined && (
          <RetryMessage
            failures={failure.count}
            onRetry={() => void submit('retry')}
            busy={pending && sender === 'retry'}
            disabled={(pending && sender === 'change') || !online}
            autoFocus
          >
            {failure.text}
          </RetryMessage>
        )}
        {!online && failure === undefined && <DisabledReason>{offlineReasonOf(CHANGE_PASSWORD)}</DisabledReason>}
        <Button
          kind="primary"
          type="submit"
          busy={pending && sender === 'change'}
          disabled={(pending && sender === 'retry') || !online}
        >
          비밀번호 바꾸기
        </Button>
      </div>
    </form>
  )
}

function validateNewPassword({ password, passwordConfirm }: { password: string; passwordConfirm: string }) {
  return {
    password: newPasswordError(password, '새 비밀번호를 입력해 주세요'),
    passwordConfirm: passwordConfirmError(password, passwordConfirm, '새 비밀번호 확인을 입력해 주세요'),
  }
}

/** 쓸 수 없는 링크(모름, 만료, 이미 씀, 새 링크로 무효)는 모두 409다(서버 #507) */
function isUnusable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409
}

/** 서버가 새 비밀번호를 거부한 문구. 그 밖의 400은 서버 오류와 같이 알린다 */
function rejectedNewPassword(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_FAILED') return undefined
  const rejected = error.fieldErrors.find(({ field }) => field === 'newPassword')
  if (rejected) return rejected.code === 'TOO_LONG' ? passwordTooLong : passwordRule
}
