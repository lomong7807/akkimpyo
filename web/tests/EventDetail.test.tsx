import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { byAmount } from './support/amount'
import { meOf, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { untilOpened } from './support/dialog'
import { eventOf, startEvents, type Events } from './support/events'
import { installIntersectionObserver } from './support/intersection'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import { expenseOf } from './support/transactionList'
import { id, openApp, resetGlobals, startServer } from './support/transactionScreen'
import { resetViewport } from './support/viewport'

/*
 * 이벤트 상세(F-03)의 숫자(3)~(6), 묶인 거래(7)(9)~(11), 제외한 거래(14).
 * 계약 3절과 서버 #729(E3): GET /events/{id}, GET /events/{id}/transactions?membership=BOUND|EXCLUDED.
 */

const server = startMockServer()
let backend: Backend
let events: Events

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  ;({ backend } = startServer(server))
  events = startEvents(server, backend)
  installIntersectionObserver()
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

const jeju = eventOf('제주 여행', '2026-11-24 10:00', '2026-11-29 16:00', { totalAmount: 684500 })
const jejuRef = { id: jeju.id, name: jeju.name }

/** 숫자: 기간 밖에서 직접 넣은 2만 원은 하루 평균에서 뺀다((684,500 − 20,000) ÷ 6 = 110,750) */
const categories = [
  { categoryId: id.food, amount: 500000 },
  { categoryId: id.traffic, amount: 204500 },
  { categoryId: id.expenseNone, amount: -20000 },
]
const numbers = { ...jeju, days: 6, dailyAverage: 110750, outOfPeriodCount: 1, categories }

function spent(occurredOn: string, payee: string, amount: number, categoryId: string, membership: object) {
  return expenseOf({ occurredOn, payee, amount, categoryId, accountId: id.card }, { eventMode: 'AUTO', event: jejuRef, ...membership })
}

const pork = spent('2026-11-24', '흑돼지 식당', 120000, id.dining, { occurredTime: '12:30' })
const car = spent('2026-11-25', '렌터카', 204500, id.traffic, {})
const souvenir = spent('2026-11-30', '기념품 가게', 20000, id.expenseNone, { eventMode: 'INCLUDED' })
const store = spent('2026-11-26', '편의점', 8000, id.grocery, { eventMode: 'EXCLUDED', event: null })

const main = () => within(screen.getByRole('main'))
const headings = () => main().queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
const rowsOf = (name: string) => within(main().getByRole('region', { name })).getAllByRole('link')

function prepare(changes: { bound?: object[]; excluded?: object[]; numbers?: object } = {}) {
  events.items = [jeju]
  events.numbers[jeju.id] = { ...numbers, ...changes.numbers }
  events.bound = changes.bound ?? [pork, car, souvenir]
  events.excluded = changes.excluded ?? [store]
}

async function open(changes: Parameters<typeof prepare>[0] = {}) {
  prepare(changes)
  const opened = await openApp(`/events/${jeju.id}`)
  // 화면 조각을 받은 뒤 main이 바뀌므로 화면 전체에서 기다린다
  await screen.findByRole('heading', { level: 2, name: /^묶인 거래/ })
  return opened
}

function asViewer() {
  const me = meOf('user-1')
  backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
}

describe('이벤트 숫자(F-03 (3)~(6), F-406)', () => {
  it('총액, 하루 평균, 기간 밖 안내, 카테고리별 금액을 서버 값으로 보인다', async () => {
    await open()
    const numbersArea = within(main().getByRole('region', { name: '총액' }))
    expect(numbersArea.getAllByText(byAmount('684,500원'))).toHaveLength(2)
    expect(numbersArea.getByText('하루 평균')).toBeTruthy()
    expect(numbersArea.getByText(byAmount('110,750원'))).toBeTruthy()
    expect(numbersArea.getByText('기간 밖 거래 1건은 하루 평균에서 뺐어요')).toBeTruthy()
    // 일수도 서버 값이다
    expect(main().getByText('6일')).toBeTruthy()
    const categories = within(main().getByRole('region', { name: '카테고리별' })).getAllByRole('listitem')
    expect(categories.map((row) => row.textContent)).toEqual(['식비500,000원', '교통204,500원', '미분류-20,000원'])
  })

  it('받은 카테고리 목록에 없는 id는 미분류로 보인다', async () => {
    await open({ numbers: { categories: [{ categoryId: 'aaaaaaaa-0000-4000-8000-0000000000ff', amount: 30000 }] } })
    const rows = within(main().getByRole('region', { name: '카테고리별' })).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['미분류30,000원'])
  })

  it('기간 밖 거래가 없으면 안내가 없다', async () => {
    await open({ numbers: { outOfPeriodCount: 0 } })
    expect(main().queryByText(/하루 평균에서 뺐어요/)).toBeNull()
  })

  it('묶인 거래가 없으면 0원과 빈 안내를 보이고 카테고리별을 숨긴다', async () => {
    await open({ bound: [], excluded: [], numbers: { totalAmount: 0, dailyAverage: 0, outOfPeriodCount: 0, categories: [] } })
    // 총액은 큰 금액과 좁을 때의 작은 짝 둘이다(HeroAmount)
    expect(main().getAllByText(byAmount('0원'))).toHaveLength(3)
    expect(main().getByText('아직 묶인 거래가 없어요. 기간 안에 쓴 지출은 자동으로 묶여요.')).toBeTruthy()
    expect(headings()).toEqual(['총액', '묶인 거래 0건'])
  })
})

