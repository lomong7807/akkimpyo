import { useQueryClient } from '@tanstack/react-query'
import { use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router'
import Amount from '../../components/Amount'
import AmountRow from '../../components/AmountRow'
import { totalKind } from '../../components/amountDisplay'
import { ButtonLink } from '../../components/Button'
import Card from '../../components/Card'
import EmptyState from '../../components/EmptyState'
import FoldingItems from '../../components/FoldingItems'
import { holdKeyboard } from '../../components/keyboardBridge'
import MonthNavigation from '../../components/MonthNavigation'
import { MainScreen } from '../../components/Screen'
import SegmentedLinks from '../../components/SegmentedLinks'
import { SidePaneContext } from '../../components/sidePane'
import { useMovingNavigate } from '../../components/useMovingNavigate'
import { formatMonth, isMonth, monthOf, selectableMonths, today } from '../../lib/calendarDate'
import { parseAccounts } from '../accounts/accounts'
import { accountsKey, useAccounts } from '../accounts/useAccounts'
import { parseCategories } from '../categories/categories'
import { categoriesKey, useCategories } from '../categories/useCategories'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useReceivedAt } from '../connection/receivedAt'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { useKeptCopy } from '../me/ledgerCopy'
import { canEdit } from '../me/me'
import { DayGroup } from './DayGroup'
import { calendarAddressOf } from './calendarAddress'
import { DetailPaneContext, type DetailPane } from './detailPane'
import { groupByDate } from './groupByDate'
import { keptMonthOf } from './keptMonth'
import { useKeptLastMonth } from './lastMonth'
import { nameBookOf, type NameBook } from './listedText'
import { listKeyOf } from './listKey'
import { useListMemory } from './listMemory'
import { mergeMonth, pendingRow, pendingSums, usePendingTransactions, withPendingDays } from './pendingTransactions'
import ListEnd from './ListEnd'
import TransactionListSkeleton from './TransactionListSkeleton'
import type { Category } from '../categories/categories'
import type { DayTotal, IncomeAndExpense, ListedTransaction } from './transactions'
import { transactionListKey, useTransactionList } from './useTransactionList'
import styles from './TransactionList.module.css'

/** 저장한 줄을 강조하는 시간 */
const HIGHLIGHT_MS = 1000

/**
 * D-01 내역(1A). 주소의 달(`?month=YYYY-MM`)을 보인다. 달이 없거나 고를 수 없는 달이면 기억한 달이나 기기의 오늘이 속한
 * 달로 바꿔 간다. 이 항목에서 연 달력(D-02)이 달을 옮겼으면 돌아왔을 때 그 달로 바꿔 간다(D-02 (1), architect #300 B).
 * 월 이동 오른쪽의 "달력"(D-01 (2), 1B)은 지금 고른 달의 달력을 연다. 필터 줄과 검색 버튼은 아직 없다.
 * 넓은 화면에서는 오른쪽 칸에 고른 거래의 상세를 둔다(D-01 (13), ListDetailLayout). 상세를 연 동안(`/transactions/{id}`)은
 * 주소에 달이 없어 줄을 누를 때의 달(기억한 달)을 그대로 보이고, 고른 줄을 지금 것으로 표시한다.
 * 연결이 없거나 받지 못하면 기기에 남긴 최근 한 달(P-902)로 읽기 전용으로 보인다(F-908, #238).
 */
