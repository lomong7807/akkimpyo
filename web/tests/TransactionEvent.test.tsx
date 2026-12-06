import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meOf, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { untilOpened } from './support/dialog'
import { goOffline } from './support/connection'
import { eventOf, startEvents, type Events } from './support/events'
import { installIntersectionObserver } from './support/intersection'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import { startTransactionDetail, type TransactionDetailServer } from './support/transactionDetail'
import { expenseOf, incomeOf, startTransactionList, type TransactionList } from './support/transactionList'
import { id, openApp, resetGlobals, startServer } from './support/transactionScreen'
import { resetViewport } from './support/viewport'

/* D-06 (12)(13) 거래의 이벤트와 소속 바꾸기(F-408, F-409, F-410), D-01 (12) 거래 줄 셋째 줄의 이벤트 이름 */

const server = startMockServer()
let backend: Backend
let list: TransactionList
let detail: TransactionDetailServer
let events: Events

const jeju = { id: 'id-제주 여행', name: '제주 여행' }
const hiking = { id: 'id-주말 등산', name: '주말 등산' }

// 기기의 지금은 서울의 2026-11-26 12:30이다. 제주 여행은 진행 중, 주말 등산은 예정, 추석은 지난 것이다
beforeEach(() => {
  setDeviceClock('2026-11-26T12:30:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  ;({ backend } = startServer(server))
  list = startTransactionList(server, backend)
  detail = startTransactionDetail(server, backend)
  events = startEvents(server, backend)
  events.items = [
    eventOf('주말 등산', '2026-11-28 07:00', '2026-11-29 18:00'),
    eventOf('추석', '2026-10-03 00:00', '2026-10-06 00:00'),
    eventOf('제주 여행', '2026-11-24 10:00', '2026-11-27 16:00'),
  ]
  // 소속 바꾸기는 서버의 거래를 그 자리에서 바꾼다. 자동으로 되돌리면 제주 여행에 다시 묶인다
  events.changeResponse = (transactionId, body) => {
    const item = detail.items.get(transactionId) as Record<string, unknown> & { version: number }
    const mode = body.eventMode
    const event = mode === 'INCLUDED' ? [jeju, hiking].find((each) => each.id === body.eventId) : mode === 'AUTO' ? jeju : null
    Object.assign(item, { version: item.version + 1, eventMode: mode, event })
    return HttpResponse.json(item)
  }
  installIntersectionObserver()
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

function boat(changes: object = {}) {
  const base = { occurredOn: '2026-11-25', occurredTime: '13:05', accountId: id.wallet, categoryId: id.dining, amount: 25000, payee: '흑돼지 식당' }
  return expenseOf(base, { eventMode: 'AUTO', event: jeju, ...changes })
}

type Item = ReturnType<typeof boat>

function put(...items: Item[]) {
  detail.put(...items)
  list.months.set('2026-11', items)
}

const main = () => screen.getByRole('main')
const eventValue = () =>
  [...main().querySelectorAll('dl > div')].find((row) => row.querySelector('dt')!.textContent === '이벤트')?.querySelector('dd')
const button = (name: string) => within(main()).queryByRole('button', { name })
const buttons = () =>
  within(main())
    .queryAllByRole('button', { name: /이벤트에 넣기|이벤트에서 빼기|자동으로 되돌리기/ })
    .map((each) => each.textContent)
const picker = () => screen.getByRole('dialog', { name: '이벤트 고르기' })

async function openDetail(item: Item) {
  const opened = await openApp(`/transactions/${item.id}`)
  await waitFor(() => expect(eventValue()).toBeTruthy())
  return opened
}

describe('D-06 (12) 이벤트', () => {
  it.each([
    ['AUTO', jeju, '제주 여행 · 자동'],
    ['INCLUDED', jeju, '제주 여행 · 직접 포함'],
    ['EXCLUDED', null, '이벤트 없음 · 직접 제외'],
    ['AUTO', null, '이벤트 없음'],
  ])('%s, %o이면 "%s"다', async (eventMode, event, text) => {
    const item = boat({ eventMode, event })
    put(item)
    await openDetail(item)
    expect(eventValue()!.textContent).toBe(text)
  })

  it('이벤트 이름을 누르면 이벤트 상세(F-03)로 간다', async () => {
    const item = boat()
    put(item)
    await openDetail(item)
    const link = within(eventValue()!).getByRole('link', { name: '제주 여행' })
    expect(link.getAttribute('href')).toBe(`/events/${encodeURIComponent(jeju.id)}`)
  })

  it('수입에는 이벤트 줄이 없다', async () => {
    const income = incomeOf({ occurredOn: '2026-11-25', accountId: id.wallet, categoryId: id.salary, amount: 100000 }, { eventMode: 'AUTO', event: null })
    detail.put(income)
    list.months.set('2026-11', [income])
    await openApp(`/transactions/${income.id}`)
    await screen.findByText('작성자')
    expect(eventValue()).toBeUndefined()
  })
})

describe('D-06 (13) 이벤트 소속 바꾸기', () => {
  it('소속에 따라 버튼이 다르다. 넣기는 장부에 이벤트가 있을 때만이다', async () => {
    const item = boat()
    put(item)
    await openDetail(item)
    await waitFor(() => expect(buttons()).toEqual(['이벤트에 넣기', '이벤트에서 빼기']))
    cleanup()
    events.items = []
    const excluded = boat({ eventMode: 'EXCLUDED', event: null })
    put(excluded)
    await openDetail(excluded)
    await waitFor(() => expect(buttons()).toEqual(['자동으로 되돌리기']))
  })

  it('보기 전용이면 버튼이 없다', async () => {
    const me = meOf('user-1')
    backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
    const item = boat()
    put(item)
    await openDetail(item)
    expect(buttons()).toEqual([])
  })

  it('이벤트에서 빼기는 확인 없이 직접 제외로 바꾸고 화면을 다시 그린다(F-409)', async () => {
    const item = boat()
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에서 빼기' }))
    await screen.findByText('이벤트에서 뺐어요. 이제 어떤 이벤트에도 자동으로 묶이지 않아요.')
    expect(events.changes).toEqual([{ id: item.id, body: { version: 1, eventMode: 'EXCLUDED' } }])
    await waitFor(() => expect(eventValue()!.textContent).toBe('이벤트 없음 · 직접 제외'))
    expect(buttons()).toEqual(['이벤트에 넣기', '자동으로 되돌리기'])
  })

  it('자동으로 되돌리면 다시 판정한 이벤트를 토스트로 알린다(F-410)', async () => {
    const item = boat({ eventMode: 'INCLUDED' })
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '자동으로 되돌리기' }))
    await screen.findByText('자동으로 되돌렸어요. 지금은 제주 여행에 속해요.')
    expect(events.changes[0].body).toEqual({ version: 1, eventMode: 'AUTO' })
    await waitFor(() => expect(eventValue()!.textContent).toBe('제주 여행 · 자동'))
  })

  it('이벤트 고르기 판은 진행 중·예정·지난 것으로 묶고 줄마다 이름과 기간, 지금 속한 이벤트에 "지금"이다', async () => {
    const item = boat()
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에 넣기' }))
    await untilOpened()
    const options = within(picker()).getAllByRole('option')
    expect(options.map((each) => each.textContent)).toEqual([
      '제주 여행지금11월 24일 (화) 10:00 ~ 11월 27일 (금) 16:00',
      '주말 등산11월 28일 (토) 07:00 ~ 11월 29일 (일) 18:00',
      '추석10월 3일 (토) 00:00 ~ 10월 6일 (화) 00:00',
    ])
    expect(within(picker()).getAllByRole('presentation').map((each) => each.textContent)).toEqual(['진행 중', '예정', '지난 것'])
  })

  it('다른 이벤트에 속해 있으면 옮기기를 묻고, 옮기면 직접 포함이 된다(F-408)', async () => {
    const item = boat()
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에 넣기' }))
    await untilOpened()
    await user.click(within(picker()).getByRole('option', { name: /^주말 등산/ }))
    const ask = screen.getByRole('dialog', { name: '다른 이벤트로 옮길까요?' })
    expect(within(ask).getByText('제주 여행에서 빠지고 주말 등산으로 옮겨져요.')).toBeTruthy()
    expect(events.changes).toEqual([])
    await user.click(within(ask).getAllByRole('button', { name: '옮기기' }).at(-1)!)
    await screen.findByText('주말 등산에 넣었어요')
    expect(events.changes[0].body).toEqual({ version: 1, eventMode: 'INCLUDED', eventId: hiking.id })
    await waitFor(() => expect(eventValue()!.textContent).toBe('주말 등산 · 직접 포함'))
  })

  it('속한 이벤트가 없으면 묻지 않고 넣는다', async () => {
    const item = boat({ eventMode: 'EXCLUDED', event: null })
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에 넣기' }))
    await untilOpened()
    await user.click(within(picker()).getByRole('option', { name: /^제주 여행/ }))
    await screen.findByText('제주 여행에 넣었어요')
    expect(events.changes[0].body).toEqual({ version: 1, eventMode: 'INCLUDED', eventId: jeju.id })
  })

  it('실패하면 버튼 바로 위에 문구와 "다시 시도"가 있다', async () => {
    const item = boat()
    put(item)
    events.changeResponse = () => problem(500, 'INTERNAL')
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에서 빼기' }))
    const alert = await within(main()).findByRole('alert')
    expect(alert.textContent).toBe('문제가 생겨 이벤트에서 빼지 못했어요. 잠시 후 다시 시도해 주세요.')
    const retry = within(main()).getByRole('button', { name: '다시 시도' })
    expect(alert.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(alert.compareDocumentPosition(button('이벤트에서 빼기')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('다른 기기가 먼저 고쳤으면 동작 충돌 판(N-04)이다', async () => {
    const item = boat()
    put(item)
    const current = { ...item, version: 2, eventMode: 'INCLUDED' }
    events.changeResponse = () => problem(409, 'STALE_VERSION', { current })
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에서 빼기' }))
    const panel = await screen.findByRole('dialog', { name: '다른 기기에서 먼저 고쳤어요' })
    expect(within(panel).getByText('그래도 이벤트에서 뺄까요?')).toBeTruthy()
  })

  it('연결이 없으면 버튼을 누를 수 없고, 고르기 판이 열린 채 끊기면 줄을 고를 수 없다', async () => {
    const item = boat()
    put(item)
    const { user } = await openDetail(item)
    await user.click(await within(main()).findByRole('button', { name: '이벤트에 넣기' }))
    await untilOpened()
    act(() => goOffline())
    expect(within(picker()).getByText('연결되면 고를 수 있어요')).toBeTruthy()
    const option = within(picker()).getByRole('option', { name: /^주말 등산/ })
    expect(option.getAttribute('aria-disabled')).toBe('true')
    await user.click(option)
    expect(screen.queryByRole('dialog', { name: '다른 이벤트로 옮길까요?' })).toBeNull()
    expect(events.changes).toEqual([])
    await user.keyboard('{Escape}')
    await waitFor(() => expect(button('이벤트에서 빼기')!.getAttribute('aria-disabled') ?? button('이벤트에서 빼기')!.hasAttribute('disabled')).toBeTruthy())
  })
})

describe('D-01 (12) 거래 줄의 이벤트 이름', () => {
  it('셋째 줄에 이벤트 이름이 있고 줄의 이름에 든다', async () => {
    put(boat(), boat({ id: '0193a000-0000-7000-8000-0000000000b2', payee: '편의점', event: null }))
    await openApp('/transactions?month=2026-11')
    const row = await screen.findByRole('link', { name: /^흑돼지 식당/ })
    expect(row.textContent).toContain('제주 여행')
    expect(row.getAttribute('aria-labelledby')).toBeTruthy()
    expect(within(row).getByText('제주 여행').closest('[id$="-status"]')).toBeTruthy()
    const other = screen.getByRole('link', { name: /^편의점/ })
    expect(other.textContent).not.toContain('제주 여행')
  })
})
