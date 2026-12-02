import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { use, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, type Location } from 'react-router'
import { sessionUserId } from '../api/session'
import { ButtonLink } from '../components/Button'
import { forgetLedgerCopies } from '../device/copies'
import { onPendingChanged } from '../device/pendingQueue'
import { onSyncedChanged } from '../device/syncedAt'
import { useToast } from '../components/ToastContext'
import { createDenialStore, DenialContext } from '../features/access/denial'
import { parseAccounts } from '../features/accounts/accounts'
import { parseCategories } from '../features/categories/categories'
import LoadFailureHere from '../features/connection/LoadFailureHere'
import { pickLedger, useChosenLedgers } from '../features/me/chosenLedger'
import { CurrentLedgerContext } from '../features/me/CurrentLedgerContext'
import { deviceKey } from '../features/me/deviceKey'
import { useLedgerCopy } from '../features/me/ledgerCopy'
import { useMeCopy } from '../features/me/meCopy'
import { resendNoticeText, useAutoSend } from '../features/sync/useAutoSend'
import { pendingKey } from '../features/transactions/pendingTransactions'
import { now } from '../lib/clock'
import { useMe } from '../features/me/useMe'
import { loadedChunk as loadedOneLineChunk } from '../features/home/oneLineLoader'
import ListMemoryProvider from './ListMemoryProvider'
import Loading from './Loading'
import PlainLayout from './PlainLayout'
import { createQueryClient } from './queryClient'
import { forgetReturnAddress, rememberReturnAddress } from './returnAddress'
import { useSession } from './SessionContext'
import type { Session } from './sessionState'
import ToastProvider from './ToastProvider'
import { useWelcomeEntry, WELCOME } from './welcomeEntry'

/**
 * 로그인이 필요한 주소의 문. 로그인을 확인하고 내 정보를 받기 전에는 안쪽 화면과 공통 틀을 그리지 않는다.
 * 들어올 때 홈 대신 첫 실행 안내를 띄울지도 여기서 정한다(welcomeEntry).
 * 로그인할 때와 로그인이 끝날 때마다 안쪽을 처음부터 다시 만들어, 앞 사용자의 값이 그려지지 않게 한다.
 */
export default function SignedInArea() {
  const { session } = useSession()
  return (
    <SessionData key={session.id}>
      <Gate />
    </SessionData>
  )
}

/**
 * 로그인 한 번 동안의 서버 데이터. 캐시를 로그인마다 새로 만들므로, 앞 사용자의 응답이 늦게 와도
 * 지금 캐시에 들어올 길이 없다.
 */
function SessionData({ children }: { children: ReactNode }) {
  const { resumed, status } = useSession().session
  const [{ queryClient, denials }] = useState(createSessionQueryClient)
  // 비우면 진행 중인 요청의 결과도 버린다. 한 줄 입력이 거래 입력에 넘기던 글과 값도 버린다(security #233)
  useEffect(
    () => () => {
      queryClient.clear()
      // 넘기는 값은 한 줄 입력의 조각만 만든다. 조각을 받지 않았으면 지울 것이 없다
      loadedOneLineChunk()?.forgetOneLineHandoff()
    },
    [queryClient],
  )
  // 대기열이 바뀌면(이 탭, 다른 탭) 읽어 둔 대기 항목을 버린다. 그 화면이 내려가 있어도 다시 그릴 때 새로 읽는다
  useEffect(
    () => onPendingChanged(() => void queryClient.invalidateQueries({ queryKey: pendingKey(sessionUserId()) })),
    [queryClient],
  )
  // 사본을 새로 받았거나 보내기에 성공하면(이 탭, 다른 탭) 마지막으로 맞춘 시각(B-04 (2-3), #235)과 읽어 둔 사본(#238)을 다시
  // 읽는다. 사본을 읽기만 하고 다시 쓰지 않으므로 되돌이가 생기지 않는다
  useEffect(
    () => onSyncedChanged(() => void queryClient.invalidateQueries({ queryKey: deviceKey(sessionUserId()) })),
    [queryClient],
  )
  // 되살아난 화면을 그대로 열었으면 조회를 다시 보내, 그사이 서버가 로그인을 끝냈으면 바로 안다
  useEffect(() => {
    if (resumed > 0) void queryClient.refetchQueries({ type: 'active' }, { cancelRefetch: false })
  }, [resumed, queryClient])
  // 확인하지 못한 로그인이 같은 사용자로 확인되면 연결 없이 실패한 조회를 서버에서 다시 받는다(화면은 그대로 둔다)
  const unconfirmed = useRef(status === 'unconfirmed')
  useEffect(() => {
    if (status === 'unconfirmed') unconfirmed.current = true
    else if (status === 'signed-in' && unconfirmed.current) {
      unconfirmed.current = false
      void queryClient.refetchQueries({ type: 'active' }, { cancelRefetch: false })
    }
  }, [status, queryClient])
  return (
    <QueryClientProvider client={queryClient}>
      <DenialContext value={denials}>{children}</DenialContext>
    </QueryClientProvider>
  )
}

