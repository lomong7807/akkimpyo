import { useMemo, useState, type ReactNode } from 'react'
import Amount from '../../components/Amount'
import AmountRow, { AmountRowSkeleton } from '../../components/AmountRow'
import { amountText, remainingName, totalKind } from '../../components/amountDisplay'
import { ButtonLink } from '../../components/Button'
import Card from '../../components/Card'
import EmptyState from '../../components/EmptyState'
import HeroAmount from '../../components/HeroAmount'
import Icon from '../../components/Icon'
import LoadFailure from '../../components/LoadFailure'
import { CaretRight } from '../../components/icons'
import { holdKeyboard } from '../../components/keyboardBridge'
import { MainScreen } from '../../components/Screen'
import { LoadingStatus, SkeletonBar, SkeletonSpace } from '../../components/Skeleton'
import { useLoadingMessage } from '../../components/useLoadingMessage'
import { useWideScreen } from '../../components/wideScreen'
import { formatAmount } from '../../lib/amountText'
import { formatMonth, monthOf, today } from '../../lib/calendarDate'
import { basisText } from '../../lib/timeText'
import { parseAccounts, type Account } from '../accounts/accounts'
import { accountSumsOf, type AccountSums } from '../accounts/accountSums'
import { accountTypeNames } from '../accounts/accountTypeNames'
import { accountsKey, useAccounts } from '../accounts/useAccounts'
import { parseCategories, type Category } from '../categories/categories'
import { categoriesKey, useCategories } from '../categories/useCategories'
import BasisTime from '../connection/BasisTime'
import { useShown, type Shown } from '../connection/deviceFirst'
import { useConnection } from '../connection/useConnection'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { useKeptCopy, type Kept } from '../me/ledgerCopy'
import { canEdit } from '../me/me'
import { monthlyStatsAddressOf } from '../stats/statsAddress'
import { DayGroup } from '../transactions/DayGroup'
import { groupByDate } from '../transactions/groupByDate'
import { useKeptLastMonth, type LastMonth } from '../transactions/lastMonth'
import { nameBookOf, type NameBook } from '../transactions/listedText'
import {
  mergeRecent,
  pendingCountInMonth,
  pendingRow,
  usePendingTransactions,
  withPendingDays,
} from '../transactions/pendingTransactions'
import {
  monthTotalsKey,
  recentTransactionsKey,
  useMonthTotals,
  useRecentTransactions,
} from '../transactions/transactionListQueries'
import { DayHeadSkeleton, RowsSkeleton } from '../transactions/TransactionListSkeleton'
import { RECENT_COUNT, type IncomeAndExpense, type RecentTransactions } from '../transactions/transactions'
import OneLineInput from './OneLineInput'
import styles from './Home.module.css'

/** 구역이 기다리는 서버 조회. 불러오지 못했을 때 받지 못한 것만 다시 받는다 */
interface SectionQuery {
  data: unknown
  isFetching: boolean
  refetch: () => Promise<unknown>
}

/** 구역의 상태. 구역마다 따로 정하므로 한 구역이 실패해도 다른 구역은 그대로다. */
type SectionState = Shown<unknown>['state']

/** 여러 값을 함께 기다리는 구역(최근 거래는 계좌와 카테고리 이름이 있어야 줄을 그린다) */
function stateOf(shown: Shown<unknown>[]): SectionState {
  if (shown.every(({ state }) => state === 'ready')) return 'ready'
  return shown.some(({ state }) => state === 'failed') ? 'failed' : 'loading'
}

/** 보이는 값의 기준 시각(없으면 없다) */
function basisOf<T>(shown: Shown<T>): number | undefined {
  return shown.state === 'ready' ? shown.basis : undefined
}

/**
 * 기기의 최근 한 달에서 그 값만 고른다. 최근 한 달을 읽는 중이면 없고(undefined), 없거나 고를 값이 없으면 null이다.
 * 받은 시각은 최근 한 달의 것이다.
 */
function keptFrom<T>(kept: Kept<LastMonth> | null | undefined, pick: (value: LastMonth) => T | undefined): Kept<T> | null | undefined {
  if (!kept) return kept
  const value = pick(kept.value)
  return value === undefined ? null : { value, receivedAt: kept.receivedAt }
}

