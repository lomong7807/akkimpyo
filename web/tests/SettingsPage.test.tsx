import { act, cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startBackend } from './support/backend'
import { setDeviceClock } from './support/clock'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

/*
 * 설정 목록(M-02 (13), F-914)의 지금 줄과 넓은 화면 사이드바의 "설정"(#784, guide 10.10 C-8, 10.14 E-9).
 * 프로필(M-02, #557)이 아직 없어 지금 있는 [출시] 줄(이용약관, 개인정보 처리방침, 회원 탈퇴)만 둔다.
 * 설정 목록은 넓은 화면에만 있다. 휴대폰은 더보기(M-01)에 같은 줄이 있다.
 */

const server = startMockServer()

beforeEach(() => {
  setDeviceClock('2026-11-26T12:00:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  startBackend(server).cookieUser = 'user-1'
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

type Opened = Awaited<ReturnType<typeof openApp>>

const content = () => screen.getByRole('main')
const sidebar = () => within(screen.getByRole('navigation', { name: '주 메뉴' }))
const sidebarNames = () =>
  sidebar()
    .getAllByRole('link')
    .map((link) => link.textContent)
const currentNames = () =>
  sidebar()
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.textContent)
const settingRows = () => within(content()).getAllByRole('link')
const path = ({ router }: Opened) => router.state.location.pathname

/** 넓은 화면으로 홈을 연다. 사이드바는 처음 묶음이라 그려지면 폭의 CSS를 건다 */
async function openWideHome() {
  installMatchMedia(1280)
  const opened = await openApp('/home')
  await screen.findByRole('link', { name: '설정', hidden: true })
  setViewportWidth(1280)
  return opened
}

async function openWide(address: string) {
  installMatchMedia(1280)
  const opened = await openApp(address)
  await screen.findByRole('heading', { level: 1, name: '설정' })
  await act(async () => {})
  setViewportWidth(1280)
  return opened
}

describe('넓은 화면 사이드바(#784)', () => {
  it('더보기 항목 끝(장부와 공유 다음)에 "설정"이 있고 "회원 탈퇴"는 없다', async () => {
    await openWideHome()
    expect(sidebarNames()).toEqual(['홈', '내역', '통계', '이벤트', '계좌', '카테고리', '내보내기', '장부와 공유', '설정'])
    expect(sidebar().queryByRole('link', { name: '회원 탈퇴' })).toBeNull()
    expect(sidebar().getByRole('button', { name: '로그아웃' })).toBeTruthy()
  })

  it('"설정"을 누르면 설정 목록이고 사이드바는 "설정"을 강조한다', async () => {
    const opened = await openWideHome()
    await opened.user.click(sidebar().getByRole('link', { name: '설정' }))
    await screen.findByRole('heading', { level: 1, name: '설정' })
    expect(path(opened)).toBe('/settings')
    expect(currentNames()).toEqual(['설정'])
  })
})

describe('설정 목록(M-02 (13))', () => {
  it('줄은 이용약관, 개인정보 처리방침, 회원 탈퇴 순이고 아이콘과 화살표가 있다. 고르기 전에는 고른 줄이 없다', async () => {
    await openWide('/settings')
    expect(settingRows().map((row) => [row.textContent, row.getAttribute('href')])).toEqual([
      ['이용약관', '/terms'],
      ['개인정보 처리방침', '/privacy'],
      ['회원 탈퇴', '/settings/withdrawal'],
    ])
    for (const row of settingRows()) {
      expect(row.querySelectorAll('svg')).toHaveLength(2)
      expect(row.getAttribute('aria-current')).toBeNull()
    }
  })

  it('"개인정보 처리방침"을 누르면 지금 주소의 문서 화면이다', async () => {
    const opened = await openWide('/settings')
    await opened.user.click(within(content()).getByRole('link', { name: '개인정보 처리방침' }))
    await screen.findByRole('heading', { level: 1, name: '개인정보 처리방침' })
    expect(path(opened)).toBe('/privacy')
  })
})

describe('휴대폰 배치', () => {
  it('설정 목록이 없어 주소로 열면 더보기로 간다', async () => {
    installMatchMedia(390)
    const opened = await openApp('/settings')
    await screen.findByRole('button', { name: '로그아웃' })
    expect(path(opened)).toBe('/more')
    expect(within(content()).getByRole('link', { name: '회원 탈퇴' })).toBeTruthy()
  })

  it('넓은 화면에서 설정 목록을 보다가 창을 좁히면 더보기로 간다', async () => {
    const media = installMatchMedia(1280)
    const opened = await openApp('/settings')
    await screen.findByRole('heading', { level: 1, name: '설정' })
    act(() => media.resizeTo(390))
    await screen.findByRole('button', { name: '로그아웃' })
    expect(path(opened)).toBe('/more')
  })
})