describe('불러오지 못함(F-03 예외 처리)', () => {
  it('숫자를 받지 못하면 그 자리에 다시 시도를 두고, 누르면 다시 받는다', async () => {
    prepare()
    events.detailResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openApp(`/events/${jeju.id}`)
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    expect(screen.getByText('불러오지 못했어요.')).toBeTruthy()
    events.detailResponse = undefined
    await user.click(retry)
    expect(await screen.findByRole('heading', { level: 2, name: '묶인 거래 3건' })).toBeTruthy()
  })

  it('그사이 지워진 이벤트(404)면 이벤트 목록을 다시 받아 찾을 수 없음이다', async () => {
    let lists = 0
    events.response = () => HttpResponse.json({ items: lists++ === 0 ? [jeju] : [] })
    await openApp(`/events/${jeju.id}`)
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })
})

describe('묶인 거래와 제외한 거래(F-03 (7)~(14), F-407)', () => {
  it('묶인 거래는 날짜 묶음으로 서버 순서대로 보이고 직접 넣은 줄에 칩을 붙인다', async () => {
    await open()
    expect(headings()).toEqual(['총액', '카테고리별', '묶인 거래 3건', '제외한 거래 1건'])
    const rows = rowsOf('묶인 거래 3건')
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([pork, car, souvenir].map((item) => `/transactions/${item.id}`))
    expect(within(rows[2]).getByText('직접 넣음')).toBeTruthy()
    expect(within(rows[0]).queryByText('직접 넣음')).toBeNull()
    expect(main().getByRole('heading', { level: 3, name: '11월 24일 (화)' })).toBeTruthy()
    expect(rowsOf('제외한 거래 1건').map((row) => row.getAttribute('href'))).toEqual([`/transactions/${store.id}`])
  })

  it('제외한 거래가 없으면 그 묶음이 없다', async () => {
    await open({ excluded: [] })
    expect(headings()).toEqual(['총액', '카테고리별', '묶인 거래 3건'])
  })

  it('보기 전용도 숫자와 두 목록을 같게 본다', async () => {
    asViewer()
    await open()
    expect(headings()).toEqual(['총액', '카테고리별', '묶인 거래 3건', '제외한 거래 1건'])
  })

  it('거래가 50건을 넘으면 다음 쪽까지 받아 모두 센다', async () => {
    events.pageSize = 2
    await open()
    expect(main().getByRole('heading', { level: 2, name: '묶인 거래 3건' })).toBeTruthy()
    expect(events.listQueries.filter((query) => query.includes('BOUND'))).toEqual([
      '?membership=BOUND&limit=50',
      '?membership=BOUND&limit=50&cursor=2',
    ])
  })
})