/**
 * C-01 홈. 이번 달 합계, 계좌 잔액, 최근 거래를 구역마다 따로 받아 보인다.
 * 기기에 남긴 값(최근 한 달, 계좌, 카테고리)이 있으면 받는 동안 뼈대 대신 먼저 보이고(00-common 4.5), 연결이 없거나 새로 받지
 * 못하면 그 값을 기준 시각과 함께 보인다(F-908, P-902). 합계와 잔액은 마지막으로 서버와 맞춘 값이라 보내지 않은 입력을 넣지 않는다.
 * 홈을 열면 최근 한 달을 받아 기기에 남긴다(#238).
 * 한 줄 입력(C-01 (1), #233)은 보기 전용에게는 없다. 이번 달 합계를 누르면 이번 달 월별 통계(E-01, #242)다.
 * 1A 임시: 숨긴 계좌가 없다.
 * 예산·진행 중 이벤트·확인할 거래는 2·3단계다.
 * 큰 제목 "홈"은 어느 폭이든 화면 읽기에만 둔다(시안 E E-1, #783).
 * 휴대폰 배치는 이번 달 합계, 한 줄 입력, 계좌 잔액, 최근 거래 순서다(시안 D D-1, #526). 넓은 화면은 1:1 두 칸이다: 왼쪽에 합계와
 * 계좌 잔액, 오른쪽에 카드 없는 한 줄 입력과 그 아래 최근 거래(guide 9.2, 시안 E). 칸마다 묶음(column)을 두어 두 칸의 높이를
 * 서로 묶지 않는다(오른쪽에 결과 확인 D-05가 펼쳐져도 왼쪽 카드 사이가 벌어지지 않는다). 휴대폰 배치에서는 묶음이 없는 것처럼
 * 한 줄로 쌓는다(display: contents). 키보드와 화면 읽기 순서가 보이는 순서와 같도록 계좌 잔액의 자리를 폭에 따라 바꾼다.
 */
export default function HomePage() {
  // 화면을 연 날의 오늘. 이번 달(기기의 오늘이 속한 달, planner 결정 2026-11-25)과 날짜 이름(올해인지)을 정한다
  const [openedOn] = useState(today)
  const month = monthOf(openedOn)
  const ledger = useCurrentLedger()
  const wide = useWideScreen()
  const totals = useMonthTotals(month)
  const accounts = useAccounts()
  const categories = useCategories()
  const recent = useRecentTransactions()
  const lastMonth = useKeptLastMonth()
  const message = useLoadingMessage()

  const keptTotals = useMemo(
    () => keptFrom(lastMonth, (kept) => kept.months.find((each) => each.month === month)?.totals),
    [lastMonth, month],
  )
  const keptRecent = useMemo(() => keptFrom(lastMonth, ({ items, days }) => ({ items, days })), [lastMonth])
  const shown = {
    totals: useShown(totals, monthTotalsKey(ledger.id, month), keptTotals),
    accounts: useShown(accounts, accountsKey(ledger.id), useKeptCopy(ledger.id, 'accounts', parseAccounts)),
    categories: useShown(categories, categoriesKey(ledger.id), useKeptCopy(ledger.id, 'categories', parseCategories)),
    recent: useShown(recent, recentTransactionsKey(ledger.id), keptRecent),
  }
  const states = {
    totals: shown.totals.state,
    accounts: shown.accounts.state,
    recent: stateOf([shown.recent, shown.accounts, shown.categories]),
  }
  const loading = Object.values(states).includes('loading')
  const skeletonShown = message !== undefined
  const dataOf = <T,>(each: Shown<T>) => (each.state === 'ready' ? each.data : undefined)

  const monthTotals = (
    <MonthTotals
      month={month}
      label={`${formatMonth(month, openedOn)}에 쓴 돈`}
      totals={dataOf(shown.totals)}
      basis={basisOf(shown.totals)}
      state={states.totals}
      queries={[totals]}
      skeletonShown={skeletonShown}
    />
  )
  const accountBalances = (
    <div key="accounts">
      <AccountBalances
        accounts={dataOf(shown.accounts)}
        basis={basisOf(shown.accounts)}
        state={states.accounts}
        queries={[accounts]}
        skeletonShown={skeletonShown}
      />
    </div>
  )
  return (
    <MainScreen title="홈" titleHidden mark>
      {/* 뼈대는 구역마다 있지만 화면 읽기에는 한 번만 알린다 */}
      <LoadingStatus message={loading ? message : undefined} />
      <div className={styles.home}>
        <div className={styles.column}>
          <div key="totals">{monthTotals}</div>
          {wide && accountBalances}
        </div>
        {/*
         * 한 줄 입력은 늘 오른쪽 묶음의 맨 앞, 같은 key에 두어 폭이 바뀌어도 옮기지 않는다(쓰던 글, 초점, 한글 조합, 화상 키보드가
         * 그대로다). 자리를 바꾸는 것은 상태가 없는 계좌 잔액 카드이고 다시 그린다
         */}
        <div className={styles.column}>
          {canEdit(ledger) && <OneLineInput key="one-line" />}
          {!wide && accountBalances}
          <div key="recent">
            <RecentSection
            today={openedOn}
            recent={dataOf(shown.recent)}
            accounts={dataOf(shown.accounts)}
            categories={dataOf(shown.categories)}
            state={states.recent}
              queries={[recent, accounts, categories]}
              skeletonShown={skeletonShown}
            />
          </div>
        </div>
      </div>
    </MainScreen>
  )
}

