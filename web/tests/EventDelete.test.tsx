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

/* F-03 (17) 이벤트 삭제(F-411, P-407). 확인 창에서 "삭제"하면 지우고 이벤트 목록으로 가며 토스트를 띄운다. */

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
const hiking = eventOf('주말 등산', '2026-12-05 07:00', '2026-12-05 15:00', { id: ID })
const deleteButton = () => screen.getByRole('button', { name: '이벤트 삭제' })

async function openDetail() {
  events.items = [hiking]
  const opened = await openApp(`/events/${ID}`)
  await screen.findByRole('heading', { level: 1, name: '주말 등산' })
  return opened
}

async function askDelete() {
  const opened = await openDetail()
  await opened.user.click(deleteButton())
  await untilOpened()
  return { ...opened, dialog: within(screen.getByRole('dialog', { name: '이벤트를 삭제할까요?' })) }
}

describe('이벤트 삭제(F-03 (17))', () => {
  it('확인 창이 무엇이 남는지 알리고, "닫기"는 지우지 않는다', async () => {
    const { user, dialog } = await askDelete()
    expect(dialog.getByText('이벤트만 지워지고 거래는 남아요. 묶였던 거래는 자동 상태로 돌아가요.')).toBeTruthy()
    await user.click(dialog.getAllByRole('button', { name: '닫기' }).find((button) => button.textContent === '닫기')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(events.deleted).toEqual([])
  })

  it('"삭제"하면 지우고 이벤트 목록으로 가서 토스트를 띄우며 목록에서 빠진다', async () => {
    const { user, dialog, router } = await askDelete()
    await user.click(dialog.getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/events'))
    expect(events.deleted).toEqual([ID])
    await waitFor(() => expect(toastRegion().textContent).toBe('이벤트를 삭제했어요'))
    expect(await screen.findByText('여행이나 데이트처럼 기간이 있는 지출을 묶어 보세요')).toBeTruthy()
    expect(screen.queryByText('주말 등산')).toBeNull()
  })

  it('서버 오류면 창에 남아 문구와 "다시 시도"를 보인다', async () => {
    events.deleteResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user, dialog } = await askDelete()
    await user.click(dialog.getByRole('button', { name: '삭제' }))
    expect(await dialog.findByText('문제가 생겨 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')).toBeTruthy()
    expect(dialog.getByRole('button', { name: '다시 시도' })).toBeTruthy()
  })

  it('그사이 지워졌으면(404) 창을 닫고 찾을 수 없음을 보인다', async () => {
    events.deleteResponse = () => {
      events.items = []
      return problem(404, 'NOT_FOUND')
    }
    const { user, dialog } = await askDelete()
    await user.click(dialog.getByRole('button', { name: '삭제' }))
    expect(await screen.findByRole('heading', { name: /찾을 수 없어요/ })).toBeTruthy()
  })

  it('보기 전용에게는 버튼이 없다', async () => {
    const me = meOf('user-1')
    backend.meResponse = () => HttpResponse.json({ ...me, ledgers: [{ ...me.ledgers[0], role: 'VIEWER' }] })
    await openDetail()
    expect(screen.queryByRole('button', { name: '이벤트 삭제' })).toBeNull()
  })
})
