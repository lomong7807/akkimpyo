import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react'
import BottomSheet from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import Checkbox from '../../components/Checkbox'
import DisabledReason from '../../components/DisabledReason'
import ErrorMessage from '../../components/ErrorMessage'
import { keepFocusInField } from '../../components/keepFocusInField'
import layout from '../../components/layout.module.css'
import RetryMessage from '../../components/RetryMessage'
import { TitleBar } from '../../components/Screen'
import { PasswordField, TextField } from '../../components/TextField'
import { useFormFields } from '../../components/useFormFields'
import { failureTextOf, isConnectionLost, offlineReasonOf, SIGN_UP } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import LegalDocumentBody from '../legal/LegalDocumentBody'
import { privacyDocument, termsDocument, type LegalDocument } from '../legal/legalDocuments'
import AuthLink from './AuthLink'
import {
  DISPLAY_NAME_MAX,
  displayNameLength,
  passwordRule,
  signupFields,
  toNewAccount,
  validateSignup,
  type Consents,
} from './signupForm'
import { consentMessages, rejectionOf, type ConsentRejection } from './signupRejection'
import { useSignup, type SignUp } from './useSignup'
import styles from './SignupPage.module.css'

const NONE_AGREED: Consents = { terms: false, privacy: false, age: false }

interface SignupPageProps {
  signUp: SignUp
  /** 가입했고 이 화면을 아직 떠나지 않았다 */
  onSignedUp: () => void
  /** 로그인 화면에서 넘어온 이메일. 없으면 빈 글자다. */
  initialEmail: string
}

/**
 * A-03 가입. 연결이 없으면 가입 버튼을 비활성으로 두고 바로 위에 "연결되면 가입할 수 있어요"를 보인다(공통 틀이 없어 띠가 없는
 * 화면, 00-common 4.3). 요청 중에 끊기면 그 줄 대신 "연결이 끊겨 가입하지 못했어요."와 "다시 시도"(연결이 없는 동안 비활성)다.
 * 필수 세 확인란(약관 둘, 만 14세 이상 #663)을 켜기 전에도 가입은 비활성이고 그 까닭 줄을 보인다(F-004, 00-common 4.4).
 * 버튼 위에는 한 줄만 둔다.
 */
