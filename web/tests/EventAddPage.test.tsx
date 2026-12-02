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

  it('겹침으로 거부되면 목록을 다시 받아 겹친 이벤트를 보이고, 기간을 바꾸면 안내가 사라진다', async () => {
    const trip = eventOf('겨울 여행', '2026-12-02 08:00', '2026-12-03 10:00')
    const { user } = await openForm([trip])
    events.createResponse = () =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'startDate', code: 'OVERLAP' }] })
    await user.type(name(), '출장')
    await user.click(dateButton('종료 날짜'))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: /^2026년 12월 2일/ }))
    await user.type(time('종료 시각'), '1800')
    const before = events.requests.length
    await user.click(save())
    const notice = await screen.findByRole('alert')
    expect(notice.textContent).toContain('기간이 겹치는 이벤트가 있어요')
    await waitFor(() => expect(notice.textContent).toContain('겨울 여행 · 12월 2일 (수) 08:00 ~ 12월 3일 (목) 10:00'))
    expect(events.requests.length).toBeGreaterThan(before)
    await user.clear(time('종료 시각'))
    await user.type(time('종료 시각'), '1700')
    expect(screen.queryByText('기간이 겹치는 이벤트가 있어요')).toBeNull()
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
    expect(await screen.findByText('쓰던 내용은 이 기기에 남아 있어요.')).toBeTruthy()
    backend.loginUser = 'user-1'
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
