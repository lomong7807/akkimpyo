import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { ApiError } from '../../api/apiError'
import { sessionUserId } from '../../api/session'
import { Button } from '../../components/Button'
import ConfirmDialog, { type ConfirmFailure } from '../../components/ConfirmDialog'
import FieldsSkeleton, { FieldSkeleton, ValueSkeleton } from '../../components/FieldsSkeleton'
import { SubScreen } from '../../components/Screen'
import { PasswordField } from '../../components/TextField'
import { useFormFields, type FieldErrors } from '../../components/useFormFields'
import { countPending } from '../../device/pendingQueue'
import { formatDate, today } from '../../lib/calendarDate'
import LoadFailureHere from '../connection/LoadFailureHere'
import { failureTextOf, offlineReasonOf, WITHDRAW } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { fetchWithdrawalPreview, requestWithdrawal, type AffectedLedger, type WithdrawalPreview } from './withdrawalApi'
import styles from './Withdrawal.module.css'

/** 탈퇴하면 일어나는 일(화면설계서 M-05 (1)) */
const consequences = [
  '30일 뒤 계정이 영구 삭제돼요',
  '30일 안에 로그인하면 탈퇴가 취소돼요',
  '혼자 쓰는 장부는 함께 삭제돼요',
  '공유 장부에 적은 거래는 남고 이름은 "탈퇴한 사용자"로 보여요',
  '기다리는 동안 내가 만든 초대, 열람 링크, 문자 전송 주소는 쓸 수 없게 멈춰요',
]

const PASSWORD_REQUIRED = '비밀번호를 입력해 주세요'
const PASSWORD_INCORRECT = '비밀번호가 맞지 않아요'

interface WithdrawalPageProps {
  /** 신청이 됐다. 마지막 취소 가능일(lastDay)을 받는다. 기기 데이터를 지우고 로그인으로 가는 일은 app이 한다 */
  onWithdrawn: (lastDay: string) => void
}

/** M-05 회원 탈퇴. 들어올 때 사전 검사(GET /me/withdrawal)로 막을지 신청을 받을지 정한다(#509) */
export default function WithdrawalPage({ onWithdrawn }: WithdrawalPageProps) {
  const query = useQuery({ queryKey: ['withdrawal-preview'], queryFn: fetchWithdrawalPreview })
  return (
    <SubScreen title="회원 탈퇴" parent="/more">
      <div className={styles.page}>{content()}</div>
    </SubScreen>
  )

  function content() {
    if (query.data) {
      return query.data.blockingLedgers.length > 0 ? (
        <Blocked ledgers={query.data.blockingLedgers} />
      ) : (
        <Apply preview={query.data} onStale={() => void query.refetch()} onWithdrawn={onWithdrawn} />
      )
    }
    if (query.isError) {
      return <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
    }
    return (
      <FieldsSkeleton>
        <ValueSkeleton />
        <ValueSkeleton />
        <FieldSkeleton />
      </FieldsSkeleton>
    )
  }
}

