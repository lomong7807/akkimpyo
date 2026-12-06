import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import Amount from '../../components/Amount'
import AmountRow from '../../components/AmountRow'
import { remainingName, totalKind } from '../../components/amountDisplay'
import { ButtonLink } from '../../components/Button'
import Card from '../../components/Card'
import CategoryGaugeList from '../../components/CategoryGaugeList'
import EmptyState from '../../components/EmptyState'
import HeroAmount from '../../components/HeroAmount'
import { holdKeyboard } from '../../components/keyboardBridge'
import MonthNavigation from '../../components/MonthNavigation'
import { MainScreen } from '../../components/Screen'
import StackedBar from '../../components/StackedBar'
import SwitchRow, { type SwitchItem } from '../../components/SwitchRow'
import Toggle from '../../components/Toggle'
import { useMovingNavigate } from '../../components/useMovingNavigate'
import { formatMonth, isSelectableMonth, monthOf, selectableMonths, today } from '../../lib/calendarDate'
import { parseCategories, type Category } from '../categories/categories'
import { categoryLookOf, uncategorizedLook } from '../categories/categoryLook'
import { categoriesKey, useCategories } from '../categories/useCategories'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { useKeptCopy } from '../me/ledgerCopy'
import { canEdit } from '../me/me'
import type { MonthlyStats, TopExpense } from './monthlyStats'
import MonthlyStatsSkeleton from './MonthlyStatsSkeleton'
import { monthlyStatsAddressOf } from './statsAddress'
import { useStatsMemory } from './statsMemory'
import { useEventExclusion } from './useEventExclusion'
import { monthlyStatsKey, useMonthlyStats } from './useMonthlyStats'
import styles from './MonthlyStats.module.css'

/** 통계 전환 줄의 이름 */
const MONTHLY = '월별'

/**
 * E-01 월별 통계(#242, F-301). 주소의 달(`?month=YYYY-MM`)을 보인다. 달이 없거나 고를 수 없는 달이면 기억한 달이나 기기의 오늘이
 * 속한 달로 바꿔 간다(E 공통의 기간 규칙). 하단 탭은 달 없이 오고, 홈의 합계는 이번 달을 담아 온다.
 * 계산은 서버가 한다(P-205). 통계는 기기에 저장하지 않는 읽기 화면이다(P-902, F-908, #238의 범위 밖 표).
 * 1B 임시: 전환 줄은 "월별" 칸 하나라 그리지 않는다(SwitchRow, designer #242). 카테고리 줄은 누를 수 없다(E-02는 1C, planner #102).
 * 보기 선택은 이벤트 지출 제외(F-305, #631)만 있고 할부 기준(3단계)은 아직 없다.
 */
export default function MonthlyStatsPage() {
  const memory = useStatsMemory()
  const exclusion = useEventExclusion()
  const navigateMoving = useMovingNavigate()
  const [searchParams] = useSearchParams()
  // 화면을 연 날의 오늘. 범위와 달 이름(올해인지)을 정한다
  const [openedOn] = useState(today)
  const range = selectableMonths(openedOn)
  const requested = searchParams.get('month')
  const month = isSelectableMonth(requested, range) ? requested : undefined

  useEffect(() => {
    if (month) memory.rememberMonth(month)
  }, [month, memory])

  if (!month) {
    const remembered = memory.month() ?? null
    const fallback = isSelectableMonth(remembered, range) ? remembered : monthOf(openedOn)
    return <Navigate to={monthlyStatsAddressOf(fallback)} replace />
  }

  // 달 넘기기는 다음 달이면 오른쪽에서, 앞 달이면 왼쪽에서 들어온다(guide 7.3, 내역·달력과 같다, #815)
  function move(to: string, months: -1 | 1) {
    navigateMoving(monthlyStatsAddressOf(to), months > 0 ? 'month-next' : 'month-previous', { replace: true })
  }

  // 1C에 카테고리(E-02), 연 단위(E-05) 칸이 더해지면 전환 줄이 보인다(F-311)
  const switchItems: SwitchItem[] = [{ label: MONTHLY, to: monthlyStatsAddressOf(month) }]

  return (
    <MainScreen title="통계">
      <div className={styles.stats}>
        <SwitchRow label="통계 화면" items={switchItems} current={MONTHLY} />
        <div className={styles.monthNavigation}>
          <MonthNavigation
            month={month}
            label={formatMonth(month, openedOn)}
            first={range.first}
            last={range.last}
            onMove={move}
            headingLevel={2}
          />
        </div>
        {/* 달 이동과 한 줄에 두지 않는다. 가운데 맞춘 달 이동이 스위치가 나타날 때 흔들리지 않게 한다(designer #631) */}
        {exclusion.shown && (
          <div className={styles.viewChoice}>
            <Toggle
              label="이벤트 지출 제외"
              checked={exclusion.on}
              onChange={(event) => exclusion.change(event.target.checked)}
            />
          </div>
        )}
        {/* 달 넘기기에서 달 이름과 함께 밀리는 그 달 내용(합계 카드부터 아래). 보기 선택은 그대로다(#815) */}
        <div className={styles.monthBody}>
          <MonthContent
            key={`${month} ${exclusion.on}`}
            month={month}
            excludeEvents={exclusion.on}
            today={openedOn}
          />
        </div>
      </div>
    </MainScreen>
  )
}

