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

/* F-02 이벤트 수정(F-403). 상세(F-03)의 "수정"이 열고, 저장하면 상세로 돌아가 토스트 "저장했어요"다. */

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
const hiking = eventOf('주말 등산', '2026-12-05 07:00', '2026-12-05 15:00', { id: ID, excludeRecurring: false })
const name = () => screen.getByLabelText<HTMLInputElement>('이름')
const dateButton = (label: string) => screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${label}`) })
const time = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const toggle = () => screen.getByRole<HTMLInputElement>('switch', { name: '반복 거래 제외' })
const save = () => screen.getByRole('button', { name: '저장' })
const asViewer = () => {
  const me = meOf('user-1')
  backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
}

async function openEdit(items: object[] = [hiking]) {
  events.items = items
  const opened = await openApp(`/events/${ID}`)
  await screen.findByRole('heading', { level: 1, name: '주말 등산' })
  await opened.user.click(screen.getByRole('link', { name: '수정' }))
  await screen.findByRole('heading', { name: '이벤트 수정' })
  await screen.findByLabelText('이름')
  return opened
}

describe('들어오는 길(F-03 (1))', () => {
  it('보기 전용에게는 상세에 "수정"이 없고, 주소로 열면 권한이 모자란 동작(N-02)이다', async () => {
    asViewer()
    events.items = [hiking]
    await openApp(`/events/${ID}`)
    await screen.findByRole('heading', { level: 1, name: '주말 등산' })
    expect(screen.queryByRole('link', { name: '수정' })).toBeNull()
    cleanup()
    await openApp(`/events/${ID}/edit`)
    expect(await screen.findByText('이 동작을 할 권한이 없어요.')).toBeTruthy()
    expect(events.updated).toEqual([])
  })

  it('목록에 없는 이벤트를 주소로 열면 찾을 수 없음이다', async () => {
    events.items = []
    await openApp(`/events/${ID}/edit`)
    expect(await screen.findByRole('heading', { name: /찾을 수 없어요/ })).toBeTruthy()
  })
})

describe('F-02 이벤트 수정', () => {
  it('지금 값이 채워져 있고, 바꿔 저장하면 상세로 돌아가 토스트를 띄우며 상세가 새 값을 보인다', async () => {
    const { user, router } = await openEdit()
    expect(name().value).toBe('주말 등산')
    expect(dateButton('시작 날짜').textContent).toContain('12월 5일 (토)')
    expect(time('시작 시각').value).toBe('07:00')
    expect(dateButton('종료 날짜').textContent).toContain('12월 5일 (토)')
    expect(time('종료 시각').value).toBe('15:00')
    expect(toggle().checked).toBe(false)
    await user.clear(name())
    await user.type(name(), ' 겨울 등산 ')
    await user.click(dateButton('종료 날짜'))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: /^2026년 12월 6일/ }))
    await user.click(toggle())
    await user.click(save())
    await screen.findByRole('heading', { level: 1, name: '겨울 등산' })
    expect(router.state.location.pathname).toBe(`/events/${ID}`)
    expect(events.updated).toEqual([
      {
        id: ID,
        body: { name: '겨울 등산', startDate: '2026-12-05', startTime: '07:00', endDate: '2026-12-06', endTime: '15:00', excludeRecurring: true },
      },
    ])
    expect(await screen.findByText('2일')).toBeTruthy()
    await waitFor(() => expect(toastRegion().textContent).toBe('저장했어요'))
  })

  it('바꾼 값이 없으면 요청 없이 상세로 돌아간다', async () => {
    const { user, router } = await openEdit()
    await user.click(save())
    await waitFor(() => expect(router.state.location.pathname).toBe(`/events/${ID}`))
    expect(events.updated).toEqual([])
  })

  it('만들기와 같이 검사한다: 종료가 시작과 같으면 보내지 않는다', async () => {
    const { user } = await openEdit()
    await user.clear(time('종료 시각'))
    await user.type(time('종료 시각'), '0700')
    await user.click(save())
    expect(await screen.findByText('종료는 시작보다 뒤여야 해요')).toBeTruthy()
    expect(events.updated).toEqual([])
  })

  it('겹침은 고치는 이벤트 자신을 빼고 저장 전에 검사하며, 서버가 거절해도 같은 안내다(F-403, F-404)', async () => {
    const TEXT = '기간이 겹치는 이벤트가 있어요. 시작 일시나 종료 일시를 바꿔 주세요.'
    const trip = eventOf('겨울 여행', '2026-12-06 08:00', '2026-12-07 10:00')
    const { user } = await openEdit([trip, hiking])
    // 자기 기간과는 늘 겹치지만 안내가 없다
    expect(screen.getByText('1일')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(dateButton('종료 날짜'))
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: /^2026년 12월 6일/ }))
    const notice = screen.getByRole('alert')
    expect(within(notice).getByText(TEXT)).toBeTruthy()
    expect(within(notice).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      '겨울 여행 · 12월 6일 (일) 08:00 ~ 12월 7일 (월) 10:00',
    ])
    expect(events.updated).toEqual([])
    events.updateResponse = () =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'startDate', code: 'OVERLAP' }] })
    await user.click(save())
    await waitFor(() => expect(events.updated).toHaveLength(1))
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      '겨울 여행 · 12월 6일 (일) 08:00 ~ 12월 7일 (월) 10:00',
    ])
  })

  it('그사이 지워졌으면(404) 저장 버튼 위에 문구와 "닫기"를 보이고, 닫으면 이벤트 목록으로 간다', async () => {
    const { user, router } = await openEdit()
    events.updateResponse = () => {
      events.items = []
      return problem(404, 'NOT_FOUND')
    }
    await user.type(name(), '!')
    await user.click(save())
    expect(await screen.findByText('이벤트가 삭제되어 저장할 수 없어요')).toBeTruthy()
    // 머리의 닫기(x)가 아니라 저장 버튼 위의 "닫기"다
    await user.click(screen.getAllByRole('button', { name: '닫기' }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/events'))
    expect(await screen.findByText('여행이나 데이트처럼 기간이 있는 지출을 묶어 보세요')).toBeTruthy()
  })

  it('서버 오류면 저장 버튼 위에 문구와 "다시 시도"를 보이고 값은 그대로다', async () => {
    const { user } = await openEdit()
    events.updateResponse = () => problem(500, 'INTERNAL_ERROR')
    await user.type(name(), '!')
    await user.click(save())
    expect(await screen.findByText('문제가 생겨 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy()
    expect(name().value).toBe('주말 등산!')
  })
})

describe('넓은 화면', () => {
  it('오른쪽 칸의 상세에서 "수정"을 누르면 그 칸에 수정이 열린다', async () => {
    installMatchMedia(1280)
    events.items = [hiking]
    const { user } = await openApp(`/events/${ID}`)
    const pane = await screen.findByRole('region', { name: '주말 등산' })
    await user.click(within(pane).getByRole('link', { name: '수정' }))
    const form = await screen.findByRole('region', { name: '이벤트 수정' })
    expect(within(form).getByLabelText<HTMLInputElement>('이름').value).toBe('주말 등산')
    expect(screen.getByRole('heading', { level: 1, name: '이벤트' })).toBeTruthy()
  })
})