interface SectionProps {
  state: SectionState
  queries: SectionQuery[]
  /** 뼈대를 보일 때가 됐는지(300ms, useLoadingMessage) */
  skeletonShown: boolean
}

/**
 * 카드 머리 오른쪽의 기준 시각(N-03 (5)), 계좌 잔액의 모든 계좌 합계(total), 링크 카드의 이동 화살표. 큰 글자에서 머리 줄이
 * 넘치면 셋이 한 묶음으로 다음 줄 오른쪽으로 간다
 */
function HeadAction({ basis, caret, total }: { basis: number | undefined; caret?: boolean; total?: ReactNode }) {
  return (
    <span className={styles.headEnd}>
      {basis !== undefined && <BasisTime at={basis} className={styles.basis} />}
      {total}
      {caret && (
        <span className={styles.caret}>
          <Icon icon={CaretRight} size={20} />
        </span>
      )}
    </span>
  )
}

/**
 * 구역을 불러오지 못했고 기기에 남은 값도 없다. 00-common 4.3의 읽기 화면 문구와 "다시 시도"를 구역 안에 왼쪽 정렬로 작게 둔다
 * (머리 줄은 남는다). "다시 시도"는 이 구역이 기다리는 것 가운데 받지 못한 것만 다시 받는다. 연결이 없으면 버튼 없이
 * "연결되면 자동으로 불러올게요."이고, 연결이 돌아오면 저절로 다시 받는다(F-908).
 */
function SectionFailure({ queries }: { queries: SectionQuery[] }) {
  const offline = useConnection() === 'offline'
  function retry() {
    queries.filter((query) => query.data === undefined).forEach((query) => void query.refetch())
  }
  return (
    <LoadFailure
      size="card"
      offline={offline}
      busy={queries.some((query) => query.isFetching)}
      onRetry={retry}
    />
  )
}

interface MonthTotalsProps extends SectionProps {
  /** 이번 달(`YYYY-MM`) */
  month: string
  /** 머리 줄 "{달}월에 쓴 돈" */
  label: string
  totals: IncomeAndExpense | undefined
  basis: number | undefined
}

