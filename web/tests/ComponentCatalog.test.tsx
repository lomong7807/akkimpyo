import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../src/app/routes'
import { renderRoutes } from './support/renderRoutes'
import { installMatchMedia } from './support/viewport'

describe('컴포넌트 카탈로그 (#449)', () => {
  afterEach(() => {
    // 그린 것을 걷은 뒤에 matchMedia 흉내를 걷는다
    cleanup()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('개발 모드에서 /dev/components를 열면 공통 컴포넌트를 묶음별로 그리고 테마는 :root의 data-theme으로 바꾼다', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components?theme=dark')

    expect(await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })).toBeTruthy()
    for (const section of ['buttons', 'fields', 'choices', 'lists', 'values', 'messages', 'loading', 'dialogs']) {
      expect(screen.getByTestId(`catalog-${section}`)).toBeTruthy()
    }
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('운영 빌드에서는 카탈로그 주소가 라우트에 없다', async () => {
    vi.stubEnv('DEV', false)
    vi.resetModules()
    const production = await import('../src/app/routes')

    // 카탈로그 주소는 라우트 맨 위에 더한다
    expect(production.routes.map((route) => route.path)).not.toContain('/dev/components')
    expect(routes.map((route) => route.path)).toContain('/dev/components')
  })
})