interface MonthContentProps {
  month: string
  /** 이벤트 지출을 뺀 통계인지(F-305) */
  excludeEvents: boolean
  today: string
}

/**
 * 그 달의 통계 자리. 달이나 보기 선택이 바뀔 때마다 새로 그린다. 카테고리 이름이 있어야 줄을 그릴 수 있어 함께 기다린다.
 * 통계는 기기에 남기지 않으므로 서버의 값만 보인다. 연결이 없거나 다시 받지 못했으면 받아 둔 값에 기준 시각을 붙이고, 받아 둔 값이
 * 없으면 불러오지 못함이다(useShown의 규칙). 카테고리 이름은 기기에 남긴 목록으로도 붙인다(카테고리는 기기에 저장한다).
 */
function MonthContent({ month, excludeEvents, today }: MonthContentProps) {
  const ledger = useCurrentLedger()
  const statsQuery = useMonthlyStats(month, excludeEvents)
  const categoriesQuery = useCategories()
  const stats = useShown(statsQuery, monthlyStatsKey(ledger.id, month, excludeEvents), null)
  const categories = useShown(categoriesQuery, categoriesKey(ledger.id), useKeptCopy(ledger.id, 'categories', parseCategories))

  if (stats.state === 'ready' && categories.state === 'ready') {
    return (
      <MonthFigures
        month={month}
        excludeEvents={excludeEvents}
        today={today}
        stats={stats.data}
        basis={stats.basis}
        categories={categories.data}
      />
    )
  }
  if (stats.state === 'failed' || categories.state === 'failed') {
    const queries = [statsQuery, categoriesQuery].filter((query) => !query.data && query.isFetchedAfterMount)
    return (
      <LoadFailureHere
        headingLevel={2}
        busy={queries.some((query) => query.isFetching)}
        onRetry={() => queries.forEach((query) => void query.refetch())}
      />
    )
  }
  return <MonthlyStatsSkeleton />
}

interface MonthFiguresProps {
  month: string
  excludeEvents: boolean
  today: string
  stats: MonthlyStats
  /** 합계 위에 붙일 기준 시각(F-908). 연결이 있고 새로 받은 값이면 없다 */
  basis: number | undefined
  categories: Category[]
}