/**
 * (2) 이번 달 합계(F-111). 지출만 큰 숫자이고 수입과 남은 돈(음수면 넘은 돈)은 그 아래 줄이다(designer 결정 14, 시안 D D-6).
 * 머리 줄 "{달}월에 쓴 돈"은 작은 보조 글자이고(quietTitle) 큰 숫자의 이름이다. "지출" 이름은 화면 읽기에만 둔다(시안 E, #783).
 * 보내지 않은 입력은 합계에 더하지 않으므로(작성자 판단 43), 이번 달에 1건 이상이면 남은 돈 아래에 그 건수를 알린다. 같은
 * 화면의 그날 합계(보이는 보내지 않음 줄을 더함)와 다른 까닭을 그 자리에서 알린다(designer #234 B). 그 알림만 누를 곳은 없다(#236).
 * 합계가 보이면 구역 전체가 이번 달 월별 통계(E-01)로 가는 링크 하나다(planner 2026-11-25, #242). 모양은 계좌 잔액과 같고
 * 링크 이름에 머리 줄과 지출, 수입, 남은 돈, 기준 시각, 보내지 않은 입력 알림을 차례로 담는다(designer #242).
 * 바탕은 강조 바탕(tone="accent", 시안 C, guide 2.2)이다. 불러오는 중과 실패도 같은 바탕이라 다 받았을 때 바탕이 바뀌지 않는다(designer #466).
 */
function MonthTotals({ month, label, totals, basis, state, queries, skeletonShown }: MonthTotalsProps) {
  const pending = usePendingTransactions()
  const pendingCount = useMemo(() => pendingCountInMonth(pending, month), [pending, month])
  if (state === 'ready') {
    const remaining = totals!.income - totals!.expense
    const pendingNote = pendingCount > 0 ? `보내지 않은 입력 ${pendingCount}건은 아직 합계에 없어요` : undefined
    const name = [
      `${label} ${wonOf(totals!.expense)}`,
      `수입 ${totals!.income > 0 ? '+' : ''}${wonOf(totals!.income)}`,
      `${remainingName(remaining)} ${amountText('remaining', remaining)}`,
      basis === undefined ? undefined : basisText(basis),
      pendingNote,
    ]
      .filter((part) => part !== undefined)
      .join(', ')
    return (
      <Card
        title={label}
        quietTitle
        tone="accent"
        to={monthlyStatsAddressOf(month)}
        label={name}
        action={<HeadAction basis={basis} caret />}
      >
        <Figures totals={totals!} />
        {pendingNote && <p className={styles.pendingNote}>{pendingNote}</p>}
      </Card>
    )
  }
  return (
    <Card title={label} quietTitle tone="accent" action={<HeadAction basis={basis} />}>
      {state === 'failed' && <SectionFailure queries={queries} />}
      {state === 'loading' && (
        <SkeletonSpace shown={skeletonShown}>
          <FiguresSkeleton />
        </SkeletonSpace>
      )}
    </Card>
  )
}

/**
 * 지출(큰 숫자), 수입, 남은 돈. 수입이 0원이면 부호와 강조색 없이 "0원"이다(내역의 합계와 같다). 음수인 합계(환불이 더 큰 달)는
 * 본문 글자색과 "-"다(totalKind, #390). 남은 돈은 본문 글자색이고 양수에 "+"를 붙이며(작성자 판단 37), 음수면 이름이
 * "넘은 돈"이고 부호가 없다(시안 D D-6).
 * 큰 숫자는 공통 HeroAmount가 지출의 값 칸(dd) 자체로 그린다. 칸 폭을 넘으면 text-title로 내리고(L-12), 작은 짝은 화면 읽기에 숨긴다.
 */
function Figures({ totals }: { totals: IncomeAndExpense }) {
  const remaining = totals.income - totals.expense
  return (
    <dl className={styles.summary}>
      <div className={styles.spending}>
        <dt className={styles.hidden}>지출</dt>
        <HeroAmount as="dd" kind={totalKind('expense', totals.expense)} value={totals.expense} />
      </div>
      <div className={styles.figure}>
        <dt className={styles.figureName}>수입</dt>
        <dd className={styles.figureAmount}>
          <Amount kind={totalKind('income', totals.income)} value={totals.income} />
        </dd>
      </div>
      <div className={styles.figure}>
        <dt className={styles.figureName}>{remainingName(remaining)}</dt>
        <dd className={styles.figureAmount}>
          <Amount kind="remaining" value={remaining} />
        </dd>
      </div>
    </dl>
  )
}