export default function SignupPage({ signUp, onSignedUp, initialEmail }: SignupPageProps) {
  const signup = useSignup(signUp)
  const online = useConnection() === 'online'
  const { values, fieldProps, check, checkAll, reject } = useFormFields({
    fields: signupFields,
    initialValues: { email: initialEmail, password: '', passwordConfirm: '', displayName: '' },
    validate: validateSignup,
  })
  // 가입 위의 실패 문구. 다시 보내는 동안에도 남기고, 실패마다 count를 올려 새로 그려 다시 읽히게 한다. 없으면 없다
  const [failure, setFailure] = useState<{ count: number; text: string; lost: boolean }>()
  // 보내는 동안 도는 표시를 둘 버튼. 누른 버튼만 돌고 다른 버튼은 누를 수 없다(00-common 4.5, designer 규칙 #102)
  const [sender, setSender] = useState<Sender>('signup')
  const [consents, setConsents] = useState<Consents>(NONE_AGREED)
  const [consentRejection, setConsentRejection] = useState<ConsentRejection>()
  // "보기"로 연 문서. 닫는 동안에도 내용을 그대로 두도록 연 문서를 남긴다
  const [reading, setReading] = useState<{ document: LegalDocument; open: boolean }>()
  const consentGroup = useRef<HTMLDivElement>(null)
  const consentErrorId = useId()

  const busy = signup.isPending || signup.isSuccess
  const agreed = consents.terms && consents.privacy && consents.age
  // 연결이 끊기면 안내 줄이 앞선 실패 문구를 대신하고 다시 연결돼도 되살리지 않는다. 한 버튼 위에는 한 줄만(designer #238)
  if (!online && failure && !failure.lost) setFailure(undefined)

  function leavePassword() {
    check('password')
    // 확인 칸을 쓴 뒤에 비밀번호를 고쳤을 수 있다
    if (values.passwordConfirm !== '') check('passwordConfirm')
  }

  function changeConsents(next: Consents) {
    // 보내는 동안에는 보내는 값을 바꾸지 않는다(칸은 읽기 전용이다)
    if (busy) return
    setConsents(next)
    // 버전이 다르면 다시 동의해도 소용없으므로 새로고침 문구는 남긴다
    if (consentRejection === 'required') setConsentRejection(undefined)
    // 동의를 끄면 그 까닭 줄이 앞선 실패 문구를 대신한다. 한 버튼 위에는 한 줄만(00-common 4.3)
    if (!next.terms || !next.privacy || !next.age) setFailure(undefined)
  }

  function submit(from: Sender = 'signup') {
    // 엔터로 보내는 길도 막는다(버튼은 누를 수 없게만 둔다)
    if (busy || !online || !agreed) return
    if (!checkAll()) {
      signup.reset()
      setFailure(undefined)
      return
    }
    setSender(from)
    signup.mutate(toNewAccount(values, consents), { onSuccess: onSignedUp, onError: showFailure })
  }

  function showFailure(error: Error) {
    const rejected = rejectionOf(error)
    if (rejected) {
      reject(rejected.fields)
      setConsentRejection(rejected.consent)
      // 바뀐 문서에 다시 동의하게 약관 둘을 끈다(frontend 결정 #102). 만 14세 이상 확인은 문서가 아니라 그대로 둔다(#663)
      if (rejected.consent === 'changed') setConsents((last) => ({ ...last, terms: false, privacy: false }))
      // 위에서부터 첫 오류로 초점을 옮긴다. 묶음은 칸들 아래에 있다
      if (rejected.consent && Object.keys(rejected.fields).length === 0) consentGroup.current?.querySelector('input')?.focus()
    }
    setFailure((last) =>
      rejected
        ? undefined
        : { count: (last?.count ?? 0) + 1, text: failureTextOf(error, SIGN_UP), lost: isConnectionLost(error) },
    )
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    submit()
  }

  return (
    <div className={styles.page} onMouseDown={keepFocusInField}>
      <TitleBar title="가입" parent="/login" />
      <main>
        <form className={styles.form} noValidate onSubmit={handleSubmit}>
          <div className={`${layout.contentWidth} ${styles.fields}`}>
            <TextField
              {...fieldProps('email')}
              readOnly={busy}
              label="이메일"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="name@example.com"
              autoFocus={initialEmail === ''}
            />
            <PasswordField
              {...fieldProps('password')}
              onBlur={leavePassword}
              readOnly={busy}
              label="비밀번호"
              help={passwordRule}
              autoComplete="new-password"
              autoFocus={initialEmail !== ''}
            />
            <PasswordField
              {...fieldProps('passwordConfirm')}
              readOnly={busy}
              label="비밀번호 확인"
              autoComplete="new-password"
            />
            <TextField
              {...fieldProps('displayName')}
              readOnly={busy}
              label="표시 이름"
              help="장부를 함께 쓰는 사람에게 보여요"
              count={{ current: displayNameLength(values.displayName), max: DISPLAY_NAME_MAX }}
              autoCorrect="off"
              spellCheck={false}
            />
            <div className={styles.consent}>
              <div
                ref={consentGroup}
                role="group"
                aria-label="약관 동의"
                aria-describedby={consentRejection && consentErrorId}
              >
                <Checkbox
                  label="모두 동의"
                  checked={agreed}
                  onChange={() => changeConsents({ terms: !agreed, privacy: !agreed, age: !agreed })}
                />
                <Checkbox
                  label="이용약관 동의 (필수)"
                  checked={consents.terms}
                  onChange={() => changeConsents({ ...consents, terms: !consents.terms })}
                  trailing={<ViewButton document={termsDocument} onView={setReading} />}
                />
                <Checkbox
                  label="개인정보 처리방침 동의 (필수)"
                  checked={consents.privacy}
                  onChange={() => changeConsents({ ...consents, privacy: !consents.privacy })}
                  trailing={<ViewButton document={privacyDocument} onView={setReading} />}
                />
                {/* 생년월일은 받지 않는다. 확인만 하고 서버로 보내지 않는다(owner 결정 #102, #663) */}
                <Checkbox
                  label="만 14세 이상입니다 (필수)"
                  checked={consents.age}
                  onChange={() => changeConsents({ ...consents, age: !consents.age })}
                />
              </div>
              {consentRejection && <ErrorMessage id={consentErrorId}>{consentMessages[consentRejection]}</ErrorMessage>}
            </div>
          </div>
          <div className={`${layout.contentWidth} ${styles.bottom}`}>
            {/* 실패할 때마다 초점을 "다시 시도"로 옮겨 화면 키보드를 내린다 */}
            {failure !== undefined && (
              <RetryMessage
                failures={failure.count}
                onRetry={() => submit('retry')}
                busy={busy && sender === 'retry'}
                disabled={(busy && sender === 'signup') || !online}
                autoFocus
              >
                {failure.text}
              </RetryMessage>
            )}
            {/* 한 버튼 위에는 한 줄만 둔다. 실패 문구가 있으면 덧붙이지 않고, 연결 없음이 동의보다 앞선다(00-common 4.3·4.4) */}
            {failure === undefined && !online && <DisabledReason>{offlineReasonOf(SIGN_UP)}</DisabledReason>}
            {failure === undefined && online && !agreed && (
              <DisabledReason>필수 항목에 모두 동의하면 가입할 수 있어요</DisabledReason>
            )}
            <Button
              kind="primary"
              type="submit"
              busy={busy && sender === 'signup'}
              disabled={(busy && sender === 'retry') || !online || !agreed}
            >
              가입
            </Button>
            <AuthLink question="이미 계정이 있나요?" to="/login" email={values.email}>
              로그인
            </AuthLink>
          </div>
        </form>
      </main>
      <BottomSheet
        open={reading?.open ?? false}
        size="full"
        title={reading?.document.title ?? ''}
        titleFocusable
        onClose={() => setReading((last) => last && { ...last, open: false })}
      >
        {reading && <SheetDocument document={reading.document} open={reading.open} />}
      </BottomSheet>
    </div>
  )
}

