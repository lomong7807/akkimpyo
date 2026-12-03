import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { delayed, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { readCssRule } from './support/cssRule'
import { eventOf, startEvents } from './support/events'
import { startMockServer } from './support/mockServer'
import { startMonthlyStats, statsOf, type MonthlyStatsServer } from './support/monthlyStats'
import { passTime } from './support/testClock'
import { id, LEDGER, openApp, resetGlobals, startServer, type Opened } from './support/transactionScreen'
import { resetViewport } from './support/viewport'

/*
 * 통계의 이벤트 지출 제외(#631, W10, F-305, P-409). 05-screen-spec 02의 "E 그룹 공통"과 E-01 예외 처리, 계약 3절(통계 경로의
 * `excludeEvents`, 서버 #727). web의 통계 화면은 E-01뿐이라 월별 통계에서 본다. 화면 지침은 designer(#631).
 * - 스위치 "이벤트 지출 제외"는 장부에 이벤트가 하나 이상일 때만 달 이동 바로 아래에 있다.
 * - 켜면 `excludeEvents=true`로 받은 합계를 보이고 맨 위 카드 머리 아래에 "이벤트 지출을 뺀 금액이에요"를 늘 보인다.
 * - 켠 상태는 통계 화면 사이에서 이어지고 앱을 닫으면 꺼진다(메모리에만 있다).
 */

const CSS = 'src/features/stats/MonthlyStats.module.css'
const NOTE = '이벤트 지출을 뺀 금액이에요'
const failed = '불러오지 못했어요.'
const waitForConnection = '연결되면 자동으로 불러올게요.'

const server = startMockServer()
let backend: Backend
let stats: MonthlyStatsServer
let events: ReturnType<typeof startEvents>

/** 기기의 지금(서울 2026-11-26 목 12:30) */
const NOW = '2026-11-26T12:30:00+09:00'

beforeEach(() => {
  setDeviceClock(NOW)
  vi.stubGlobal('scrollTo', vi.fn())
  ;({ backend } = startServer(server))
  stats = startMonthlyStats(server, backend)
  events = startEvents(server, backend)
  events.items = [eventOf('제주 여행', '2026-11-19 10:00', '2026-11-22 18:00')]
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

/** 11월 전체와 이벤트 지출을 뺀 11월. 수입은 그대로다 */
function putNovember() {
  stats.months.set('2026-11', statsOf('2026-11', { income: 3200000, expense: 1245300, top: [[id.food, 412000]] }))
  stats.withoutEvents.set('2026-11', statsOf('2026-11', { income: 3200000, expense: 845300, top: [[id.food, 212000]] }))
}

const main = () => screen.getByRole('main')
const addressOf = ({ router }: Opened) => router.state.location.pathname + router.state.location.search
const styleOf = (element: Element) => getComputedStyle(element)
const tabBar = () => screen.getByRole('navigation', { name: '주 메뉴' })
const toggle = () => within(main()).getByRole<HTMLInputElement>('switch', { name: '이벤트 지출 제외' })
const queryToggle = () => within(main()).queryByRole<HTMLInputElement>('switch', { name: '이벤트 지출 제외' })
const monthHeading = () => main().querySelector<HTMLElement>('h2[aria-live="polite"]')!
/** 화면 읽기에 보이는 글. aria-hidden인 것은 뺀다 */
function shownText(element: Element): string {
  const copy = element.cloneNode(true) as Element
  copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
  return copy.textContent ?? ''
}
const spendingCard = (name = '11월 지출') => screen.getByRole('region', { name })
/** 맨 위 카드의 지출 합계(화면 읽기 글) */
const spending = (name?: string) => shownText(spendingCard(name).querySelector('[class*="hero"]')!)
const note = () => within(main()).queryByText(NOTE)
const totals = () => [...main().querySelectorAll('dt')].map((term) => [term.textContent, shownText(term.nextElementSibling!)])
const basis = () => within(main()).queryByText(/ 기준$/)
const failure = () => within(main()).queryByRole('heading', { level: 2, name: failed })
const last = () => stats.requests.at(-1)!

async function untilContent() {
  await waitFor(() => expect(screen.queryAllByText(/^(남은|넘은) 돈$/).length + screen.queryAllByText(failed).length).toBeGreaterThan(0))
}

/** 통계를 열고 이벤트 목록과 내용을 기다린다 */
async function openStats(path = '/stats/monthly?month=2026-11') {
  const opened = await openApp(path)
  await untilContent()
  await waitFor(() => expect(events.requests).toContain(LEDGER))
  // 이벤트 목록의 답이 화면에 닿을 때까지
  await act(async () => {})
  return opened
}

/** 스위치를 켜고(끄고) 새 합계를 기다린다 */
async function flip(opened: Opened, expected: string) {
  await opened.user.click(toggle())
  await waitFor(() => expect(spending()).toBe(expected))
}

describe('스위치가 보이는 때', () => {
  it('장부에 이벤트가 없으면 스위치가 없고 excludeEvents를 보내지 않는다', async () => {
    events.items = []
    putNovember()
    await openStats()
    expect(queryToggle()).toBeNull()
    expect(stats.requests).toEqual([{ ledgerId: LEDGER, month: '2026-11', names: ['month'] }])
  })

  it('이벤트가 하나 이상이면 달 이동 바로 아래에 꺼진 스위치 "이벤트 지출 제외"가 있고 처음에는 excludeEvents를 보내지 않는다', async () => {
    putNovember()
    await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    expect(toggle().checked).toBe(false)
    const navigation = monthHeading().parentElement!.parentElement!
    expect(navigation.nextElementSibling!.contains(toggle())).toBe(true)
    expect(stats.requests).toEqual([{ ledgerId: LEDGER, month: '2026-11', names: ['month'] }])
    expect(spending()).toBe('1,245,300원')
    expect(note()).toBeNull()
  })

  it('스위치는 공통 스위치 줄(이벤트 만들기의 "반복 거래 제외"와 같은 것)이고 도움말이 없다', async () => {
    putNovember()
    await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    expect(toggle().type).toBe('checkbox')
    expect(toggle().getAttribute('aria-describedby')).toBeNull()
    expect(toggle().closest('label')!.textContent).toBe('이벤트 지출 제외')
  })

  it('스위치 줄은 카드와 같은 폭이고(화면 여백 안) 아래 8px에 첫 카드다(designer #631)', () => {
    expect(readCssRule(CSS, '.viewChoice')).toContain('padding-inline: var(--bleed);')
    expect(readCssRule(CSS, '.figures')).toContain('margin-top: var(--space-8);')
  })
})

describe('켜고 끄기', () => {
  it('켜면 같은 달을 excludeEvents=true로 다시 받아 이벤트 지출을 뺀 합계를 보이고, 수입은 서버가 준 그대로다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    expect(toggle().checked).toBe(true)
    expect(last()).toEqual({ ledgerId: LEDGER, month: '2026-11', names: ['month', 'excludeEvents'], excludeEvents: 'true' })
    expect(totals()[0]).toEqual(['수입', '+3,200,000원'])
  })

  it('켜면 맨 위 카드 머리 바로 아래, 큰 숫자 위에 "이벤트 지출을 뺀 금액이에요"를 보조 글자색 캡션으로 보인다(designer #631)', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    const card = spendingCard()
    const line = within(card).getByText(NOTE)
    expect(line.previousElementSibling!.querySelector('h2')!.textContent).toBe('11월 지출')
    expect(line.nextElementSibling!.className).toMatch(/hero/)
    expect(styleOf(line).font).toBe('var(--text-caption)')
    expect(styleOf(line).color).toBe('var(--color-text-secondary)')
    expect(readCssRule(CSS, '.excludedNote')).toContain('margin: 0 0 var(--space-4);')
  })

  it('끄면 안내 문장이 사라지고 excludeEvents 없이 받은 합계로 돌아온다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    await flip(opened, '1,245,300원')
    expect(toggle().checked).toBe(false)
    expect(note()).toBeNull()
  })

  it('켜면 내용 자리만 뼈대이고 달 이동과 스위치는 그대로다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    const slow = delayed()
    stats.response = (month, excludeEvents) =>
      excludeEvents === 'true' ? slow.respond() : HttpResponse.json(statsOf(month!))
    await opened.user.click(toggle())
    await passTime(350)
    expect(screen.getByText('불러오고 있어요.')).toBeTruthy()
    expect(toggle().checked).toBe(true)
    expect(monthHeading().textContent).toBe('11월')
    slow.answer(HttpResponse.json(statsOf('2026-11', { expense: 1000 })))
    await waitFor(() => expect(spending()).toBe('1,000원'))
  })
})