describe('줄 아래 동작(F-03 (12)(13), F-409, F-410)', () => {
  const press = (user: Awaited<ReturnType<typeof open>>['user'], name: string) =>
    user.click(main().getByRole('button', { name }))

  it('묶인 줄은 빼기, 직접 넣은 줄과 제외한 줄은 되돌리기이고 이름에 거래 제목과 금액을 붙인다', async () => {
    await open()
    expect(main().getByRole('button', { name: '흑돼지 식당 120,000원, 이벤트에서 빼기' })).toBeTruthy()
    expect(main().queryByRole('button', { name: '흑돼지 식당 120,000원, 자동으로 되돌리기' })).toBeNull()
    expect(main().getByRole('button', { name: '기념품 가게 20,000원, 이벤트에서 빼기' })).toBeTruthy()
    expect(main().getByRole('button', { name: '기념품 가게 20,000원, 자동으로 되돌리기' })).toBeTruthy()
    expect(main().getByRole('button', { name: '편의점 8,000원, 자동으로 되돌리기' })).toBeTruthy()
    expect(main().queryByRole('button', { name: '편의점 8,000원, 이벤트에서 빼기' })).toBeNull()
  })

  it('보기 전용이면 동작 버튼이 없다', async () => {
    asViewer()
    await open()
    expect(main().queryByRole('button', { name: /이벤트에서 빼기|자동으로 되돌리기/ })).toBeNull()
  })

  it('빼면 본 version으로 직접 제외를 보내고 토스트를 띄운 뒤 숫자와 목록을 다시 받는다', async () => {
    const { user } = await open()
    // 기간 안의 줄이라 서버에서 제외한 거래로 옮겨진다
    events.bound = [car, souvenir]
    events.excluded = [pork, store]
    await press(user, '흑돼지 식당 120,000원, 이벤트에서 빼기')
    expect(await screen.findByText('이벤트에서 뺐어요. 이제 어떤 이벤트에도 자동으로 묶이지 않아요.')).toBeTruthy()
    expect(events.changes).toEqual([{ id: pork.id, body: { version: 1, eventMode: 'EXCLUDED' } }])
    expect(await main().findByRole('heading', { level: 2, name: '묶인 거래 2건' })).toBeTruthy()
    expect(main().getByRole('heading', { level: 2, name: '제외한 거래 2건' })).toBeTruthy()
    // 누른 버튼은 줄과 함께 옮겨 사라지므로 초점은 그 줄이 있던 목록의 머리로 간다(designer #735)
    await waitFor(() => expect(document.activeElement).toBe(main().getByRole('heading', { level: 2, name: '묶인 거래 2건' })))
  })

  it('제외한 줄을 되돌리면 초점은 제외한 거래 머리로, 그 묶음이 없어지면 묶인 거래 머리로 간다', async () => {
    const { user } = await open({ excluded: [store, { ...car, eventMode: 'EXCLUDED', event: null }], bound: [pork, souvenir] })
    events.autoEvent = jejuRef
    events.bound = [pork, store, souvenir]
    events.excluded = [{ ...car, eventMode: 'EXCLUDED', event: null }]
    await press(user, '편의점 8,000원, 자동으로 되돌리기')
    const excludedHeading = await main().findByRole('heading', { level: 2, name: '제외한 거래 1건' })
    await waitFor(() => expect(document.activeElement).toBe(excludedHeading))
    events.bound = [pork, car, store, souvenir]
    events.excluded = []
    await press(user, '렌터카 204,500원, 자동으로 되돌리기')
    const boundHeading = await main().findByRole('heading', { level: 2, name: '묶인 거래 4건' })
    expect(headings()).not.toContain('제외한 거래 0건')
    await waitFor(() => expect(document.activeElement).toBe(boundHeading))
  })

  it('되돌린 뒤 다시 묶이면 응답의 이벤트 이름을, 아니면 속한 이벤트가 없다고 알린다', async () => {
    const { user } = await open()
    events.autoEvent = jejuRef
    await press(user, '편의점 8,000원, 자동으로 되돌리기')
    expect(await screen.findByText('자동으로 되돌렸어요. 지금은 제주 여행에 속해요.')).toBeTruthy()
    expect(events.changes).toEqual([{ id: store.id, body: { version: 1, eventMode: 'AUTO' } }])
    events.autoEvent = null
    await press(user, '기념품 가게 20,000원, 자동으로 되돌리기')
    expect(await screen.findByText('자동으로 되돌렸어요. 지금은 속한 이벤트가 없어요.')).toBeTruthy()
  })

  it('서버 오류면 그 줄 아래에 문구와 다시 시도를 두고, 다시 시도는 같은 동작을 보낸다', async () => {
    const { user } = await open()
    events.changeResponse = () => problem(500, 'INTERNAL_ERROR')
    await press(user, '렌터카 204,500원, 이벤트에서 빼기')
    expect(await main().findByText('문제가 생겨 이벤트에서 빼지 못했어요. 잠시 후 다시 시도해 주세요.')).toBeTruthy()
    events.changeResponse = undefined
    await press(user, '렌터카 204,500원, 다시 시도')
    expect(await screen.findByText(/^이벤트에서 뺐어요/)).toBeTruthy()
    expect(events.changes.map((change) => [change.id, change.body.eventMode])).toEqual([
      [car.id, 'EXCLUDED'],
      [car.id, 'EXCLUDED'],
    ])
  })

  it('연결이 없으면 동작 버튼을 누를 수 없다', async () => {
    await open()
    act(() => goOffline())
    const button = main().getByRole('button', { name: '흑돼지 식당 120,000원, 이벤트에서 빼기' })
    expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true)
  })

  it('다른 기기가 먼저 고쳤으면 충돌 판을 띄우고 다시 하기는 최신 version으로 보낸다', async () => {
    const { user } = await open()
    const current = { ...car, version: 3, amount: 210000, updatedAt: '2026-11-26T03:20:00.000Z' }
    events.changeResponse = (_, body) => (body.version === 1 ? problem(409, 'STALE_VERSION', { current }) : undefined)
    await press(user, '렌터카 204,500원, 이벤트에서 빼기')
    const board = await conflictBoard()
    expect(within(board).getByText('그래도 이벤트에서 뺄까요?')).toBeTruthy()
    expect(within(board).getByText(byAmount('210,000원'))).toBeTruthy()
    await user.click(within(board).getByRole('button', { name: '다시 하기' }))
    expect(await screen.findByText(/^이벤트에서 뺐어요/)).toBeTruthy()
    expect(events.changes.map((change) => change.body.version)).toEqual([1, 3])
  })

  it('먼저 고친 거래를 받지 못했으면 판 없이 줄 아래에 알리고 다시 받는다', async () => {
    const { user } = await open()
    events.changeResponse = () => problem(409, 'STALE_VERSION')
    const before = events.listQueries.length
    await press(user, '렌터카 204,500원, 이벤트에서 빼기')
    expect(await main().findByText('다른 기기에서 먼저 고쳤어요')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(events.listQueries.length).toBeGreaterThan(before))
    expect(main().getByRole('button', { name: '렌터카 204,500원, 다시 시도' })).toBeTruthy()
  })

  it('먼저 고친 거래가 휴지통에 있으면 판 없이 다시 받아 그 줄이 빠진다', async () => {
    const { user } = await open()
    const current = { ...car, version: 2, deletedAt: '2026-11-26T03:20:00.000Z', updatedAt: '2026-11-26T03:20:00.000Z' }
    events.changeResponse = () => problem(409, 'STALE_VERSION', { current })
    events.bound = [pork, souvenir]
    await press(user, '렌터카 204,500원, 이벤트에서 빼기')
    expect(await main().findByRole('heading', { level: 2, name: '묶인 거래 2건' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main().queryByRole('button', { name: /^렌터카/ })).toBeNull()
  })

  it('충돌 판을 닫으면 숫자와 목록을 다시 받는다', async () => {
    const { user } = await open()
    const current = { ...souvenir, version: 2, updatedAt: '2026-11-26T03:20:00.000Z' }
    events.changeResponse = () => problem(409, 'STALE_VERSION', { current })
    await press(user, '기념품 가게 20,000원, 자동으로 되돌리기')
    const board = await conflictBoard()
    expect(within(board).getByText('그래도 자동으로 되돌릴까요?')).toBeTruthy()
    const before = events.listQueries.length
    await user.click(within(board).getAllByRole('button', { name: '닫기' }).at(-1)!)
    await waitFor(() => expect(events.listQueries.length).toBeGreaterThan(before))
  })
})

/** N-04 동작 충돌 판이 다 열리기를 기다린다 */
async function conflictBoard() {
  await untilOpened()
  return screen.getByRole('dialog', { name: '다른 기기에서 먼저 고쳤어요' })
}