/** (5) 다른 구성원이 있는 내 소유 장부가 있어 신청할 수 없다. 줄은 누를 수 없다(designer #509) */
function Blocked({ ledgers }: { ledgers: AffectedLedger[] }) {
  const headingId = useId()
  return (
    <section className={styles.section}>
      <div className={styles.lead}>
        <h2 id={headingId} className={styles.heading}>
          소유권을 넘기거나 장부를 삭제해야 탈퇴할 수 있어요.
        </h2>
        <p className={styles.secondary}>다른 구성원이 있는 장부의 소유자예요.</p>
      </div>
      <ul className={styles.rows} aria-labelledby={headingId}>
        {ledgers.map((ledger) => (
          <li key={ledger.id} className={styles.row}>
            <span className={styles.rowName}>{ledger.name}</span>
            <span className={styles.rowDetail}>{`구성원 ${ledger.memberCount}명`}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function validate({ password }: { password: string }): FieldErrors<'password'> {
  return { password: password === '' ? PASSWORD_REQUIRED : undefined }
}

/** (1)~(4) 안내, 함께 삭제되는 장부, 비밀번호, "탈퇴 신청"과 그 확인 창 */
function Apply({ preview, onStale, onWithdrawn }: { preview: WithdrawalPreview; onStale: () => void } & WithdrawalPageProps) {
  const online = useConnection() === 'online'
  const { values, fieldProps, checkAll, reject } = useFormFields({
    fields: ['password'] as const,
    initialValues: { password: '' },
    validate,
  })
  const withdrawal = useMutation({ mutationFn: requestWithdrawal })
  // 열린 확인 창이 덧붙일 보내지 않은 입력의 건수. 없으면 닫혀 있다
  const [asking, setAsking] = useState<{ pending: number }>()
  const [failure, setFailure] = useState<ConfirmFailure>()
  const consequencesId = useId()
  const soloId = useId()
  // 성공하면 세션이 끝나 이 화면을 떠난다. 떠날 때까지 처리 중으로 둔다
  const busy = withdrawal.isPending || withdrawal.isSuccess

  async function ask() {
    if (!online || busy) return
    if (!checkAll()) return
    const user = sessionUserId()
    const pending =
      user === undefined
        ? 0
        : await countPending(user).then(
            ({ waiting, rejected }) => waiting + rejected,
            () => 0,
          )
    setFailure(undefined)
    setAsking({ pending })
  }

  function close() {
    if (busy) return
    setAsking(undefined)
    setFailure(undefined)
  }

  function send() {
    if (!online || busy) return
    withdrawal.mutate(values.password, { onSuccess: onWithdrawn, onError: showFailure })
  }

  function showFailure(error: Error) {
    const field = passwordErrorOf(error)
    if (field) {
      setAsking(undefined)
      setFailure(undefined)
      reject({ password: field })
      return
    }
    if (error instanceof ApiError && error.status === 409) {
      // 그 사이 다른 구성원이 들어와 막히게 됐다. 사전 검사를 다시 받아 막힘 안내로 바꾼다
      setAsking(undefined)
      setFailure(undefined)
      onStale()
      return
    }
    setFailure({ message: failureTextOf(error, WITHDRAW), focus: 'action' })
  }

  const lastDay = formatDate(preview.lastDay, today())
  const lost = asking && asking.pending > 0 ? ` 보내지 않은 입력 ${asking.pending}건은 이 기기에서 사라져요.` : ''

  return (
    <>
      <section className={styles.section}>
        <h2 id={consequencesId} className={styles.heading}>
          탈퇴하면
        </h2>
        <ul className={styles.bullets} aria-labelledby={consequencesId}>
          {consequences.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      {preview.soloLedgers.length > 0 && (
        <section className={styles.section}>
          <h2 id={soloId} className={styles.heading}>
            함께 삭제되는 장부
          </h2>
          <ul className={styles.rows} aria-labelledby={soloId}>
            {preview.soloLedgers.map((ledger) => (
              <li key={ledger.id} className={styles.row}>
                <span className={styles.rowName}>{ledger.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <PasswordField
          {...fieldProps('password')}
          readOnly={busy}
          label="비밀번호"
          help="본인 확인을 위해 비밀번호를 입력해 주세요"
          autoComplete="current-password"
        />
        {/* 연결이 없으면 공통 틀의 띠가 까닭을 알린다(00-common 4.3) */}
        <Button kind="danger" type="submit" disabled={!online}>
          탈퇴 신청
        </Button>
      </form>
      <ConfirmDialog
        open={asking !== undefined}
        title="탈퇴를 신청할까요?"
        description={`${lastDay}까지 로그인하면 탈퇴가 취소되고, 그 뒤 계정이 영구 삭제돼요.${lost}`}
        closeLabel="닫기"
        actionLabel={failure ? '다시 시도' : '탈퇴 신청'}
        busy={busy}
        failure={failure}
        actionDisabled={!online}
        reason={!online ? offlineReasonOf(WITHDRAW) : undefined}
        onClose={close}
        onAction={send}
      />
    </>
  )
}

/** 비밀번호 칸 아래에 둘 서버의 거절. 칸의 문제가 아니면 없다 */
function passwordErrorOf(error: Error): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 400) return undefined
  const codes = error.fieldErrors.filter(({ field }) => field === 'password').map(({ code }) => code)
  if (codes.includes('INCORRECT')) return PASSWORD_INCORRECT
  if (codes.includes('REQUIRED')) return PASSWORD_REQUIRED
}