describe('켜서 지출이 없을 때(E-01 데이터 없음)', () => {
  it('수입만 남으면 (6) 자리에 "이벤트 지출을 빼면 11월에는 지출이 없어요"만 있고 버튼이 없다', async () => {
    putNovember()
    stats.withoutEvents.set('2026-11', statsOf('2026-11', { income: 3200000 }))
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '0원')
    expect(within(main()).getByText('이벤트 지출을 빼면 11월에는 지출이 없어요')).toBeTruthy()
    expect(within(main()).queryByText('11월에는 지출이 없어요')).toBeNull()
    expect(within(main()).queryByRole('link', { name: '거래 입력' })).toBeNull()
  })

  it('거래가 없는 달도 같은 문장이고 "거래 입력"이 없다(designer #631)', async () => {
    putNovember()
    stats.withoutEvents.set('2026-11', statsOf('2026-11'))
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '0원')
    expect(within(main()).getByText('이벤트 지출을 빼면 11월에는 지출이 없어요')).toBeTruthy()
    expect(within(main()).queryByText('11월에 입력한 거래가 없어요')).toBeNull()
    expect(within(main()).queryByRole('link', { name: '거래 입력' })).toBeNull()
    expect(note()).not.toBeNull()
  })
})

describe('켠 상태를 기억하는 곳(E 그룹 공통, F-305)', () => {
  it('달을 옮겨도 켜져 있고 그 달을 excludeEvents=true로 받는다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    await opened.user.click(within(main()).getByRole('button', { name: '이전 달' }))
    await waitFor(() => expect(last().month).toBe('2026-10'))
    expect(last().excludeEvents).toBe('true')
    await waitFor(() => expect(spendingCard('10월 지출')).toBeTruthy())
    expect(toggle().checked).toBe(true)
    expect(within(spendingCard('10월 지출')).getByText(NOTE)).toBeTruthy()
  })

  it('다른 화면에 다녀와 하단 탭으로 와도 켜져 있다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    await act(() => opened.router.navigate('/more'))
    await opened.user.click(await waitFor(() => within(tabBar()).getByRole('link', { name: '통계' })))
    await waitFor(() => expect(addressOf(opened)).toBe('/stats/monthly?month=2026-11'))
    await waitFor(() => expect(spending()).toBe('845,300원'))
    expect(toggle().checked).toBe(true)
    expect(last().excludeEvents).toBe('true')
  })

  it('기기 저장소에 남기지 않는다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    const snapshot = () =>
      [localStorage, sessionStorage].map((storage) =>
        Object.keys(storage)
          .sort()
          .map((key) => `${key}=${storage.getItem(key)}`),
      )
    const before = snapshot()
    await flip(opened, '845,300원')
    await act(() => opened.router.navigate('/more'))
    expect(snapshot()).toEqual(before)
  })

  it('앱을 닫았다 다시 열면 꺼져 있다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    cleanup()
    await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    expect(toggle().checked).toBe(false)
    expect(spending()).toBe('1,245,300원')
    expect(last().excludeEvents).toBeUndefined()
  })

  it('켠 채로 장부의 이벤트가 모두 없어지면 스위치와 안내가 사라지고 excludeEvents 없이 받는다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    await flip(opened, '845,300원')
    await act(() => opened.router.navigate('/more'))
    events.items = []
    await act(() => opened.router.navigate('/stats/monthly?month=2026-11'))
    await waitFor(() => expect(queryToggle()).toBeNull())
    await waitFor(() => expect(spending()).toBe('1,245,300원'))
    expect(note()).toBeNull()
    expect(last().excludeEvents).toBeUndefined()
  })
})