function Gate() {
  const { session, retry } = useSession()
  const location = useLocation()
  const signedIn = session.status === 'signed-in'
  const me = useMe({ enabled: signedIn })
  // 확인하지 못한 로그인은 그 사용자의 내 정보 사본으로 공통 틀을 그린다. 확인된 뒤에도 서버의 값이 올 때까지 이어 쓴다(#234)
  const meCopy = useMeCopy(session.deviceUser)
  // 이 기기에서 고른 장부를 읽은 뒤에 현재 장부를 정한다. 다른 장부의 화면을 먼저 받지 않는다
  const user = sessionUserId()
  const chosen = useChosenLedgers(user).data ?? (user === undefined ? [] : undefined)
  const ledgers = (me.data ?? meCopy.data ?? undefined)?.ledgers
  const ledger = ledgers && chosen && pickLedger(ledgers, chosen)
  const copyMissing = session.status === 'unconfirmed' && (meCopy.isError || meCopy.data === null)
  // 새 거래 입력이 쓸 계좌·카테고리 사본을 미리 읽는다. 확인하지 못한 로그인은 읽을 때까지 기다려 입력이 뼈대 없이 열린다
  const accountsCopy = useLedgerCopy(ledger?.id, 'accounts', parseAccounts)
  const categoriesCopy = useLedgerCopy(ledger?.id, 'categories', parseCategories)
  const copiesPending = session.status === 'unconfirmed' && (accountsCopy.isPending || categoriesCopy.isPending)
  const entry = useWelcomeEntry(ledger)
  // 현재 장부가 아닌 장부의 거부는 N-02로 보이지 않는다(architect #623)
  const denials = use(DenialContext)
  useEffect(() => denials?.showLedger(ledger?.id), [denials, ledger?.id])

  // 로그인한 화면이 열렸으면 돌아갈 주소는 쓸 일이 없다
  useEffect(() => {
    if (signedIn) forgetReturnAddress()
  }, [signedIn])

  if (session.status === 'signed-out') return <LoginRedirect session={session} />

  // 로그인이 풀려 쓰던 값을 남기는 중이다. 입력 화면을 내리고 남긴 뒤 로그인 화면으로 간다(#234 C2)
  if (session.ending) {
    return (
      <PlainLayout>
        <Loading />
      </PlainLayout>
    )
  }

  if (session.status === 'unknown' || session.status === 'retrying' || (copyMissing && !ledger)) {
    return (
      <PlainLayout>
        {/* 연결이 없으면 두 버튼 없이 연결을 기다리고, 돌아오면 저절로 다시 확인한다(00-common 4.1, 1B, SessionProvider) */}
        <LoadFailureHere onRetry={retry} busy={session.status === 'retrying'}>
          <ButtonLink kind="text" to="/login" replace onClick={() => leaveAddress(session, location)}>
            로그인하러 가기
          </ButtonLink>
        </LoadFailureHere>
      </PlainLayout>
    )
  }

  if (ledger && entry !== 'deciding' && !copiesPending) {
    return (
      <CurrentLedgerContext value={ledger}>
        <ToastProvider>
          <AutoSend signedIn={signedIn} />
          <ListMemoryProvider>
            {entry === 'stay' ? (
              <>
                <WithdrawalCancelledNotice />
                <Outlet />
              </>
            ) : (
              <Navigate to={entry === 'welcome' ? WELCOME : '/home'} replace />
            )}
          </ListMemoryProvider>
        </ToastProvider>
      </CurrentLedgerContext>
    )
  }

  // 다시 받는 동안에는 isError가 풀리므로 실패한 적이 있는지로 본다
  if (!me.data && me.errorUpdateCount > 0) {
    return (
      <PlainLayout>
        <LoadFailureHere onRetry={() => void me.refetch()} busy={me.isFetching} />
      </PlainLayout>
    )
  }

  // 내 정보를 기다리는 동안과 안내를 띄울지 정하는 동안은 같은 글이 이어진다
  return (
    <PlainLayout>
      <Loading />
    </PlainLayout>
  )
}