/** 합계의 뼈대: 이름, 큰 숫자, 두 줄. 실제와 같은 CSS로 놓아 내용으로 바뀔 때 밀리지 않는다. */
function FiguresSkeleton() {
  return (
    <div className={styles.summary}>
      <div className={styles.spending}>
        <div className={styles.skeletonLine}>
          <SkeletonBar kind="name" text="label" />
        </div>
        <div className={`${styles.skeletonLine} ${styles.heroLine}`}>
          <SkeletonBar kind="name" text="hero" />
        </div>
      </div>
      {[0, 1].map((index) => (
        <div key={index} className={styles.figure}>
          <SkeletonBar kind="name" text="label" />
          <SkeletonBar kind="amount" text="body" />
        </div>
      ))}
    </div>
  )
}

interface AccountBalancesProps extends SectionProps {
  accounts: Account[] | undefined
  basis: number | undefined
}

/**
 * (5) 계좌 잔액 요약(F-112, P-220). 머리 줄 화살표 바로 왼쪽에 모든 계좌 합계(text-card-title, 숨긴 계좌 포함, 이름은 화면
 * 읽기에만), 카드 안에는 머리 줄 아래 16px부터 종류별 합계(숨긴 계좌 제외, 보이는 계좌가 없는 종류는 숨김)와 숨긴 계좌가 있으면
 * "숨긴 계좌" 합계 한 줄. 시안 D D-3, 시안 E(#783).
 * 구역 전체가 계좌 목록(G-01)으로 가는 링크 하나다. 계좌 목록 화면과 같은 캐시를 쓴다.
 */
function AccountBalances({ accounts, basis, state, queries, skeletonShown }: AccountBalancesProps) {
  if (state === 'ready' && accounts!.length > 0) {
    const sums = accountSumsOf(accounts!)
    // 링크의 이름이 안의 글을 대신하므로 기준 시각도 이름에 넣는다
    const name = `계좌 잔액, 모든 계좌 합계 ${wonOf(sums.total)}${basis === undefined ? '' : `, ${basisText(basis)}`}`
    return (
      <Card
        title="계좌 잔액"
        to="/accounts"
        label={name}
        action={
          <HeadAction
            basis={basis}
            caret
            total={
              <span className={styles.headTotal}>
                <span className={styles.hidden}>모든 계좌 합계 </span>
                <Amount kind="balance" value={sums.total} />
              </span>
            }
          />
        }
      >
        <Balances sums={sums} />
      </Card>
    )
  }
  return (
    <Card title="계좌 잔액" action={<HeadAction basis={basis} />}>
      {state === 'ready' && <p className={styles.none}>계좌가 없어요</p>}
      {state === 'failed' && <SectionFailure queries={queries} />}
      {state === 'loading' && (
        <SkeletonSpace shown={skeletonShown}>
          <BalancesSkeleton />
        </SkeletonSpace>
      )}
    </Card>
  )
}

/** 이름·금액 줄(AmountRow)을 정의 목록의 한 쌍으로 놓는다. 큰 글자에서 금액이 다음 줄 오른쪽으로 내려간다(guide 10.5) */
function Balances({ sums }: { sums: AccountSums }) {
  const rows = [
    ...sums.kinds.map(({ type, sum }) => ({ key: type, name: accountTypeNames[type], sum })),
    ...(sums.hidden.accounts.length > 0 ? [{ key: 'hidden', name: '숨긴 계좌', sum: sums.hidden.sum }] : []),
  ]
  return (
    <dl className={styles.sums}>
      {rows.map((row) => (
        <AmountRow
          key={row.key}
          as="div"
          nameAs="dt"
          nameTone="secondary"
          className={styles.balanceKind}
          name={row.name}
          amount={<Amount kind="balance" value={row.sum} />}
        />
      ))}
    </dl>
  )
}

/** 계좌 잔액의 뼈대: 종류 줄 셋. 실제 줄과 같은 선택지라 내용으로 바뀔 때 밀리지 않는다 */
function BalancesSkeleton() {
  return (
    <div className={styles.sums}>
      {[0, 1, 2].map((index) => (
        <AmountRowSkeleton key={index} className={styles.balanceKind} />
      ))}
    </div>
  )
}