function MonthFigures({ month, excludeEvents, today, stats, basis, categories }: MonthFiguresProps) {
  const monthName = formatMonth(month, today)
  const noTransactions = stats.income === 0 && stats.expense === 0 && stats.topExpenses.length === 0
  const top = useTopLooks(stats.topExpenses, categories)
  const topSum = top.reduce((sum, { amount }) => sum + amount, 0)
  return (
    <div className={styles.figures}>
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      <Card title={`${monthName} 지출`} tone="accent">
        {/* 켜져 있는 동안 늘 보인다(E 공통, P-409). 지출이 없어 빈 문장이 되어도 이 카드는 남는다 */}
        {excludeEvents && <p className={styles.excludedNote}>이벤트 지출을 뺀 금액이에요</p>}
        <HeroAmount kind={totalKind('expense', stats.expense)} value={stats.expense} />
        <div className={styles.spendingBar}>
          {/* 지출 합계가 0원 이하면 몫을 나눌 것이 없어 트랙만 둔다(designer 2026-12-01) */}
          <StackedBar segments={stats.expense > 0 ? top : []} rest={stats.expense - topSum} />
        </div>
      </Card>
      <Card>
        <Totals stats={stats} />
      </Card>
      {noTransactions && !excludeEvents ? (
        <NoTransactions monthName={monthName} />
      ) : top.length === 0 ? (
        // 수입만 있거나 환불이 더 커 지출이 0원 이하인 달(planner #242). 이벤트 지출을 빼고 있으면 거래가 없는 달도 이 자리이고,
        // 거래가 없는 것인지 모두 이벤트 지출인지 가릴 수 없어 "거래 입력" 없이 한 문장이다(E-01 데이터 없음, designer #631)
        <EmptyState
          description={excludeEvents ? `이벤트 지출을 빼면 ${monthName}에는 지출이 없어요` : `${monthName}에는 지출이 없어요`}
        />
      ) : (
        // 몫의 기준은 지출 합계다. 상위 밖의 카테고리가 순환불이라 상위 합이 더 크면 상위 합이다(designer 2026-12-01)
        <Card title="지출이 큰 카테고리">
          <CategoryGaugeList items={top} total={Math.max(stats.expense, topSum)} />
        </Card>
      )}
    </div>
  )
}

/**
 * 수입과 남은 돈(0.2의 색 규칙). 지출은 맨 위 카드의 큰 숫자라 여기에 두지 않는다(owner 2026-12-01). 수입이 0원이면 부호와
 * 강조색 없이 "0원"이다(홈, 내역과 같다). 남은 돈은 서버가 준 값이고 양수면 강조색과 "+", 0원이면 본문 글자색 "0원",
 * 음수면 이름이 "넘은 돈"이고 부호 없는 본문 글자색이다(시안 D D-6). 홈의 남은 돈(작성자 판단 37)과 달리 양수가 강조색이다.
 */
function Totals({ stats }: { stats: MonthlyStats }) {
  return (
    <dl className={styles.totals}>
      <TotalRow name="수입" amount={<Amount kind={totalKind('income', stats.income)} value={stats.income} />} />
      <TotalRow
        name={remainingName(stats.net)}
        amount={<Amount kind={stats.net > 0 ? 'income' : 'remaining'} value={stats.net} />}
      />
    </dl>
  )
}

/** 수입·남은 돈 카드의 [이름(보조색) … 금액(굵은 본문)] 한 쌍. 넓은 화면은 칸마다 이름 아래 금액이라 이름 자리를 넓히지 않는다 */
function TotalRow({ name, amount }: { name: string; amount: ReactNode }) {
  return <AmountRow as="div" nameAs="dt" wrap="fit" nameTone="secondary" className={styles.total} name={name} amount={amount} />
}

/** 거래가 없는 달. "거래 입력"은 거래 입력(D-04)을 지출로 연다. 보기 전용은 문장만이다. */
function NoTransactions({ monthName }: { monthName: string }) {
  const ledger = useCurrentLedger()
  return (
    <EmptyState description={`${monthName}에 입력한 거래가 없어요`}>
      {canEdit(ledger) && (
        <ButtonLink kind="primary" to="/transactions/new" onClick={holdKeyboard}>
          거래 입력
        </ButtonLink>
      )}
    </EmptyState>
  )
}

/**
 * (6)(7) 지출이 큰 카테고리(F-301)에 이름, 색, 아이콘을 붙인다. 서버가 준 순서(금액이 큰 순) 그대로다. 이름은 카테고리
 * 목록(#34)의 최상위 이름이고, 목록에 없는 id면 이름 자리를 비우고 회색 원이다(내역과 같다, planner #242).
 * "그 밖"(지출 합계 − 상위 합)은 같은 응답의 두 값을 빼므로 화면이 계산한다(#465).
 */
function useTopLooks(items: TopExpense[], categories: Category[]) {
  return useMemo(() => {
    const byId = new Map(categories.map((category) => [category.id, category]))
    return items.map(({ categoryId, amount }) => {
      const category = byId.get(categoryId)
      const look = category && !category.system ? categoryLookOf(category.kind, category.name) : uncategorizedLook
      return { name: category?.name ?? '', ...look, amount }
    })
  }, [items, categories])
}