describe('연결이 없을 때(E 그룹 공통, designer #631)', () => {
  it('켜면 내용 자리에 "불러오지 못했어요."와 "연결되면 자동으로 불러올게요."이고, 다시 끄면 받아 둔 합계를 기준 시각과 함께 바로 보인다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    act(() => goOffline())
    const before = stats.requests.length
    await opened.user.click(toggle())
    await waitFor(() => expect(failure()).toBeTruthy())
    expect(within(main()).getByText(waitForConnection)).toBeTruthy()
    await opened.user.click(toggle())
    expect(toggle().checked).toBe(false)
    expect(spending()).toBe('1,245,300원')
    expect(basis()!.textContent).toBe('12:30 기준')
    expect(note()).toBeNull()
    expect(stats.requests).toHaveLength(before)
  })

  it('연결이 없을 때 켜 두면 연결이 돌아올 때 이벤트 지출을 뺀 합계를 저절로 받는다', async () => {
    putNovember()
    const opened = await openStats()
    await waitFor(() => expect(queryToggle()).not.toBeNull())
    act(() => goOffline())
    await opened.user.click(toggle())
    await waitFor(() => expect(failure()).toBeTruthy())
    act(() => goOnline())
    await waitFor(() => expect(spending()).toBe('845,300원'))
    expect(last().excludeEvents).toBe('true')
    expect(note()).not.toBeNull()
  })
})