export default function TransactionListPage() {
  const memory = useListMemory()
  const navigate = useNavigate()
  const navigateMoving = useMovingNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  // 화면을 연 날의 오늘. 범위와 달 이름(올해인지)을 정한다
  const [openedOn] = useState(today)
  const range = selectableMonths(openedOn)
  const requested = searchParams.get('month')
  // 넓은 화면 오른쪽 칸에 상세나 수정을 연 거래. 칸이 거래 입력이면 고른 거래가 없다
  const entering = useMatch('/transactions/new') !== null
  const detailOf = useMatch('/transactions/:id')?.params.id
  const editOf = useMatch('/transactions/:id/edit')?.params.id
  const selected = entering ? undefined : (detailOf ?? editOf)
  // 오른쪽 칸에 무엇이 열려 있다. 그때 달은 주소가 아니라 기억한 달이다
  const paneOpen = entering || selected !== undefined
  const split = use(SidePaneContext) !== undefined
  const queryClient = useQueryClient()
  const ledger = useCurrentLedger()
  const history = useRef<HTMLDivElement>(null)
  // 오른쪽 칸을 닫은 뒤 초점을 옮길 곳
  const refocus = useRef<HTMLElement | null>(null)

  // 이 항목에서 연 달력이 옮긴 달. 같은 항목으로 돌아왔을 때만 쓴다. 바꿔 가도 표시를 이어 가 그 뒤 다시 연 달력의 것도 받는다(#342)
  const listKey = listKeyOf(location)
  const handed = memory.handedMonth(listKey)
  const handedMonth = handed && isSelectable(handed, range) ? handed : undefined
  const remembered = memory.month()
  const fallback = remembered && isSelectable(remembered, range) ? remembered : monthOf(openedOn)
  const month =
    paneOpen
      ? (handedMonth ?? fallback)
      : requested !== null && isSelectable(requested, range)
        ? requested
        : undefined

  // 저장 뒤 돌아왔으면 그 거래를 한 번 강조한다. 돌아간 첫 화면이 그려진 뒤에는 잊으므로 처음 그릴 때 읽어 둔다.
  // 다른 달의 거래면 이 달 목록에 그 줄이 없어 강조 없이 끝난다(토스트만 남는다)
  const [highlight, setHighlight] = useState(memory.saved)
  const endHighlight = useCallback(() => setHighlight(undefined), [])

  useEffect(() => {
    if (month) memory.rememberMonth(month)
  }, [month, memory])

  // 오른쪽 칸에서 거래를 고쳐 저장하면 목록은 그대로 남아 있다. 수정은 무효 표시만 하고(돌아간 화면이 그릴 때 받는다,
  // useUpdateTransaction) 이 목록은 다시 그리지 않으므로, 수정 칸이 닫히면 무효가 된 그 달을 여기서 다시 받는다(#244)
  useEffect(() => {
    if (editOf !== undefined || !month) return
    void queryClient.refetchQueries(
      { queryKey: transactionListKey(ledger.id, month), predicate: (query) => query.state.isInvalidated },
      { cancelRefetch: false },
    )
  }, [editOf, month, queryClient, ledger.id])

  // 오른쪽 칸이 닫혀 안내 문구로 돌아간 뒤(상세가 사라진 뒤) 초점을 옮긴다
  useEffect(() => {
    if (selected !== undefined || !refocus.current) return
    refocus.current.focus()
    refocus.current = null
  }, [selected])

  const detailPane = useMemo<DetailPane | undefined>(() => {
    if (selected === undefined || !month) return undefined
    return {
      closeAfterDelete() {
        const root = history.current
        // 빠지며 접히는 줄(inert)은 고르지 않는다
        const rows = [...(root?.querySelectorAll<HTMLElement>('li a') ?? [])].filter((row) => !row.closest('[inert]'))
        const at = rows.findIndex((row) => row.getAttribute('aria-current') === 'page')
        // 달 이름(첫 h2, 달 이동 안)이다
        const heading = root?.querySelector<HTMLElement>('h2') ?? null
        refocus.current = at < 0 ? heading : (rows[at + 1] ?? rows[at - 1] ?? heading)
        // 목록은 그대로 남아 있으므로 지운 줄이 빠지도록 그 달을 다시 받는다
        void queryClient.invalidateQueries({ queryKey: transactionListKey(ledger.id, month) })
        void navigate(addressOf(month), { replace: true, preventScrollReset: true })
      },
    }
  }, [selected, month, queryClient, ledger.id, navigate])

  if (!paneOpen && month && handedMonth && handedMonth !== month) {
    return <Navigate to={addressOf(handedMonth)} replace state={{ listKey }} />
  }

  if (!month) return <Navigate to={addressOf(fallback)} replace />

  // 달 넘기기는 다음 달이면 오른쪽에서, 앞 달이면 왼쪽에서 들어온다(guide 7.3, #772)
  function move(to: string, months: -1 | 1) {
    navigateMoving(addressOf(to), months > 0 ? 'month-next' : 'month-previous', { replace: true })
  }

  const page = (
    <MainScreen title="내역">
      <div ref={history} className={styles.history}>
        <div className={`${styles.monthNavigation} ${styles.monthBar}`}>
          <div className={styles.monthMove}>
            <MonthNavigation
              month={month}
              label={formatMonth(month, openedOn)}
              first={range.first}
              last={range.last}
              onMove={move}
              headingLevel={2}
              asTitle
            />
          </div>
          {/* 목록 | 달력 전환(guide 9.3, B-6). 켠 필터는 넘기지 않는다(F-222) */}
          <div className={styles.viewSwitch}>
            <SegmentedLinks
              items={[{ label: '목록' }, { label: '달력', to: calendarAddressOf(month), state: { listKey } }]}
            />
          </div>
        </div>
        {/* 달 넘기기에서 달 이름과 함께 밀리는 그 달 내용(합계 카드와 날짜 카드 목록, designer #772) */}
        <div className={styles.monthBody}>
          <MonthTransactions
            key={month}
            month={month}
            today={openedOn}
            highlight={highlight}
            onHighlightEnd={endHighlight}
            selected={selected}
            preventScrollReset={split}
          />
        </div>
      </div>
    </MainScreen>
  )
  // 오른쪽 칸은 MainScreen 안에 그려지므로 칸의 상세도 이것을 받는다
  return <DetailPaneContext value={detailPane}>{page}</DetailPaneContext>
}

