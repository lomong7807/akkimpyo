import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ledgerIdOf, startBackend, type Backend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { goOffline } from './support/connection'
import { otherLedgerId, startLedgers, type Ledgers } from './support/ledgers'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { toastRegion } from './support/toast'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/* L-01 장부 목록(#623). 장부 줄의 전환(F-803)과 장부 만들기로 가는 길. 삭제한 장부(5)~(7)는 W6 #614, (9)는 W5 #626이다 */

const server = startMockServer()
let backend: Backend
let ledgers: Ledgers

const HERE = ledgerIdOf('user-1')

beforeEach(() => {
  setDeviceClock('2026-12-02T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  ledgers = startLedgers(server, backend)
  ledgers.items = [
    { id: HERE, name: '우리 장부', role: 'OWNER', memberCount: 2 },
    { id: otherLedgerId(1), name: '데이트 장부', role: 'MEMBER', memberCount: 6 },
    { id: otherLedgerId(2), name: '회사 동기', role: 'VIEWER', memberCount: 6 },
  ]
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

const main = () => within(screen.getByRole('main'))
const row = (name: RegExp) => main().getByRole('button', { name })
/** 더보기도 따로 싣는다. 틀(불러오는 중)이 아니라 화면이 그려진 뒤에 찾는다 */
const moreShown = () => screen.findByRole('button', { name: '로그아웃' })
const sidebar = () => screen.getByRole('navigation', { name: '주 메뉴' }).parentElement!

/** 휴대폰 배치는 더보기의 줄로, 넓은 화면은 사이드바의 더보기 항목으로 온다(넓은 화면에는 더보기 화면이 없다) */
async function open(width = 390) {
  installMatchMedia(width)
  const wide = width >= 1024
  const opened = await openApp(wide ? '/home' : '/more')
  await screen.findByRole('navigation', { name: '주 메뉴' })
  setViewportWidth(width)
  if (wide) await opened.user.click(await waitFor(() => within(sidebar()).getByRole('link', { name: '장부와 공유' })))
  else {
    await moreShown()
    await opened.user.click(main().getByRole('link', { name: '장부와 공유' }))
  }
  await screen.findByRole('heading', { level: 1, name: '장부 목록' })
  await main().findByText('우리 장부')
  return opened
}

describe('L-01 장부 목록', () => {
  it('더보기의 "장부와 공유"로 오고, 줄은 들어온 순으로 내 권한과 구성원 수를 보이며 지금 장부에 배지가 있다', async () => {
    const { router } = await open()
    expect(router.state.location.pathname).toBe('/ledgers')
    const rows = main().getAllByRole('listitem').map((item) => item.textContent)
    expect(rows).toEqual([
      '우리 장부소유자, 구성원 2명지금 장부장부 설정',
      '데이트 장부편집 가능, 구성원 6명장부 설정',
      '회사 동기보기 전용, 구성원 6명장부 설정',
    ])
    expect(row(/우리 장부/).getAttribute('aria-current')).toBe('true')
    expect(row(/데이트 장부/).getAttribute('aria-current')).toBeNull()
  })

  it('다른 장부의 줄을 누르면 그 장부로 바꾸고 이 화면에 머물며 토스트를 띄운다. 순서는 그대로다', async () => {
    const { user, router } = await open(1280)
    await user.click(row(/데이트 장부/))
    // 같은 화면: 장부를 바꿔도 이 화면에 머문다
    await waitFor(() => expect(toastRegion().textContent).toBe("'데이트 장부'로 바꿨어요"))
    expect(within(sidebar()).getByRole('button', { name: '장부 바꾸기, 지금 데이트 장부' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers')
    await waitFor(() => expect(row(/데이트 장부/).getAttribute('aria-current')).toBe('true'))
    expect(main().getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '우리 장부소유자, 구성원 2명장부 설정',
      '데이트 장부편집 가능, 구성원 6명지금 장부장부 설정',
      '회사 동기보기 전용, 구성원 6명장부 설정',
    ])
    await user.click(row(/회사 동기/))
    await waitFor(() => expect(toastRegion().textContent).toBe("'회사 동기'로 바꿨어요"))
  })

  it('지금 장부의 줄을 누르면 아무 일이 없다', async () => {
    const { user } = await open()
    await user.click(row(/우리 장부/))
    expect(toastRegion().textContent).toBe('')
  })

  it('"장부 만들기"를 누르면 장부 만들기(L-02)를 연다', async () => {
    const { user, router } = await open()
    await user.click(main().getByRole('link', { name: '장부 만들기' }))
    expect(await screen.findByRole('heading', { name: '장부 만들기' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/ledgers/new')
  })

  it('넓은 화면의 사이드바 더보기 항목에서 "장부와 공유"는 내보내기 다음이고 이 화면에서 강조한다', async () => {
    await open(1280)
    const link = within(sidebar()).getByRole('link', { name: '장부와 공유' })
    expect(link.getAttribute('aria-current')).toBe('page')
    const names = within(sidebar())
      .getAllByRole('link')
      .map((item) => item.textContent)
    expect(names.slice(names.indexOf('내보내기'), names.indexOf('내보내기') + 2)).toEqual(['내보내기', '장부와 공유'])
  })

  it('연결이 없을 때 처음 들어오면 목록 자리에 불러오지 못했다고 보이고 "장부 만들기"는 남는다', async () => {
    const { user } = await openApp('/more')
    await moreShown()
    const link = main().getByRole('link', { name: '장부와 공유' })
    act(() => goOffline())
    await user.click(link)
    expect(await main().findByText('불러오지 못했어요.')).toBeTruthy()
    expect(main().getByText('연결되면 자동으로 불러올게요.')).toBeTruthy()
    expect(main().getByRole('link', { name: '장부 만들기' })).toBeTruthy()
  })
})
