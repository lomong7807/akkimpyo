import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { meOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { untilOpened } from './support/dialog'
import { eventOf, startEvents, type Events } from './support/events'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/* F-412 이벤트 복제. 상세(F-03 (15))의 "복제"가 이름과 반복 거래 제외를 채운 이벤트 만들기(F-02)를 연다. */

const server = startMockServer()
let backend: Backend
let events: Events

beforeEach(() => {
  setDeviceClock('2026-12-02T03:00:00Z', 'Asia/Seoul')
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

const ID = 'eeeeeeee-0000-4000-8000-000000000001'
// 5일 6시간짜리
const trip = eventOf('제주 여행', '2026-12-14 10:00', '2026-12-19 16:00', { id: ID, excludeRecurring: false })
const name = () => screen.getByLabelText<HTMLInputElement>('이름')
const dateButton = (label: string) => screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${label}`) })
const time = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const toggle = () => screen.getByRole<HTMLInputElement>('switch', { name: '반복 거래 제외' })

async function openCopy() {
  events.items = [trip]
  const opened = await openApp(`/events/${ID}`)
  await screen.findByRole('heading', { level: 1, name: '제주 여행' })
  await opened.user.click(screen.getByRole('link', { name: '복제' }))
  await screen.findByRole('heading', { name: '이벤트 만들기' })
  await screen.findByLabelText('이름')
  return opened
}

async function pickDate(user: Awaited<ReturnType<typeof openApp>>['user'], label: string, day: RegExp) {
  await user.click(dateButton(label))
  await untilOpened()
  await user.click(screen.getByRole('gridcell', { name: day }))
}

describe('들어오는 길(F-03 (15))', () => {
  it('보기 전용에게는 상세에 "복제"가 없고, 주소로 열면 권한이 모자란 동작(N-02)이다', async () => {
    const me = meOf('user-1')
    backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
    events.items = [trip]
    await openApp(`/events/${ID}`)
    await screen.findByRole('heading', { level: 1, name: '제주 여행' })
    expect(screen.queryByRole('link', { name: '복제' })).toBeNull()
    cleanup()
    await openApp(`/events/${ID}/copy`)
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
  })

  it('목록에 없는 이벤트를 주소로 열면 찾을 수 없음이다', async () => {
    await openApp(`/events/${ID}/copy`)
    expect(await screen.findByRole('heading', { name: /찾을 수 없어요/ })).toBeTruthy()
  })
})

describe('F-412 이벤트 복제', () => {
  it('이름과 반복 거래 제외만 채우고 날짜·시각은 비운 채 초점이 시작 날짜에 있다', async () => {
    await openCopy()
    expect(name().value).toBe('제주 여행')
    expect(toggle().checked).toBe(false)
    expect(time('시작 시각').value).toBe('')
    expect(time('종료 시각').value).toBe('')
    expect(dateButton('종료 날짜').textContent).not.toMatch(/\d+월/)
    await waitFor(() => expect(document.activeElement).toBe(dateButton('시작 날짜')))
  })

  it('새 시작 일시를 정하면 종료를 원본 길이만큼 채우고(해를 넘어도), 저장하면 새 이벤트의 상세로 간다', async () => {
    const { user, router } = await openCopy()
    await pickDate(user, '시작 날짜', /^2026년 12월 28일/)
    expect(time('종료 시각').value).toBe('')
    await user.type(time('시작 시각'), '1000')
    expect(dateButton('종료 날짜').textContent).toContain('2027년 1월 2일')
    expect(time('종료 시각').value).toBe('16:00')
    expect(screen.getByText('6일')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByRole('heading', { level: 1, name: '제주 여행' })
    expect(router.state.location.pathname).toBe('/events/id-new-1')
    expect(events.created).toEqual([
      { name: '제주 여행', startDate: '2026-12-28', startTime: '10:00', endDate: '2027-01-02', endTime: '16:00', excludeRecurring: false },
    ])
    await waitFor(() => expect(toastRegion().textContent).toBe('이벤트를 만들었어요'))
  })

  it('종료를 직접 바꾼 뒤에는 시작을 바꿔도 종료가 따라 바뀌지 않는다', async () => {
    const { user } = await openCopy()
    await pickDate(user, '시작 날짜', /^2026년 12월 21일/)
    await user.type(time('시작 시각'), '1000')
    expect(dateButton('종료 날짜').textContent).toContain('12월 26일 (토)')
    await user.clear(time('종료 시각'))
    await user.type(time('종료 시각'), '1800')
    await pickDate(user, '시작 날짜', /^2026년 12월 22일/)
    expect(dateButton('종료 날짜').textContent).toContain('12월 26일 (토)')
    expect(time('종료 시각').value).toBe('18:00')
  })
})

describe('넓은 화면', () => {
  it('오른쪽 칸의 상세에서 "복제"를 누르면 그 칸에 만들기가 열린다', async () => {
    installMatchMedia(1280)
    events.items = [trip]
    const { user } = await openApp(`/events/${ID}`)
    const pane = await screen.findByRole('region', { name: '제주 여행' })
    await user.click(within(pane).getByRole('link', { name: '복제' }))
    const form = await screen.findByRole('region', { name: '이벤트 만들기' })
    expect(within(form).getByLabelText<HTMLInputElement>('이름').value).toBe('제주 여행')
    expect(screen.getByRole('heading', { level: 1, name: '이벤트' })).toBeTruthy()
  })
})