function isSelectable(month: string, { first, last }: { first: string; last: string }): boolean {
  return isMonth(month) && month >= first && month <= last
}

function addressOf(month: string): string {
  return `/transactions?month=${month}`
}

interface MonthTransactionsProps {
  month: string
  today: string
  /** 강조할 거래 id */
  highlight: string | undefined
  onHighlightEnd: () => void
  /** 넓은 화면 오른쪽 칸에 상세를 연 거래 id */
  selected: string | undefined
  /** 줄을 눌러도 스크롤을 옮기지 않는다(두 칸 배치) */
  preventScrollReset: boolean
}

/** 연결이 없을 때 저장 범위(최근 31일) 밖(F-908, 00-common 3.4) */
const OUT_OF_RANGE = '연결되면 볼 수 있어요'

/**
 * 합계와 목록 자리. 달마다 새로 그린다. 계좌와 카테고리 이름이 있어야 줄을 그릴 수 있어 함께 기다린다.
 * 보일 것은 이 순서로 고른다(00-common 4.3, 4.5, F-908).
 * - 서버의 그 달. 연결이 없거나 다시 받지 못했으면 기준 시각을 붙인다. 다음 쪽이 남았는데 연결이 없으면 기기의 최근 한 달이
 *   그 달에 걸칠 때 그것을 보이고, 아니면 목록 끝에 "연결되면 볼 수 있어요".
 * - 기기의 최근 한 달. 연결이 있고 받는 중이면 그 달을 다 덮을 때만 뼈대 대신 먼저 보인다. 연결이 없으면 일부(앞쪽, 사본의
 *   끝날 뒤)가 저장 범위 밖이어도 보이고 목록 끝에 "연결되면 볼 수 있어요"를, 연결된 채 받지 못했으면 다 덮을 때만 보인다.
 * - 연결이 없고 그 달이 저장 범위 밖이면 목록 자리에 "연결되면 볼 수 있어요", 기기에 남은 것이 없으면 불러오지 못함이다.
 */
function MonthTransactions(props: MonthTransactionsProps) {
  const { month } = props
  const ledger = useCurrentLedger()
  const list = useTransactionList(month)
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const accounts = useShown(accountsQuery, accountsKey(ledger.id), useKeptCopy(ledger.id, 'accounts', parseAccounts))
  const categories = useShown(categoriesQuery, categoriesKey(ledger.id), useKeptCopy(ledger.id, 'categories', parseCategories))
  // 최근 한 달은 홈이 받아 남긴다. 내역은 받아 둔 것이나 기기의 사본만 읽어 요청을 늘리지 않는다
  const lastMonth = useKeptLastMonth({ fetch: false })
  const online = useConnection() === 'online'
  const listReceivedAt = useReceivedAt(transactionListKey(ledger.id, month))
  const accountList = accounts.state === 'ready' ? accounts.data : undefined
  const categoryList = categories.state === 'ready' ? categories.data : undefined
  const names = useMemo(
    () => accountList && categoryList && nameBookOf(accountList, categoryList),
    [accountList, categoryList],
  )
  const keptMonth = useMemo(() => lastMonth && keptMonthOf(lastMonth.value, month), [lastMonth, month])

  // 다시 받는 동안에는 isError가 풀리므로 값이 없으면 이 화면에서 받아 본 적이 있는지로 본다
  const listFailed = list.data ? list.isError : list.isFetchedAfterMount
  const stale = !online || listFailed
  const shown = { ...props, names: names!, categories: categoryList! }

  if (names) {
    const pages = list.data?.pages
    if (pages && (!stale || !list.hasNextPage || !keptMonth)) {
      const rows = {
        items: pages.flatMap((page) => page.items),
        days: pages.flatMap((page) => page.days),
        totals: pages[0].totals ?? { income: 0, expense: 0 },
        complete: !list.hasNextPage,
        pages: pages.length,
      }
      return (
        <MonthContent
          {...shown}
          rows={rows}
          settled={!list.isFetching}
          basis={stale ? listReceivedAt : undefined}
          end={list.hasNextPage && !online ? 'out-of-range' : { list }}
        />
      )
    }
    if (keptMonth && (!keptMonth.partial || !online)) {
      return (
        <MonthContent
          {...shown}
          rows={{ ...keptMonth, complete: true }}
          settled
          basis={stale ? lastMonth!.receivedAt : undefined}
          end={keptMonth.partial ? 'out-of-range' : undefined}
        />
      )
    }
    if (!online && lastMonth && !keptMonth) return <OutOfRange inPlace />
  }
  const failed =
    [accounts, categories].some(({ state }) => state === 'failed') ||
    (names !== undefined && (online ? listFailed : lastMonth === null))
  if (failed) {
    const queries = [list, accountsQuery, categoriesQuery].filter((query) => !query.data && query.isFetchedAfterMount)
    return (
      <LoadFailureHere
        headingLevel={2}
        busy={queries.some((query) => query.isFetching)}
        onRetry={() => queries.forEach((query) => void query.refetch())}
      />
    )
  }
  return <TransactionListSkeleton />
}