/**
 * 시트 안의 문서. 열리면 시트 제목(h2)에 초점을 줘 문서를 처음부터 읽게 한다(00-common 5.4). 브라우저는 모달을 열 때 첫 버튼(X)에
 * 초점을 준다
 */
function SheetDocument({ document: legal, open }: { document: LegalDocument; open: boolean }) {
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const dialog = body.current?.closest('dialog')
    const title = dialog && document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')
    title?.focus()
  }, [legal, open])
  return (
    <div ref={body}>
      <LegalDocumentBody document={legal} headingLevel={3} />
    </div>
  )
}

/**
 * 필수 줄 오른쪽의 "보기". 문서를 긴 글 시트로 연다(A-03 (6)). 화면 이동이라 연결이 없어도 눌린다. 누르는 동안 초점은 칸에 남으므로
 * (keepFocusInField) 열기 전에 이 버튼으로 옮긴다. 그래야 시트가 닫히면 브라우저가 이 버튼으로 초점을 돌린다(00-common 5.4)
 */
function ViewButton({ document, onView }: { document: LegalDocument; onView: (reading: { document: LegalDocument; open: true }) => void }) {
  return (
    <Button
      kind="text"
      aria-label={`${document.title} 보기`}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onView({ document, open: true })
      }}
    >
      보기
    </Button>
  )
}

/** 가입 버튼, 또는 실패 문구의 "다시 시도" */
type Sender = 'signup' | 'retry'
