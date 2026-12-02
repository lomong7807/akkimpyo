import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startBackend } from './support/backend'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

const server = startMockServer()

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  // "홈으로"는 홈을 그린다. 홈은 넓은 화면인지 matchMedia로 본다(#601)
  installMatchMedia(390)
  startBackend(server).cookieUser = 'user-1'
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

/** 로그인한 채 연다. */
async function open(path: string) {
  const { router } = await openApp(path)
  await screen.findByRole('heading', { level: 1, name: '찾을 수 없어요.' })
  return router
}

describe('찾을 수 없음(N-01)', () => {
  it.each(['/없는-주소', '/transactions/1/2/3', '/homes', '/home/2026-11'])(
    '화면이 없는 주소 %s에서 안내 문장과 홈으로 가는 길을 보여 준다',
    async (path) => {
      await open(path)
      const main = within(screen.getByRole('main'))
      expect(main.getByRole('heading', { level: 1, name: '찾을 수 없어요.' })).toBeTruthy()
      expect(main.getByText('주소가 바뀌었거나 지워진 항목일 수 있어요.')).toBeTruthy()
      expect(main.getByRole('link', { name: '홈으로' }).getAttribute('href')).toBe('/home')
    },
  )

  it('"홈으로"를 누르면 /home으로 가서 홈을 그린다', async () => {
    const router = await open('/없는-주소')
    fireEvent.click(screen.getByRole('link', { name: '홈으로' }))
    // 주소만 보면 오류 화면에서도 맞는다. 홈의 카드로 홈이 그려졌는지 본다(test-strategy 8절 8번, #601)
    expect(await screen.findByRole('region', { name: '최근 거래' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/home')
    expect(screen.queryByRole('heading', { level: 1, name: '찾을 수 없어요.' })).toBeNull()
  })

  it.each([390, 768, 1280])('폭 %dpx에서 공통 틀 안에 그려 주 메뉴가 함께 보인다', async (width) => {
    await open('/없는-주소')
    setViewportWidth(width)
    expect(screen.getByRole('navigation', { name: '주 메뉴' })).toBeTruthy()
  })

  it('상단 바는 기본 형태라 "뒤로"가 없다', async () => {
    await open('/없는-주소')
    expect(screen.getByRole('banner')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '뒤로' })).toBeNull()
  })

  it('안내 문장의 글자는 토큰을 쓴다', async () => {
    await open('/없는-주소')
    const description = getComputedStyle(screen.getByText('주소가 바뀌었거나 지워진 항목일 수 있어요.'))
    expect(description.font).toBe('var(--text-secondary)')
    expect(description.color).toBe('var(--color-text-secondary)')
  })
})