/**
 * 연결이 없을 때 저장 범위 밖이다. 그 달의 일부가 밖이면 목록 끝에, 달 전체가 밖이면 목록 자리에 둔다(D-01 네트워크 오류).
 * 버튼은 없다. 연결이 돌아오면 그 달을 다시 받는다.
 */
function OutOfRange({ inPlace = false }: { inPlace?: boolean }) {
  // 목록 자리면 데이터 없음과 같은 자리와 모양이다(00-common 4.2). 채울 방법이 연결뿐이라 버튼이 없다
  return inPlace ? <EmptyState description={OUT_OF_RANGE} /> : <p className={styles.outOfRange}>{OUT_OF_RANGE}</p>
}

/** 그 달의 줄(서버 순서), 그날 합계, 그 달 합계(서버 값). 다음 쪽이 남았으면 complete가 아니다 */
interface MonthRows {
  items: ListedTransaction[]
  days: DayTotal[]
  totals: IncomeAndExpense
  complete: boolean
  /** 서버에서 받은 쪽 수(5.10). 기기의 사본이면 없다 */
  pages?: number
}

type TransactionListQuery = ReturnType<typeof useTransactionList>

interface MonthContentProps extends MonthTransactionsProps {
  rows: MonthRows
  names: NameBook
  categories: Category[]
  /** 받기가 끝났다. 저장 뒤 돌아왔으면 그 뒤의 목록에서 강조할 줄을 찾는다 */
  settled: boolean
  /** 합계 머리에 붙일 기준 시각(F-908). 연결이 있고 새로 받은 값이면 없다 */
  basis: number | undefined
  /** 목록 끝: 서버의 다음 쪽(5.10)이나 저장 범위 밖 안내(F-908). 없으면 둘 다 없다 */
  end: { list: TransactionListQuery } | 'out-of-range' | undefined
}

/**
 * 그 달의 줄과 합계. 이 기기에 쌓은 보내지 않은 입력을 같은 순서 규칙으로 섞는다(D-01 (8)(11)). 수입·지출 합계에는 그 달의
 * 보내지 않은 입력을 더하고(D-01 (4)), 그날 합계에는 보이는 보내지 않음 줄을 더한다(planner Q5).
 */