/**
 * 쌓인 입력을 저절로 보낸다(F-105, #235). 토큰이 있는 로그인에서만 보낸다. 확인하지 못한 로그인은 확인된 뒤에 보낸다(architect #235 D).
 * 한 번의 보내기에서 200이고 알릴 것(ADR 006 결정 3)이 있으면 끝난 뒤 토스트 하나를 보인다. 되돌리기 토스트는 걷지 않고 그 뒤에
 * 보인다(designer #235 Q1, planner P1).
 */
function AutoSend({ signedIn }: { signedIn: boolean }) {
  const showToast = useToast()
  useAutoSend(signedIn, (count) => showToast(resendNoticeText(count), undefined, { behindAction: true }))
  return null
}

/**
 * 탈퇴 유예 중인 계정의 로그인이 탈퇴를 취소했으면 도착한 화면(홈, 원래 가려던 화면, 첫 실행 안내)에서 토스트로 한 번 알린다
 * (A-02 F-019, #510). 알린 뒤 세션에서 지우므로 뒤로 가거나 이 문을 다시 열어도 또 알리지 않고, 새로고침하면 남지 않는다.
 */
function WithdrawalCancelledNotice() {
  const { session, withdrawalNoticeShown } = useSession()
  const showToast = useToast()
  const pending = session.withdrawalCancelled === true
  // 개발 모드(StrictMode)는 효과를 두 번 돌린다
  const shown = useRef(false)
  useEffect(() => {
    if (!pending || shown.current) return
    shown.current = true
    showToast('탈퇴 신청이 취소됐어요')
    withdrawalNoticeShown()
  }, [pending, showToast, withdrawalNoticeShown])
  return null
}

/**
 * 로그인 한 번 동안의 캐시. 장부를 볼 수 없게 된 조회가 오면 그 장부의 사본을 지운다.
 * 접근 권한 없음(N-02)으로 거부되면 공통 틀이 화면 대신 N-02를 보이게 적어 둔다. 권한이 모자란 동작이면 바뀐 역할로
 * 버튼을 다시 그리도록 내 정보를 다시 받는다(N-02 (4)). 장부를 볼 수 없으면 "다른 장부로 가기"를 누를 때 다시 받는다.
 */
function createSessionQueryClient() {
  const denials = createDenialStore()
  const queryClient: QueryClient = createQueryClient({
    onLedgerGone: (ledgerId) => forgetLedger(queryClient, ledgerId),
    onDenied(denial, ledgerId) {
      denials.set(denial, ledgerId)
      if (denial === 'action') void queryClient.invalidateQueries({ queryKey: ['me'] })
    },
  })
  return { queryClient, denials }
}

/** 장부를 볼 수 없게 됐으면 그 장부의 기기 사본을 지운다(security Q4). 읽은 사본도 캐시에서 버린다. */
function forgetLedger(queryClient: QueryClient, ledgerId: string) {
  const user = sessionUserId()
  if (user === undefined) return
  for (const kind of ['accounts', 'categories']) queryClient.removeQueries({ queryKey: deviceKey(user, kind, ledgerId) })
  void forgetLedgerCopies(user, ledgerId, now()).catch(() => {})
}

function LoginRedirect({ session }: { session: Session }) {
  const location = useLocation()
  useEffect(() => leaveAddress(session, location), [session, location])
  const state = session.end === 'ended' ? { sessionEnded: true, draftKept: session.draftKept === true } : withdrawnState(session)
  return <Navigate to="/login" replace state={state} />
}

/** 로그인한 뒤 돌아오도록 가려던 주소를 기억한다. 사용자가 로그아웃했으면 앞 사용자의 주소를 남기지 않는다. */
/** 탈퇴를 신청해 로그아웃했으면 로그인 화면이 알릴 마지막 날(M-05) */
function withdrawnState({ withdrawalLastDay }: Session) {
  return withdrawalLastDay === undefined ? null : { withdrawalLastDay }
}

function leaveAddress({ end }: Session, location: Location) {
  if (end === 'logged-out') forgetReturnAddress()
  else rememberReturnAddress(location)
}
