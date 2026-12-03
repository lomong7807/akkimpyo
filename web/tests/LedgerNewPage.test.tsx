import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { delayed, ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport } from './support/viewport'

/* L-02 장부 만들기(#623, F-802). 만들면 그 장부로 바꾸고 첫 실행 안내(C-02)를 연다 */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers
/** 계좌 목록을 받은 장부. 첫 실행 안내가 어느 장부의 것인지 본다 */
let accountLedgers: string[]

const HERE = ledgerIdOf('user-1')

beforeEach(() => {
  setDeviceClock('2026-12-02T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  ledgers = startLedgers(server, backend)
  accountLedgers = []
  // 새 장부에는 계좌가 없다
  server.use(
    http.get('/api/v1/ledgers/:ledgerId/accounts', ({ params }) => {
      accountLedgers.push(params.ledgerId as string)
      return HttpResponse.json({ items: params.ledgerId === HERE ? [{ id: 'a-1', name: '통장', type: 'BANK', balance: 0 }] : [] })
    }),
  )
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const failed = '문제가 생겨 장부를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'
const lost = '연결이 끊겨 장부를 만들지 못했어요. 연결되면 다시 시도해 주세요.'
const offlineReason = '연결되면 장부를 만들 수 있어요'
const name = () => screen.getByLabelText<HTMLInputElement>('장부 이름')
const create = () => screen.getByRole('button', { name: '만들기' })
const retry = () => screen.getByRole('button', { name: '다시 시도' })
const welcome = () => screen.findByRole('heading', { level: 1, name: '기본 카테고리를 넣어 두었어요' })

async function open() {
  const opened = await openApp('/ledgers/new')
  await screen.findByRole('heading', { name: '장부 만들기' })
  await waitFor(() => expect(document.activeElement).toBe(name()))
  return opened
}

describe('L-02 장부 만들기', () => {
  it('열면 장부 이름에 초점이 있고 도움말과 흐린 글자가 있으며 하단 탭이 없다', async () => {
    await open()
    expect(name().placeholder).toBe('예: 데이트 장부')
    expect(screen.getByText('1~30자')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '주 메뉴' })).toBeNull()
  })

  it.each([
    ['비어 있으면', '   ', '장부 이름을 입력해 주세요'],
    ['31자면', '가'.repeat(31), '30자까지 쓸 수 있어요'],
  ])('%s 보내지 않고 문구를 보인다', async (_, value, message) => {
    const { user } = await open()
    await user.type(name(), value)
    await user.click(create())
    expect(await screen.findByText(message)).toBeTruthy()
    expect(ledgers.created).toEqual([])
  })

  it('앞뒤 공백을 지운 이름으로 만들고, 그 장부로 바꾼 뒤 C-02를 연다. 토스트는 없다', async () => {
    const { user, router } = await open()
    await user.type(name(), ' 데이트 장부 ')
    await user.click(create())
    await welcome()
    expect(ledgers.created).toEqual([{ name: '데이트 장부' }])
    expect(router.state.location.pathname).toBe('/welcome')
    expect(toastRegion().textContent).toBe('')
    expect(accountLedgers.at(-1)).toBe(ledgers.items.at(-1)!.id)
  })

  it('두 번 눌러도 한 번만 보낸다', async () => {
    const answer = delayed()
    ledgers.createResponse = answer.respond
    const { user } = await open()
    await user.type(name(), '여행')
    await user.dblClick(create())
    await answer.arrived
    expect(create().getAttribute('aria-disabled')).toBe('true')
    expect(ledgers.created).toHaveLength(1)
  })

  it('연결이 없으면 쓸 수 있지만 만들기는 비활성이고 바로 위에 이유를 보인다. 돌아오면 지운다', async () => {
    const { user } = await open()
    act(() => goOffline())
    await user.type(name(), '여행')
    expect(create().getAttribute('aria-disabled')).toBe('true')
    expect((create().previousElementSibling as HTMLElement).textContent).toBe(offlineReason)
    await user.click(create())
    expect(ledgers.created).toEqual([])
    act(() => goOnline())
    expect(screen.queryByText(offlineReason)).toBeNull()
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), failed],
    ['연결 끊김', () => HttpResponse.error(), lost],
  ])('%s면 만들기 바로 위에 문구와 "다시 시도"를 보이고 이름이 남는다', async (_, respond, message) => {
    ledgers.createResponse = respond
    const { user } = await open()
    await user.type(name(), '여행')
    await user.click(create())
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(retry()).toBeTruthy()
    expect(name().value).toBe('여행')
  })

  it('다시 시도는 장부 목록을 먼저 받고, 첫 시도 전에 없던 내 소유 장부 가운데 이름이 같은 것이 있으면 다시 만들지 않고 그리로 간다', async () => {
    const before = { id: otherLedgerId(1), name: '여행', role: 'OWNER', memberCount: 1 }
    ledgers.items.push(before)
    // 서버는 만들었지만 답이 오지 않았다
    ledgers.createResponse = () => {
      ledgers.items.push({ id: otherLedgerId(2), name: '여행', role: 'OWNER', memberCount: 1 })
      return problem(504, 'GATEWAY_TIMEOUT')
    }
    const { user, router } = await open()
    await user.type(name(), '여행')
    await user.click(create())
    await screen.findByRole('alert')
    const listed = ledgers.listRequests
    await user.click(retry())
    await welcome()
    expect(ledgers.listRequests).toBeGreaterThan(listed)
    expect(ledgers.created).toHaveLength(1)
    expect(router.state.location.pathname).toBe('/welcome')
    expect(accountLedgers.at(-1)).toBe(otherLedgerId(2))
  })

  it('다시 시도했는데 새로 생긴 장부가 없으면 다시 만든다', async () => {
    ledgers.createResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await open()
    await user.type(name(), '여행')
    await user.click(create())
    await screen.findByRole('alert')
    ledgers.createResponse = undefined
    await user.click(retry())
    await welcome()
    expect(ledgers.created).toEqual([{ name: '여행' }, { name: '여행' }])
  })

  it('만들 때 로그인이 풀려 있으면 이름을 기기에 남기고, 같은 계정으로 다시 로그인하면 채운다', async () => {
    const { user } = await open()
    await user.type(name(), '여행')
    backend.expireTokens()
    backend.cookieUser = undefined
    await user.click(create())
    await screen.findByText('쓰던 내용은 이 기기에 남아 있어요.')
    await user.type(await screen.findByLabelText('이메일'), 'name@example.com')
    await user.type(screen.getByLabelText('비밀번호'), 'pass1234')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(name().value).toBe('여행'))
    expect(ledgers.created).toEqual([])
  })
})