function MonthContent(props: MonthContentProps) {
  const { month, today, rows, names, categories, highlight, onHighlightEnd, selected, preventScrollReset, settled, basis, end } =
    props
  const pending = usePendingTransactions()
  const serverItems = rows.items
  const monthPending = useMemo(() => {
    const serverIds = new Set(serverItems.map(({ id }) => id.toLowerCase()))
    return pending
      .flatMap((item) => pendingRow(item, categories) ?? [])
      .filter((row) => monthOf(row.occurredOn) === month && !serverIds.has(row.id.toLowerCase()))
  }, [pending, categories, serverItems, month])
  const items = useMemo(() => mergeMonth(serverItems, monthPending, rows.complete), [serverItems, monthPending, rows.complete])
  // 날짜마다 그날 합계를 함께 둔다. 빠지며 접히는 날짜 카드도 빠지기 전 합계를 그대로 보인다
  const days = useMemo(() => {
    const dayTotals = withPendingDays(new Map(rows.days.map((day) => [day.date, day])), items)
    return groupByDate(items).map((group) => ({ ...group, total: dayTotals.get(group.date) }))
  }, [rows.days, items])
  // 목록 끝에서 다음 쪽을 받아 붙는 날짜 카드와 줄은 펴지지 않고 바로 놓인다(guide 7.5, #793)
  const nextPage = useNextPage(rows.pages, days)
  const totals = useMemo(() => {
    const added = pendingSums(monthPending)
    return { income: rows.totals.income + added.income, expense: rows.totals.expense + added.expense }
  }, [rows.totals, monthPending])
  const list = useRef<HTMLDivElement>(null)

  // 다시 받기가 끝난 뒤의 목록에 그 줄이 있으면 1초 동안 강조한다. 없으면 강조하지 않고 끝낸다
  const present = highlight !== undefined && items.some(({ id }) => id === highlight)
  useEffect(() => {
    if (highlight === undefined || !settled) return
    if (!present) {
      onHighlightEnd()
      return
    }
    const timer = setTimeout(onHighlightEnd, HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [highlight, settled, present, onHighlightEnd])
  const highlighted = present && settled ? highlight : undefined

  if (items.length === 0 && rows.complete && end !== 'out-of-range') {
    return (
      <>
        <Totals totals={totals} basis={basis} />
        <EmptyMonth month={month} today={today} />
      </>
    )
  }

  return (
    <>
      <Totals totals={totals} basis={basis} />
      {/* 날짜 카드와 그 안의 줄은 들어오고 빠질 때 펴지고 접힌다(guide 7.3) */}
      <div ref={list}>
        <FoldingItems items={days} keyOf={({ date }) => date} still={nextPage}>
          {(day) => (
            <div className={styles.dayCard}>
              <DayGroup
                date={day.date}
                today={today}
                total={day.total}
                items={day.items}
                names={names}
                highlighted={highlighted}
                selected={selected}
                preventScrollReset={preventScrollReset}
                headingLevel={2}
                card
                moving
                still={nextPage}
              />
            </div>
          )}
        </FoldingItems>
      </div>
      {end === 'out-of-range' ? <OutOfRange /> : end && <ListEnd list={end.list} rows={list} />}
    </>
  )
}

/**
 * 쪽 수가 늘어난 렌더(목록 끝에서 다음 쪽을 받았다)면 true다. 그 렌더의 shown으로 다시 그리는 동안 true로 남고, shown이 바뀌면
 * 꺼진다. 기기의 사본(쪽 수 없음)과 오가는 것과 다시 받기는 늘어난 것으로 보지 않는다.
 */
function useNextPage(pages: number | undefined, shown: unknown) {
  const [seen, setSeen] = useState<{ pages: number | undefined; shown?: unknown }>({ pages })
  if (pages === seen.pages) return shown === seen.shown
  const grew = pages !== undefined && seen.pages !== undefined && pages > seen.pages
  setSeen({ pages, shown: grew ? shown : undefined })
  return grew
}

/**
 * 그 달의 수입·지출 합계(서버 값에 보내지 않은 입력을 더한 것). 수입이 0원이면 부호와 강조색 없이 "0원"이다(0.2).
 * 연결이 없거나 새로 받지 못했으면 합계 머리 오른쪽에 기준 시각을 붙인다(D-01 네트워크 오류, N-03 (5)).
 */
function Totals({ totals, basis }: { totals: IncomeAndExpense; basis: number | undefined }) {
  return (
    <>
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      <TotalFigures totals={totals} />
    </>
  )
}

/** 합계 카드(guide 9.3). 머리 없는 카드다 */
function TotalFigures({ totals }: { totals: IncomeAndExpense }) {
  return (
    <div className={styles.totalsCard}>
      <Card>
        <dl className={styles.totals}>
          <TotalRow name="수입" amount={<Amount kind={totalKind('income', totals.income)} value={totals.income} />} />
          <TotalRow name="지출" amount={<Amount kind={totalKind('expense', totals.expense)} value={totals.expense} />} />
        </dl>
      </Card>
    </div>
  )
}

/** 합계 카드의 [이름(보조색) … 금액(제목 크기)] 한 쌍. 넓은 화면에서 여러 쌍을 한 줄에 모으므로 금액이 안 들어갈 때만 내린다 */
function TotalRow({ name, amount }: { name: string; amount: ReactNode }) {
  return (
    <AmountRow as="div" nameAs="dt" weight="total" wrap="fit" nameTone="secondary" className={styles.total} name={name} amount={amount} />
  )
}

function EmptyMonth({ month, today }: { month: string; today: string }) {
  const ledger = useCurrentLedger()
  return (
    <EmptyState description={`${formatMonth(month, today)}에 입력한 거래가 없어요`}>
      {canEdit(ledger) && (
        <ButtonLink kind="primary" to="/transactions/new" onClick={holdKeyboard}>
          거래 입력
        </ButtonLink>
      )}
    </EmptyState>
  )
}