/** 링크 이름에 넣는 금액. 화면의 잔액과 같은 글자다("-612,400원"). */
function wonOf(value: number): string {
  return `${formatAmount(Math.abs(value), value < 0)}원`
}

interface RecentSectionProps extends SectionProps {
  today: string
  recent: RecentTransactions | undefined
  accounts: Account[] | undefined
  categories: Category[] | undefined
}

/**
 * (7)~(9) 최근 거래(F-113). 장부 전체에서 가장 최근 10건을 내역과 같은 날짜 묶음 머리와 거래 줄로 보인다. 날짜 묶음 머리의
 * 합계는 그날 전체다(작성자 판단 41). 저장하고 돌아와도 줄을 강조하지 않는다(C-01에 없다).
 */
function RecentSection({ today, recent, accounts, categories, state, queries, skeletonShown }: RecentSectionProps) {
  const names = useMemo(
    () => accounts && categories && nameBookOf(accounts, categories),
    [accounts, categories],
  )
  return (
    <Card title="최근 거래" action={<AllTransactionsLink />}>
      {state === 'ready' && <RecentList today={today} recent={recent!} names={names!} categories={categories!} />}
      {state === 'failed' && <SectionFailure queries={queries} />}
      {state === 'loading' && (
        <SkeletonSpace shown={skeletonShown}>
          <DayHeadSkeleton onCard />
          <RowsSkeleton count={3} />
        </SkeletonSpace>
      )}
    </Card>
  )
}

/** 카드 머리 오른쪽의 "모두 보기". 글자를 내용 오른쪽 선에 맞추고, 44px 누름 영역이 머리 높이를 늘리지 않는다. */
function AllTransactionsLink() {
  return (
    <div className={styles.headAction}>
      <ButtonLink kind="text" to="/transactions">
        <span className={styles.actionLabel}>
          모두 보기
          <Icon icon={CaretRight} size={20} />
        </span>
      </ButtonLink>
    </div>
  )
}

interface RecentListProps {
  today: string
  recent: RecentTransactions
  names: NameBook
  categories: Category[]
}

/**
 * 최근 거래의 줄. 이 기기에 쌓은 보내지 않은 입력을 같은 순서 규칙으로 섞어 위에서 10건을 보이고(C-01 (10), planner Q6),
 * 그날 합계에는 보이는 보내지 않음 줄을 더한다(planner Q5). 이번 달 합계와 계좌 잔액에는 더하지 않는다(작성자 판단 43).
 */
function RecentList({ today, recent, names, categories }: RecentListProps) {
  const pending = usePendingTransactions()
  const items = useMemo(() => {
    const rows = pending.flatMap((item) => pendingRow(item, categories) ?? [])
    return mergeRecent(recent.items, rows, today, RECENT_COUNT)
  }, [pending, categories, recent.items, today])
  const groups = useMemo(() => groupByDate(items), [items])
  const dayTotals = useMemo(
    () => withPendingDays(new Map(recent.days.map((day) => [day.date, day])), items),
    [recent.days, items],
  )
  if (groups.length === 0) return <NoTransactions />
  return (
    <div>
      {groups.map((group) => (
        <DayGroup
          key={group.date}
          date={group.date}
          today={today}
          total={dayTotals.get(group.date)}
          items={group.items}
          names={names}
          headingLevel={3}
          onCard
        />
      ))}
    </div>
  )
}

/** 장부에 거래가 없다(00-common 4.2). 보기 전용에게는 할 수 없는 행동을 권하지 않는다. */
function NoTransactions() {
  const ledger = useCurrentLedger()
  return (
    <div>
      {canEdit(ledger) ? (
        <EmptyState description="거래를 입력하면 여기에 보여요">
          <ButtonLink kind="primary" to="/transactions/new" onClick={holdKeyboard}>
            거래 입력
          </ButtonLink>
        </EmptyState>
      ) : (
        <EmptyState description="아직 거래가 없어요" />
      )}
    </div>
  )
}
