import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../src/app/routes'
import { renderRoutes } from './support/renderRoutes'
import { setupUser } from './support/testClock'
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
    for (const section of ['buttons', 'fields', 'choices', 'lists', 'values', 'bars', 'messages', 'loading', 'dialogs']) {
      expect(screen.getByTestId(`catalog-${section}`)).toBeTruthy()
    }
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('견본마다 위에 "컴포넌트 이름 · 상태" 이름표를 단다 (#450)', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const samples = Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="sample-"]'))
    expect(samples.length).toBeGreaterThan(50)
    for (const sample of samples) {
      // 이름표는 견본의 첫 줄이다. 이름은 web/src/components의 export 이름이고 여럿이면 쉼표로 잇는다
      expect(sample.firstElementChild?.textContent, sample.dataset.testid).toMatch(/^[A-Z]\w*(, [A-Z]\w*)* · \S/)
    }
    // 한 묶음에 컴포넌트가 여럿인 곳
    expect(within(screen.getByTestId('sample-switch-row-default')).getByText('SwitchRow')).toBeTruthy()
    expect(within(screen.getByTestId('sample-segmented-links-default')).getByText('SegmentedLinks')).toBeTruthy()
    expect(within(screen.getByTestId('sample-password-field-default')).getByText('PasswordField')).toBeTruthy()
    expect(within(screen.getByTestId('sample-dialog-bottom-sheet')).getByText('BottomSheet')).toBeTruthy()
  })

  it('SwitchRow 견본은 고른 칸(목록)을 보이고, 눌림 견본은 고르지 않은 칸(달력)만 누른다 (#450)', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const row = within(screen.getByTestId('sample-switch-row-default'))
    expect(row.getByRole('link', { name: '목록' }).getAttribute('aria-current')).toBe('page')
    expect(row.getByRole('link', { name: '달력' }).hasAttribute('aria-current')).toBe(false)

    const pressed = within(screen.getByTestId('sample-switch-row-pressed-cell'))
    expect(pressed.getByRole('link', { name: '목록' }).getAttribute('aria-current')).toBe('page')
    expect(pressed.getByRole('link', { name: '목록' }).closest('[data-catalog-pressed]')).toBeNull()
    expect(pressed.getByRole('link', { name: '달력' }).hasAttribute('data-catalog-pressed')).toBe(true)
  })

  it('시안 C 견본: 누적 막대(기본·하나뿐·비어 있음), 카테고리 게이지(기본·하나뿐), 16px 아이콘 줄 (#464)', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const bars = within(screen.getByTestId('catalog-bars'))
    for (const id of ['stacked-bar-default', 'stacked-bar-single', 'stacked-bar-empty', 'category-gauge-default', 'category-gauge-single']) {
      expect(bars.getByTestId(`sample-${id}`)).toBeTruthy()
    }
    expect(within(screen.getByTestId('sample-stacked-bar-empty')).queryByRole('list')).toBeNull()
    const icon16 = screen.getByTestId('sample-icon-16').querySelector('svg')!
    expect(getComputedStyle(icon16).width).toBe('var(--size-icon-16)')
  })

  it('시안 C 견본: 큰 금액(HeroAmount)의 기본과 음수 (#465)', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const negative = screen.getByTestId('sample-hero-amount-negative').querySelectorAll('.tabular-nums')
    expect([...negative].map((copy) => copy.textContent)).toEqual(['-3,000원', '-3,000원'])
    const hero = within(screen.getByTestId('catalog-values')).getByTestId('sample-hero-amount-default')
    expect(getComputedStyle(hero.querySelector('p[class*="hero"]')!).font).toBe('var(--text-hero)')
  })

  it('이름·금액 줄(AmountRow) 견본: 기본, 묶음 머리, 합계 굵기, 이름 보조색, 좁을 때 줄바꿈 (#496)', async () => {
    installMatchMedia(390)
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const values = within(screen.getByTestId('catalog-values'))
    const rowOf = (id: string) => values.getByTestId(`sample-amount-row-${id}`).querySelector('p[class*="amountRow"]')!
    expect(rowOf('item').textContent).toBe('급여통장3,210,000원')
    expect(getComputedStyle(rowOf('item').children[1]).font).toBe('var(--text-body-strong)')
    expect(getComputedStyle(rowOf('group').children[0]).font).toBe('var(--text-label)')
    expect(getComputedStyle(rowOf('total').children[1]).font).toBe('var(--text-title)')
    expect(getComputedStyle(rowOf('secondary').children[0]).color).toBe('var(--color-text-secondary)')
    expect(getComputedStyle(rowOf('wrap').children[0]).flex).toBe('1 1 50%')
  })

  it('확인란(Checkbox) 견본: 꺼짐, 켜짐, 오른쪽 글자 버튼. 긴 글 시트(BottomSheet size="full")를 여는 버튼 (#511)', async () => {
    installMatchMedia(390)
    const user = setupUser()
    renderRoutes(routes, '/dev/components')
    await screen.findByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })

    const checked = (id: string) => within(screen.getByTestId(`sample-${id}`)).getByRole<HTMLInputElement>('checkbox').checked
    expect(['checkbox-off', 'checkbox-on', 'checkbox-trailing'].map(checked)).toEqual([false, true, true])
    expect(within(screen.getByTestId('sample-checkbox-trailing')).getByRole('button', { name: '보기' })).toBeTruthy()

    expect(within(screen.getByTestId('sample-dialog-bottom-sheet-full')).getByText('BottomSheet')).toBeTruthy()
    await user.click(screen.getByTestId('open-bottom-sheet-full'))
    expect(screen.getByRole('dialog', { name: '이용약관' }).firstElementChild!.className).toContain('full')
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
