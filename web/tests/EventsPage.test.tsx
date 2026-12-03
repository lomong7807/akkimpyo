import { act, cleanup, screen, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { eventOf, startEvents, type Events } from './support/events'
import { installIntersectionObserver } from './support/intersection'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/** 기기의 지금(서울 2026-11-26 목 12:00) */
const NOW = '2026-11-26T12:00:00+09:00'

const server = startMockServer()
let backend: Backend
let events: Events

beforeEach(() => {
  setDeviceClock(NOW)
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  events = startEvents(server, backend)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const jeju = eventOf('제주 여행', '2026-11-24 10:00', '2026-11-29 16:00', { totalAmount: 684500 })
const hiking = eventOf('주말 등산', '2026-11-28 07:00', '2026-11-28 15:00')
const chuseok = eventOf('추석 귀성', '2026-09-24 08:00', '2026-09-27 20:00')
const date = eventOf('데이트', '2026-11-21 18:00', '2026-11-21 22:00')

const main = () => within(screen.getByRole('main'))
const texts = (elements: Element[]) => elements.map((element) => element.textContent)
const groupNames = () => texts(main().queryAllByRole('heading', { level: 2 }))
const linksOf = (group: string) => within(main().getByRole('list', { name: group })).getAllByRole('link')
const tabBar = () => screen.getByRole('navigation', { name: '주 메뉴' })
const topOf = (element: Element) => getComputedStyle(element).marginTop
const listBox = async () => (await main().findByRole('list', { name: '진행 중' })).closest('[class*="events"]')!

async function open(items: object[], path = '/events') {
  events.items = items
  const opened = await openApp(path)
  await screen.findByRole('heading', { level: 1, name: '이벤트' })
  return opened
}

function asViewer() {
  const me = meOf('user-1')
  backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
}

describe('이벤트 탭(00-common 5-4)', () => {
  it('화면 이름 "이벤트"(h1)는 내용 맨 앞의 화면 읽기에만 둔다. 휴대폰 배치에서 첫 묶음(만들기, 보기 전용은 목록)은 상단 바 아래 16px다(시안 E E-1, #783, designer #801)', async () => {
    await open([jeju])
    const list = await listBox()
    setViewportWidth(390)
    const title = screen.getByRole('main').firstElementChild!
    expect([title.textContent, title.tagName, getComputedStyle(title).position, getComputedStyle(title).clipPath]).toEqual(['이벤트', 'H1', 'absolute', 'inset(50%)'])
    expect([topOf(title.nextElementSibling!), topOf(list)]).toEqual(['var(--space-16)', '0px']) // 목록은 만들기 아래 16px 그대로다
    cleanup()
    asViewer()
    await open([jeju])
    const viewerList = await listBox()
    setViewportWidth(390)
    expect(topOf(viewerList)).toBe('var(--space-16)')
  })

  // 칸 순서는 홈·내역·통계·거래 입력 테스트가 본다
  it('이벤트 탭은 /events로 가고 하단 탭과 넓은 화면의 사이드바에서 지금 화면이다', async () => {
    await open([jeju])
    const tab = within(tabBar()).getByRole('link', { name: '이벤트' })
    expect([tab.getAttribute('href'), tab.getAttribute('aria-current')]).toEqual(['/events', 'page'])
    setViewportWidth(1280)
    const sidebar = document.querySelector<HTMLElement>('[class*="sidebar"]')!
    expect(within(sidebar).getByRole('link', { name: '이벤트' }).getAttribute('aria-current')).toBe('page')
  })
})

describe('이벤트 목록(F-01)', () => {
  it('기기의 지금으로 진행 중, 예정, 지난 것으로 나누고 빈 묶음은 숨긴다', async () => {
    await open([hiking, jeju, chuseok, date])
    expect(await screen.findAllByRole('heading', { level: 2 })).toHaveLength(3)
    expect(groupNames()).toEqual(['진행 중', '예정', '지난 것'])
    expect(linksOf('진행 중').map((link) => link.getAttribute('aria-label'))).toEqual([
      '제주 여행, 11월 24일 (화) 10:00 ~ 11월 29일 (일) 16:00, 총액 684,500원',
    ])
    expect(linksOf('예정').map((link) => link.getAttribute('aria-label'))).toEqual(['주말 등산, 11월 28일 (토) 07:00 ~ 15:00'])
    expect(texts(linksOf('지난 것').map((link) => link.firstElementChild!))).toEqual(['데이트', '추석 귀성'])
    expect(linksOf('진행 중')[0].getAttribute('href')).toBe(`/events/${jeju.id}`)
  })

  it.each([
    ['2026-11-30T23:59:59+09:00', '예정'],
    ['2026-12-01T00:00:00+09:00', '진행 중'],
  ])('달이 바뀌는 자정에 시작하는 이벤트는 기기의 지금이 %s이면 %s이다', async (now, group) => {
    setDeviceClock(now)
    await open([eventOf('12월 여행', '2026-12-01 00:00', '2026-12-03 00:00')])
    await screen.findByRole('heading', { level: 2, name: group })
    expect(groupNames()).toEqual([group])
  })

  // 이벤트의 날짜와 시각은 장부의 시간대(Asia/Seoul)다. 기기가 다른 시간대여도 지금을 장부의 시간대로 바꿔 나눈다(architect #670)
  it.each([
    ['2026-11-30T14:59:59Z', '예정'],
    ['2026-11-30T15:00:00Z', '진행 중'],
  ])('기기가 UTC여도 지금(%s)을 서울 시각으로 바꿔 나눈다: %s', async (now, group) => {
    setDeviceClock(now, 'UTC')
    await open([eventOf('12월 여행', '2026-12-01 00:00', '2026-12-03 00:00')])
    await screen.findByRole('heading', { level: 2, name: group })
    expect(groupNames()).toEqual([group])
  })

  it('지난 것은 50건씩 보이고 목록 끝에 닿으면 50건을 더 보인다', async () => {
    const intersection = installIntersectionObserver()
    const past = Array.from({ length: 120 }, (_, index) => {
      const day = String(1 + (index % 28)).padStart(2, '0')
      return eventOf(`지난 ${index}`, `2025-10-${day} 09:00`, `2025-10-${day} 10:00`, { id: `past-${index}` })
    })
    await open(past)
    await screen.findByRole('heading', { level: 2, name: '지난 것' })
    expect(linksOf('지난 것')).toHaveLength(50)
    await intersection.show()
    expect(linksOf('지난 것')).toHaveLength(100)
    await intersection.show()
    expect(linksOf('지난 것')).toHaveLength(120)
    expect(intersection.targets()).toHaveLength(0)
  })

  it('이벤트가 없으면 목록 자리에 만들어 보라는 안내를 보인다', async () => {
    await open([])
    expect(await main().findByText('여행이나 데이트처럼 기간이 있는 지출을 묶어 보세요')).toBeTruthy()
  })

  it('보기 전용 구성원에게 이벤트가 없으면 "아직 만든 이벤트가 없어요"만 보인다', async () => {
    asViewer()
    await open([])
    expect(await main().findByText('아직 만든 이벤트가 없어요')).toBeTruthy()
    expect(main().queryByRole('button')).toBeNull()
    expect(main().queryByRole('link')).toBeNull()
  })

  it('연결이 없을 때 처음 들어오면 목록 자리에 불러오지 못했다고 보이고 버튼이 없다', async () => {
    events.items = [jeju]
    const { user } = await openApp('/more')
    const tab = await within(await screen.findByRole('navigation', { name: '주 메뉴' })).findByRole('link', { name: '이벤트' })
    act(() => goOffline())
    await user.click(tab)
    expect(await main().findByText('불러오지 못했어요.')).toBeTruthy()
    expect(main().getByText('연결되면 자동으로 불러올게요.')).toBeTruthy()
    expect(main().queryByRole('button', { name: '다시 시도' })).toBeNull()
  })

  it('서버 오류면 목록 자리에 "다시 시도"를 두고 누르면 다시 불러온다', async () => {
    events.response = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await open([jeju])
    const retry = await main().findByRole('button', { name: '다시 시도' })
    events.response = undefined
    await user.click(retry)
    expect(await main().findByRole('heading', { level: 2, name: '진행 중' })).toBeTruthy()
  })

  it('불러온 뒤 연결이 끊기면 목록을 두고 위에 기준 시각을 붙인다', async () => {
    await open([jeju])
    await screen.findByRole('heading', { level: 2, name: '진행 중' })
    act(() => goOffline())
    expect(await main().findByText('12:00 기준')).toBeTruthy()
    expect(groupNames()).toEqual(['진행 중'])
  })
})

describe('이벤트 상세(F-03, W8의 기간과 일수)', () => {
  it('상단 바 제목은 이벤트 이름이고 기간, 일수, 반복 거래 제외 안내를 보인다', async () => {
    events.items = [jeju]
    await openApp(`/events/${jeju.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: '제주 여행' })).toBeTruthy()
    expect(main().getByText('11월 24일 (화) 10:00 ~ 11월 29일 (일) 16:00')).toBeTruthy()
    expect(main().getByText('6일')).toBeTruthy()
    expect(main().getByText('반복 거래는 자동으로 묶지 않아요')).toBeTruthy()
  })

  // 일수는 서버 값이 먼저다(계약 3절, #673). E1은 주지 않아 화면이 센다. E3(#620)가 주기 시작하면 그 값을 쓴다
  it('서버가 일수를 주면 그 값을 보인다', async () => {
    events.items = [{ ...jeju, days: 7 }]
    await openApp(`/events/${jeju.id}`)
    await screen.findByRole('heading', { level: 1, name: '제주 여행' })
    expect(main().getByText('7일')).toBeTruthy()
    expect(main().queryByText('6일')).toBeNull()
  })

  it('반복 거래 제외가 꺼져 있으면 안내가 없다', async () => {
    events.items = [{ ...hiking, excludeRecurring: false }]
    await openApp(`/events/${hiking.id}`)
    await screen.findByRole('heading', { level: 1, name: '주말 등산' })
    expect(main().getByText('1일')).toBeTruthy()
    expect(main().queryByText('반복 거래는 자동으로 묶지 않아요')).toBeNull()
  })

  it('목록에 없는 이벤트면 찾을 수 없다고 보인다', async () => {
    events.items = [jeju]
    await openApp('/events/id-없음')
    expect(await screen.findByText('찾을 수 없어요.')).toBeTruthy()
  })
})
