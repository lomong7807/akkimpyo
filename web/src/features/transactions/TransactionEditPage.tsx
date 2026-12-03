import { useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { sessionUserId } from '../../api/session'
import { Button } from '../../components/Button'
import DialogFrame from '../../components/DialogFrame'
import DisabledReason from '../../components/DisabledReason'
import FullScreenForm from '../../components/FullScreenForm'
import RetryMessage from '../../components/RetryMessage'
import { useToast } from '../../components/ToastContext'
import { useGoBack } from '../../components/useGoBack'
import { useLeaveGuard } from '../../components/useLeaveGuard'
import { today as todayOfDevice } from '../../lib/calendarDate'
import { isUuid } from '../../lib/isUuid'
import { useAccounts } from '../accounts/useAccounts'
import { useCategories } from '../categories/useCategories'
import LoadFailureHere from '../connection/LoadFailureHere'
import { failureTextOf, isConnectionLost, offlineReasonOf, SAVE } from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import NotFoundPage from '../not-found/NotFoundPage'
import ConflictPanel, { ConflictCompare } from './ConflictPanel'
import { compareRows, reapplyMine, updatedTextOf } from './conflictValues'
import { isUncategorized } from './formDefaults'
import { nameBookOf, type NameBook } from './listedText'
import TransactionFields from './TransactionFields'
import {
  hasSameContent,
  savedTransactionValues,
  toTransactionUpdate,
  validateTransaction,
  type TransactionValues,
} from './transactionForm'
import TransactionFieldsSkeleton from './TransactionFieldsSkeleton'
import { rejectedFields } from './transactionRejection'
import { isNotFound } from './transactionDetail'
import type { Person, TransactionDetail } from './transactions'
import { isInvalidState, staleVersionOf } from './transactionWrites'
import { useTransactionToEdit } from './useTransactionDetail'
import { usePayerBook } from './usePayerBook'
import { useMoreFold, useTransactionForm } from './useTransactionForm'
import { useKeepDraft } from '../drafts/useKeepDraft'
import { useRestoredDraft } from '../drafts/restoreDraft'
import { editTransactionDraftOf, type EditTransactionDraft } from './transactionDraft'
import { useUpdateTransaction } from './useUpdateTransaction'

/**
 * D-04 거래 수정(1A). 거래 상세(D-06)의 "수정"이 연다. 주소의 id가 UUID 모양이 아니면 요청하지 않고 찾을 수 없음(N-01)이다.
 * 칸과 검사는 새 입력(TransactionFields)과 같고, 유형은 바꿀 수 없으며(P-213) "더 보기"는 펼친 채 연다.
 * 다른 기기가 먼저 고쳤으면(409 STALE_VERSION과 최신 거래) 저장하지 않고 수정 충돌 안내(N-04, F-909) 판을 띄운다. 최신 거래가
 * 내가 보낸 값과 같으면(앞 저장이 들어간 경우) 저장에 성공한 것으로 본다(planner #239). 최신 거래가 오지 않았거나 읽을 수
 * 없으면 판을 그릴 수 없어 1A처럼 저장 위에 안내와 "최신 내용 보기"만 보인다. version은 맞는데 휴지통이면(INVALID_STATE)
 * 같은 자리에 문구와 "삭제된 거래 보기"만 보인다(planner·designer #102, #239 P3).
 * 연결 없음의 비활성 저장과 그 안내(#238), 숨긴 계좌의 도움말(1C)은 없다. 결제한 사람은 저장된 거래의 사람으로 열고, 지금
 * 구성원이 아니어도(나감·탈퇴, #696) 그 이름을 보인다.
 */
export default function TransactionEditPage() {
  const { id } = useParams()
  if (!isUuid(id)) return <NotFoundPage />
  const lowered = id.toLowerCase()
  return <EditScreen key={lowered} id={lowered} />
}

/**
 * 연 때의 거래와 그 값. 연 뒤에 캐시가 바뀌어도(충돌의 최신 내용, 다시 받기) 칸과 보낼 version은 이것이다(P-217).
 * "내 입력 다시 적용"을 누르면 그때의 최신 거래가 된다(F-909).
 */
interface Opened {
  transaction: TransactionDetail
  values: TransactionValues
}

/** 계좌와 카테고리를 받은 뒤의 이름표와, 받은 거래를 칸의 값으로 바꾸는 것(충돌 판이 쓴다) */
interface Lists {
  names: NameBook
  valuesOf: (transaction: TransactionDetail) => TransactionValues
}

/**
 * 고칠 거래, 계좌, 카테고리를 함께 기다린다. 상세에서 받아 둔 거래가 있으면 다시 받지 않는다.
 * 없는 거래(404)와 휴지통의 거래는 찾을 수 없음이다(1A는 휴지통의 거래를 고치지 않는다). 저장하다 그사이 완전히 지워진 것(404)을
 * 알아도 같다. 저장하다 그사이 휴지통으로 간 것을 알면 화면에 남는다(EditForm).
 */
function EditScreen({ id }: { id: string }) {
  const transaction = useTransactionToEdit(id)
  const accounts = useAccounts()
  const categories = useCategories()
  const [opened, setOpened] = useState<Opened>()
  const [gone, setGone] = useState(false)
  const shown = opened?.transaction ?? transaction.data
  const lists = useMemo<Lists | undefined>(() => {
    if (!accounts.data || !categories.data) return undefined
    const list = categories.data
    return {
      names: nameBookOf(accounts.data, list),
      valuesOf: (saved) => savedTransactionValues(saved, (categoryId) => isUncategorized(list, categoryId)),
    }
  }, [accounts.data, categories.data])

  if (!opened && transaction.data && transaction.data.deletedAt === null && lists) {
    setOpened({ transaction: transaction.data, values: lists.valuesOf(transaction.data) })
  }

  // 없거나 다른 장부의 거래, 완전히 지운 거래는 서버가 구분하지 않고 404다(P-903)
  const missing = !transaction.data && isNotFound(transaction.error)
  if (gone || missing || (shown !== undefined && shown.deletedAt !== null)) return <NotFoundPage />

  return (
    <EditForm
      id={id}
      opened={opened}
      lists={lists}
      waiting={<Waiting queries={[transaction, accounts, categories]} />}
      onGone={() => setGone(true)}
      onRebase={setOpened}
    />
  )
}

interface EditFormProps {
  id: string
  /** 아직 받는 중이면 없다 */
  opened: Opened | undefined
  /** opened가 있으면 있다 */
  lists: Lists | undefined
  /** 받는 동안 칸 자리에 보이는 것 */
  waiting: ReactNode
  /** 저장하다 그사이 완전히 지워진 것(404)을 알았다 */
  onGone: () => void
  /** "내 입력 다시 적용": 최신 거래를 연 때의 거래로 삼는다. 다시 저장하면 그 version을 보낸다 */
  onRebase: (opened: Opened) => void
}

/** 충돌 판에 보이는 최신 거래. 다시 충돌할 때마다 redraws를 올린다 */
interface Conflict {
  current: TransactionDetail
  /** 판을 연 때의 기기의 오늘 */
  today: string
  redraws: number
}

/** 최신 거래가 휴지통에 있을 때 판의 제목과 그 아래 글자(planner #102 2026-12-02, #648). 한 문장 보조 글자라 마침표가 없다(00-common 3.1, designer #672) */
const TRASHED_TITLE = '다른 기기에서 이 거래를 지웠어요'
const TRASHED_DESCRIPTION = '휴지통에서 되살릴 수 있어요'
/** 휴지통에 있는 거래의 판을 닫으면 가는 내역. 달을 적지 않아 내역이 기억한 달을 연다 */
const LIST = '/transactions'

/** "내 입력 다시 적용" 뒤 화면 이름 아래의 안내(D-04 상태, F-909) */
const REAPPLIED = '최신 내용에 내가 바꾼 항목을 다시 얹었어요. 확인하고 저장해 주세요.'

/**
 * 전체 화면 입력 하나가 받는 동안과 받은 뒤를 함께 그린다. 받은 뒤에 다시 그리면 화면이 아래에서 다시 올라오기 때문이다.
 * 받는 동안에는 저장 자리를 숨긴다(D-04 상태). 닫기·뒤로·Esc와 성공 뒤에는 앞 화면(상세)으로, 앞 화면이 없으면(주소로 바로 열면)
 * 방문 기록을 그 거래의 상세로 바꾼다. 상세 위에 상세를 쌓지 않는다.
 */
function EditForm({ id, opened, lists, waiting, onGone, onRebase }: EditFormProps) {
  const detailPath = `/transactions/${id}`
  const navigate = useNavigate()
  const showToast = useToast()
  const goBack = useGoBack(detailPath)
  const updating = useUpdateTransaction(id)
  // 이 화면을 연 사용자(동작의 주인). 보내는 순간의 사용자(토큰의 sub)와 같은지 요청 계층이 본다(거래 입력과 같다).
  // 확인하지 못한 로그인이면 기록의 사용자이고, 같은 사용자로 확인돼야 보낸다(#234)
  const [user] = useState(sessionUserId)
  const form = useTransactionForm('')
  const [filled, setFilled] = useState(false)
  if (opened && !filled) {
    setFilled(true)
    form.reset(opened.values)
  }
  const { moreOpen, setMoreOpen, unfoldFor } = useMoreFold(true)
  // 로그인이 풀리면 쓰던 값과 고치기 시작한 바탕(연 때의 version과 값)을 이 기기에 남기고, 같은 계정으로 이 주소에 돌아오면
  // 채운다(00-common 4.1, #234 C2). 채웠으면 그 version으로 보내, 그사이 서버의 거래가 바뀌었으면 충돌(N-04)이 뜬다.
  // "내 입력 다시 적용"은 내가 바꾼 칸을 남긴 연 때의 값과 비교한다. 다시 연 때 받은 값과 비교하면 그사이 다른 기기가 고친 칸도
  // 내가 바꾼 칸으로 보여 되돌린다(#266). 남긴 것에 연 때의 값이 없으면(#266 전에 남긴 것) 다시 연 때 받은 값을 쓴다.
  // 채운 화면에서 다시 로그인이 풀리면 이 바탕을 그대로 이어 남긴다
  const [restored, setRestored] = useState<Pick<EditTransactionDraft, 'version' | 'openedValues'>>()
  const baseVersion = restored?.version ?? opened?.transaction.version
  const baseValues = restored?.openedValues ?? opened?.values
  useKeepDraft('transaction-edit', () =>
    baseVersion !== undefined && baseValues !== undefined && form.changed
      ? { version: baseVersion, values: form.values, openedValues: baseValues }
      : undefined,
  )
  useRestoredDraft(
    'transaction-edit',
    (saved) => {
      const draft = editTransactionDraftOf(saved)
      if (!draft) return
      setRestored(draft)
      form.change(draft.values)
    },
    filled,
  )
  // 저장 위의 실패. 다시 보내는 동안에도 남기고, 실패마다 count를 올려 새로 그려 다시 읽히게 한다
  const [shown, setShown] = useState<{ failure: Failure; count: number; text: string; lost: boolean }>()
  // 연결이 없으면 저장은 비활성이고 바로 위에 까닭을 보인다(00-common 4.3, 02의 0.10). 값은 계속 쓸 수 있다
  const online = useConnection() === 'online'
  // 보내는 동안 도는 표시를 둘 버튼. 누른 버튼만 돈다(00-common 4.5)
  const [sender, setSender] = useState<Sender>('save')
  // 충돌 판(N-04). 닫히는 움직임 동안 내용이 남도록 열림을 따로 둔다
  const [conflict, setConflict] = useState<Conflict>()
  const [conflictOpen, setConflictOpen] = useState(false)
  const [reapplied, setReapplied] = useState(false)
  // 최신 거래가 휴지통에 있다(같은 계정의 다른 기기가 지움). 판의 문구와 버튼이 다르다(#648)
  const trashed = conflict !== undefined && conflict.current.deletedAt !== null

  const busy = updating.isPending || updating.isSuccess
  // 연결이 끊기면 안내 줄이 앞선 실패 문구를 대신하고 다시 연결돼도 되살리지 않는다. 한 버튼 위에는 한 줄만(designer #238)
  if (!online && shown && !shown.lost) setShown(undefined)
  const guard = useLeaveGuard({ parent: detailPath, changed: form.changed, busy })
  const failure = shown?.failure

  function submit(from: Sender = 'save') {
    // 엔터와 단축키로 보내는 길도 막는다(버튼은 누를 수 없게만 둔다)
    if (busy || !opened || !online) return
    // 바꾼 값이 없으면 보내지 않고 닫는다. 토스트도 없다
    if (!form.changed) return guard.leave(goBack)
    unfoldFor(validateTransaction(form.effective))
    if (!form.checkAll()) {
      updating.reset()
      setShown(undefined)
      return
    }
    // 칸의 글자는 달라도 보낼 값이 연 때와 같으면(앞뒤 공백 등) 바꾼 것이 없다
    if (hasSameContent(form.effective, opened.values)) return guard.leave(goBack)
    setSender(from)
    updating.mutate(
      { update: toTransactionUpdate(form.effective, baseVersion ?? opened.transaction.version), user },
      { onSuccess: finish, onError: showFailure },
    )
  }

  // 화면을 떠난 뒤에 온 응답으로는 불리지 않는다
  function finish() {
    showToast('저장했어요')
    guard.leaveAfterSave(goBack)
  }

  function showFailure(error: Error) {
    // 완전히 지웠거나 다른 장부의 거래(404)다. 고칠 거래가 없다
    if (isNotFound(error)) return onGone()
    const current = staleVersionOf(error, id)?.current
    if (current && lists) return showConflict(current, lists)
    const rejected = rejectedFields(error)
    if (rejected) {
      unfoldFor(rejected)
      form.reject(rejected)
    }
    const next = failureOf(error, id)
    const text = failureTextOf(error, SAVE)
    setShown((last) => next && { failure: next, count: (last?.count ?? 0) + 1, text, lost: isConnectionLost(error) })
  }

  /**
   * 다른 기기가 먼저 고쳤다(N-04). 최신 거래가 내가 보낸 값과 같으면 앞서 보낸 저장이 들어간 것이라 저장에 성공한 것으로 본다.
   * 비교는 고칠 수 있는 칸만으로 한다(planner #239). 아니면 저장 위의 실패를 지우고 판을 띄운다. 상세는 이미 최신 거래로
   * 바뀌어 있다(useUpdateTransaction).
   */
  function showConflict(current: TransactionDetail, { valuesOf }: Lists) {
    if (current.deletedAt === null && hasSameContent(form.effective, valuesOf(current))) return finish()
    setShown(undefined)
    setConflict((last) => ({ current, today: todayOfDevice(), redraws: (last?.redraws ?? 0) + 1 }))
    setConflictOpen(true)
  }

  /** (3) 최신 내용 위에 내가 바꾼 칸만 얹어 다시 채운다. 보내지 않는다. 다시 저장하면 최신 version을 보낸다(F-909). */
  function reapply() {
    if (!conflict || !opened || !lists) return
    const latest = lists.valuesOf(conflict.current)
    const merged = reapplyMine(baseValues ?? opened.values, form.effective, latest)
    onRebase({ transaction: conflict.current, values: latest })
    // 이 기기에 남겼다 채운 입력의 바탕(#234 C2, #266)을 버린다. 최신 거래가 바탕이 되어 그 version으로 보낸다
    setRestored(undefined)
    form.reset(latest, merged)
    setReapplied(true)
    setConflictOpen(false)
  }

  /**
   * (4) 내 입력을 버리고 최신 거래의 상세로 간다. 묻지 않는다(F-909). 휴지통에 있으면 "휴지통 보기"이고 휴지통에서 연 읽기 전용
   * 상세(D-06)다. 1C에 휴지통(D-08)이 생기기 전까지의 갈 곳이다(frontend 결정 #648).
   */
  function viewLatest() {
    guard.leave(goBack)
  }

  /**
   * 최신 거래가 휴지통에 있을 때의 "닫기"와 X·Esc·바깥. 고칠 거래가 없으므로 묻지 않고 내 입력을 버려 원래 목록으로 간다.
   * 내역은 기억한 달을 연다. 수정 화면은 방문 기록에 남기지 않는다(planner #102 2026-12-02, frontend 결정 #648).
   */
  function closeToList() {
    guard.leave(() => navigate(LIST, { replace: true }))
  }

  /**
   * 그 거래의 상세(최신 내용, 휴지통의 거래)를 보러 간다. 확인 창 없이 쓰던 입력을 버린다. 상세는 충돌 응답의 최신 거래로
   * 그린다(useUpdateTransaction). 새 탭이나 창으로 여는 누름은 브라우저에 맡긴다. 이 화면의 입력은 그대로 남는다.
   */
  function viewDetail(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // 저장을 다시 보내는 중에는 떠나지 않는다. 요청이 어디까지 갔는지 모른다
    if (busy) return
    guard.leave(goBack)
  }

  const messageBusy = busy && sender === 'message'
  const saveBusy = busy && sender === 'save'

  return (
    <>
      <FullScreenForm
        title="거래 수정"
        guard={guard}
        onSubmit={submit}
        notice={reapplied ? REAPPLIED : undefined}
        submitShortcut
        bottom={
          filled ? (
            <>
              {/* 초점은 옮기지 않는다. 문구는 role="alert"로 읽힌다 */}
              {failure === 'retry' && (
                <RetryMessage
                  failures={shown?.count}
                  onRetry={() => submit('message')}
                  busy={messageBusy}
                  disabled={saveBusy || !online}
                >
                  {shown!.text}
                </RetryMessage>
              )}
              {failure === 'conflict' && (
                <RetryMessage failures={shown?.count} to={detailPath} actionLabel="최신 내용 보기" onClick={viewDetail}>
                  다른 기기에서 먼저 고쳤어요
                </RetryMessage>
              )}
              {failure === 'deleted' && (
                <RetryMessage failures={shown?.count} to={detailPath} actionLabel="삭제된 거래 보기" onClick={viewDetail}>
                  {DELETED_MEANWHILE}
                </RetryMessage>
              )}
              {/* 한 버튼 위에는 한 줄만 둔다. 실패 문구가 있으면 덧붙이지 않는다(00-common 4.3) */}
              {!online && shown === undefined && <DisabledReason>{offlineReasonOf(SAVE)}</DisabledReason>}
              <Button kind="primary" type="submit" busy={saveBusy} disabled={messageBusy || !online}>
                저장
              </Button>
            </>
          ) : undefined
        }
      >
        {filled ? (
          <TransactionFields
            form={form}
            readOnly={busy}
            moreOpen={moreOpen}
            onMoreOpenChange={setMoreOpen}
            editing
            savedPayer={opened?.transaction.paidBy}
          />
        ) : (
          waiting
        )}
      </FullScreenForm>
      {/* 판 바깥, 끌어내리기, X, Esc로 닫으면 내 입력을 그대로 둔다. 다시 저장하면 다시 충돌한다(N-04).
          최신 거래가 휴지통에 있으면 고칠 거래가 없으므로 "닫기"와 같이 목록으로 간다(#648) */}
      <DialogFrame
        open={conflictOpen}
        title={trashed ? TRASHED_TITLE : '다른 기기에서 먼저 고쳤어요'}
        titleFocusable
        onClose={trashed ? closeToList : () => setConflictOpen(false)}
      >
        {conflict && lists && trashed && (
          <ConflictPanel
            description={TRASHED_DESCRIPTION}
            closeLabel="닫기"
            onCloseAction={closeToList}
            action={{ label: '휴지통 보기', kind: 'primary', onClick: viewLatest }}
            redraws={conflict.redraws}
          />
        )}
        {conflict && lists && !trashed && (
          <ConflictPanel
            description={updatedTextOf(conflict.current.updatedAt, conflict.today)}
            closeLabel="최신 내용 보기"
            onCloseAction={viewLatest}
            action={{ label: '내 입력 다시 적용', kind: 'primary', onClick: reapply }}
            redraws={conflict.redraws}
          >
            <EditCompare
              latest={conflict.current}
              mine={form.effective}
              kept={opened?.transaction.paidBy}
              lists={lists}
              today={conflict.today}
            />
          </ConflictPanel>
        )}
      </DialogFrame>
    </>
  )
}

interface EditCompareProps {
  latest: TransactionDetail
  mine: TransactionValues
  /** 연 거래의 결제한 사람(탈퇴는 null). 내 입력의 빈 칸은 이 사람이다 */
  kept: Person | null | undefined
  lists: Lists
  today: string
}

/** 최신 내용과 내 입력의 비교(N-04 (2)). 결제한 사람의 내 입력 쪽 이름은 칸(D-04 (11))과 같게 찾는다(#732) */
function EditCompare({ latest, mine, kept, lists, today }: EditCompareProps) {
  const ledger = useCurrentLedger()
  const payers = { latest: latest.paidBy, mine: usePayerBook({ id: ledger.id, current: true }, mine, kept) }
  return (
    <ConflictCompare latestLabel="최신 내용" rows={compareRows(lists.valuesOf(latest), mine, lists.names, today, payers)} />
  )
}

/** 저장 버튼, 또는 실패 문구의 "다시 시도" */
type Sender = 'save' | 'message'

type Failure =
  /** 서버 오류, 지연, 연결 실패, 모르는 거부(유형이 다르다는 400 포함). 같은 본문을 다시 보낸다 */
  | 'retry'
  /**
   * 다른 기기가 먼저 고쳤는데(409 STALE_VERSION) 최신 거래가 오지 않았거나 읽을 수 없다. 판을 그릴 수 없어 1A처럼
   * 최신 내용을 보러 가게만 한다(planner #239 P3)
   */
  | 'conflict'
  /**
   * version은 맞는데 휴지통에 있다(409 INVALID_STATE, planner·designer #102). 휴지통의 거래는 고칠 수 없어 그 거래를
   * 보러 가게만 한다
   */
  | 'deleted'

/** 그사이 휴지통으로 간 거래의 문구(planner 확정 #89) */
const DELETED_MEANWHILE = '그사이 삭제된 거래라 저장하지 못했어요'

/**
 * 저장 위에 보일 실패. 칸에 보인 거부면 없다. 최신 거래가 온 충돌은 판으로 보이므로(showConflict) 여기에 오지 않는다.
 */
function failureOf(error: Error, id: string): Failure | undefined {
  if (rejectedFields(error)) return undefined
  if (isInvalidState(error)) return 'deleted'
  return staleVersionOf(error, id) ? 'conflict' : 'retry'
}

interface Query {
  data: unknown
  isFetchedAfterMount: boolean
  isFetching: boolean
  refetch: () => Promise<unknown>
}

/** 받는 동안의 뼈대, 받지 못한 때의 "불러오지 못했어요."(F-904). 받아 둔 것은 다시 받지 않는다. */
function Waiting({ queries }: { queries: Query[] }) {
  // 다시 받는 동안에는 isError가 풀리므로 이 화면에서 받아 본 적이 있는지로 본다
  const failed = queries.filter((query) => !query.data && query.isFetchedAfterMount)
  if (failed.length > 0) {
    return (
      <LoadFailureHere
        headingLevel={2}
        busy={queries.some((query) => query.isFetching)}
        onRetry={() => failed.forEach((query) => void query.refetch())}
      />
    )
  }
  return <TransactionFieldsSkeleton />
}
