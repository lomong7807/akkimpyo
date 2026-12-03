import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { untilOpened } from './support/dialog'
import { eventOf, startEvents, type Events } from './support/events'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/** 서울 2026-12-02(수) 09:41. 기기 시간대는 UTC라 장부 시간대(서울)와 다르다 */
const NOW = '2026-12-02T00:41:00Z'

const server = startMockServer()
let backend: Backend
let events: Events

beforeEach(() => {
  setDeviceClock(NOW, 'UTC')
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

const hiking = eventOf('주말 등산', '2026-11-28 07:00', '2026-11-28 15:00')
const main = () => within(screen.getByRole('main'))
const name = () => screen.getByLabelText<HTMLInputElement>('이름')
const dateButton = (label: string) => screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${label}`) })
const time = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const toggle = () => screen.getByRole<HTMLInputElement>('switch', { name: '반복 거래 제외' })
const save = () => screen.getByRole('button', { name: '저장' })

async function openList(items: object[]) {
  events.items = items
  const opened = await openApp('/events')
  await screen.findByRole('heading', { level: 1, name: '이벤트' })
  return opened
}

async function openForm(items: object[] = [hiking]) {
  const opened = await openList(items)
  await opened.user.click(await main().findByRole('link', { name: '+ 이벤트 만들기' }))
  await screen.findByRole('heading', { name: '이벤트 만들기' })
  return opened
}

describe('들어오는 길(F-01 (3))', () => {
  it('편집할 수 있으면 목록 위에 "+ 이벤트 만들기"가 있고 빈 상태에는 그 버튼 대신 "이벤트 만들기"만 있다', async () => {
    await openList([])
    expect(await main().findByRole('link', { name: '이벤트 만들기' })).toBeTruthy()
    expect(main().queryByRole('link', { name: '+ 이벤트 만들기' })).toBeNull()
  })

  it('보기 전용에게는 만들기 버튼이 없다', async () => {
    const me = meOf('user-1')
    backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
    await openList([hiking])
    await main().findByText('주말 등산')
    expect(main().queryByRole('link', { name: /이벤트 만들기/ })).toBeNull()
  })
})

describe('F-02 이벤트 만들기', () => {
  it('시작은 장부 시간대(서울)의 오늘과 지금 시각, 종료는 비어 있고 반복 거래 제외는 켜져 있으며 이름에 초점이 있다', async () => {
    await openForm()
    expect(document.activeElement).toBe(name())
    expect(dateButton('시작 날짜').textContent).toContain('12월 2일 (수)')
    expect(time('시작 시각').value).toBe('09:41')
    expect(dateButton('종료 날짜').textContent).not.toContain('12월')
    expect(time('종료 시각').value).toBe('')
    expect(toggle().checked).toBe(true)
  })

  it('비어 있으면 저장하지 않고 문구를 보인다', async () => {
    const { user } = await openForm()
    await user.click(save())
    expect(await screen.findByText('이름을 입력해 주세요')).toBeTruthy()
    expect(screen.getAllByText('종료 일시를 입력해 주세요').length).toBeGreaterThan(0)
    expect(events.created).toEqual([])
  })

  it('종료 날짜를 고르고 시각을 쓰면 일수가 보이고, 저장하면 새 이벤트의 상세로 가며 토스트를 띄운다', async () => {
    const { user } = await openForm()
    await user.type(name(), ' 제주 여행 ')
    await user.click(dateButton('종료 날짜'))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: /^2026년 12월 7일/ }))
    await user.type(time('종료 시각'), '1600')
    expect(screen.getByText('6일')).toBeTruthy()
    await user.click(toggle())
    await user.click(save())
    await screen.findByRole('heading', { name: '제주 여행' })
    expect(events.created).toEqual([
      { name: '제주 여행', startDate: '2026-12-02', startTime: '09:41', endDate: '2026-12-07', endTime: '16:00', excludeRecurring: false },
    ])
    await waitFor(() => expect(toastRegion().textContent).toBe('이벤트를 만들었어요'))
  })

  it('달력은 서울의 오늘+1년-1일 뒤를 고를 수 없다(planner #629)', async () => {
    const { user } = await openForm()
    await user.click(dateButton('시작 날짜'))
    await untilOpened()
    for (let month = 0; month < 12; month++) await user.click(screen.getByRole('button', { name: '다음 달' }))
    expect(screen.getByRole('gridcell', { name: /^2027년 12월 1일/ }).hasAttribute('aria-disabled')).toBe(false)
    expect(screen.getByRole('gridcell', { name: /^2027년 12월 2일/ }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('겹침 안내(F-02 (11), (12), F-404)', () => {
  const TEXT = '기간이 겹치는 이벤트가 있어요. 시작 일시나 종료 일시를 바꿔 주세요.'
  const notice = () => screen.queryAllByRole('alert').find((alert) => alert.textContent?.startsWith(TEXT))
  const rows = () => within(notice()!).queryAllByRole('listitem').map((row) => row.textContent)
  const lunch = eventOf('점심 약속', '2026-12-02 12:00', '2026-12-02 13:00')

  type User = Awaited<ReturnType<typeof openForm>>['user']
  async function pickDate(user: User, label: string, day: number) {
    await user.click(dateButton(label))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: new RegExp(`^2026년 12월 ${day}일`) }))
  }
  async function setTime(user: User, label: string, value: string) {
    await user.clear(time(label))
    await user.type(time(label), value)
  }

  it('저장 전에 이 장부의 이벤트 목록과 견줘 저장 버튼 위에 보이고, 겹친 이벤트를 개수 제한 없이 시작이 이른 순으로 보조 글자로 둔다', async () => {
    // 서버는 시작이 늦은 순으로 준다
    const { user } = await openForm([
      eventOf('저녁 모임', '2026-12-02 18:00', '2026-12-02 21:00'),
      eventOf('오후 회의', '2026-12-02 14:00', '2026-12-02 15:00'),
      lunch,
      eventOf('오전 운동', '2026-12-02 09:00', '2026-12-02 10:00'),
      eventOf('지난 여행', '2026-11-28 10:00', '2026-12-01 16:00'),
    ])
    expect(notice()).toBeUndefined()
    await pickDate(user, '종료 날짜', 2)
    await setTime(user, '종료 시각', '2000')
    const shown = notice()!
    expect(rows()).toEqual([
      '오전 운동 · 12월 2일 (수) 09:00 ~ 10:00',
      '점심 약속 · 12월 2일 (수) 12:00 ~ 13:00',
      '오후 회의 · 12월 2일 (수) 14:00 ~ 15:00',
      '저녁 모임 · 12월 2일 (수) 18:00 ~ 21:00',
    ])
    expect(getComputedStyle(within(shown).getByText(TEXT).parentElement!).color).toBe('var(--color-danger)')
    expect(getComputedStyle(within(shown).getByRole('list')).color).toBe('var(--color-text-secondary)')
    expect(shown.compareDocumentPosition(save()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(events.created).toEqual([])
  })

  it('앞에 저장 실패 안내와 같은 WarningCircle 아이콘이 있다', async () => {
    const { user } = await openForm([lunch])
    events.createResponse = () => problem(500, 'INTERNAL_ERROR')
    await user.type(name(), '출장')
    await pickDate(user, '종료 날짜', 2)
    await setTime(user, '종료 시각', '1100')
    await user.click(save())
    const failure = await screen.findByText('문제가 생겨 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
    const failureIcon = failure.parentElement!.querySelector('svg')!
    await setTime(user, '종료 시각', '1230')
    const icon = within(notice()!).getByText(TEXT).parentElement!.querySelector('svg')!
    expect(icon.outerHTML).toBe(failureIcon.outerHTML)
    expect(icon.getAttribute('aria-hidden')).toBe('true')
  })

  it('끝과 시작이 맞닿기만 하면 겹치지 않고, 1분이라도 들어오면 겹친다(P-401 시작 포함·종료 제외)', async () => {
    const { user } = await openForm([lunch, eventOf('아침 회의', '2026-12-02 07:00', '2026-12-02 09:41')])
    // 시작은 지금(09:41)이다
    await pickDate(user, '종료 날짜', 2)
    await setTime(user, '종료 시각', '1200')
    expect(screen.getByText('1일')).toBeTruthy()
    expect(notice()).toBeUndefined()
    await setTime(user, '종료 시각', '1201')
    expect(rows()).toEqual(['점심 약속 · 12월 2일 (수) 12:00 ~ 13:00'])
    await setTime(user, '시작 시각', '0940')
    expect(rows()).toEqual(['아침 회의 · 12월 2일 (수) 07:00 ~ 09:41', '점심 약속 · 12월 2일 (수) 12:00 ~ 13:00'])
    await setTime(user, '시작 시각', '0941')
    await setTime(user, '종료 시각', '1200')
    expect(notice()).toBeUndefined()
  })

  it('자정을 넘는 이벤트는 다음 날의 몫과도 겹친다', async () => {
    const { user } = await openForm([eventOf('야간 산행', '2026-12-02 22:00', '2026-12-03 02:00')])
    // 종료 날짜가 비어 있어 시작 날짜와 같은 날로 채워진다
    await pickDate(user, '시작 날짜', 3)
    await setTime(user, '시작 시각', '0100')
    await setTime(user, '종료 시각', '0500')
    expect(rows()).toEqual(['야간 산행 · 12월 2일 (수) 22:00 ~ 12월 3일 (목) 02:00'])
    await setTime(user, '시작 시각', '0200')
    expect(screen.getByText('1일')).toBeTruthy()
    expect(notice()).toBeUndefined()
  })

  it('서버가 겹침(OVERLAP)으로 거절하면 목록을 다시 받아 같은 안내를 보이고 그 자리로 화면을 옮긴다. 겹침이 풀리면 사라진다', async () => {
    const { user } = await openForm()
    const trip = eventOf('겨울 여행', '2026-12-02 15:00', '2026-12-03 10:00')
    // 그사이 다른 구성원이 만들었다
    events.createResponse = () => {
      events.items = [trip, ...events.items]
      return problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'startDate', code: 'OVERLAP' }] })
    }
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    await user.type(name(), '출장')
    await pickDate(user, '종료 날짜', 2)
    await setTime(user, '종료 시각', '1800')
    expect(notice()).toBeUndefined()
    await user.click(save())
    await waitFor(() => expect(rows()).toEqual(['겨울 여행 · 12월 2일 (수) 15:00 ~ 12월 3일 (목) 10:00']))
    expect(scroll.mock.contexts).toContain(notice())
    scroll.mockRestore()
    expect(screen.queryByText('겹친 이벤트를 찾지 못했어요. 다시 저장해 보세요.')).toBeNull()
    await setTime(user, '종료 시각', '1500')
    expect(notice()).toBeUndefined()
  })

  it('다시 받은 목록에서 겹친 이벤트를 찾지 못하면 줄 없이 첫 문장만 보이고, 기간을 바꾸면 사라진다', async () => {
    const { user } = await openForm()
    events.createResponse = () =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'startDate', code: 'OVERLAP' }] })
    await user.type(name(), '출장')
    await pickDate(user, '종료 날짜', 2)
    await setTime(user, '종료 시각', '1800')
    const before = events.requests.length
    await user.click(save())
    await waitFor(() => expect(notice()).toBeDefined())
    await waitFor(() => expect(events.requests.length).toBeGreaterThan(before))
    expect(notice()!.textContent).toBe(TEXT)
    expect(within(notice()!).queryByRole('list')).toBeNull()
    await setTime(user, '종료 시각', '1700')
    expect(notice()).toBeUndefined()
  })
})

describe('쓰던 값(F-02 비로그인 상태, 00-common 4.1)', () => {
  it('쓰던 중에 로그인이 풀리면 값을 남기고, 같은 계정으로 다시 로그인하면 채운다. 저장은 다시 누른다', async () => {
    const { user } = await openForm()
    await user.type(name(), '제주 여행')
    await user.click(dateButton('종료 날짜'))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: /^2026년 12월 7일/ }))
    await user.type(time('종료 시각'), '1600')
    await user.click(toggle())
    backend.expireTokens()
    backend.cookieUser = undefined
    await user.click(save())
    await screen.findByText('쓰던 내용은 이 기기에 남아 있어요.')
    await user.type(await screen.findByLabelText('이메일'), 'name@example.com')
    await user.type(screen.getByLabelText('비밀번호'), 'pass1234')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(name().value).toBe('제주 여행'))
    expect(dateButton('종료 날짜').textContent).toContain('12월 7일')
    expect(time('종료 시각').value).toBe('16:00')
    expect(toggle().checked).toBe(false)
    expect(events.created).toEqual([])
  })
})
