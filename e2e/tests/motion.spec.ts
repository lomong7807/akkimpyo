import type { Page } from '@playwright/test'
import { expect, test } from './support/test'

/*
 * 움직임 토큰(web/src/styles/tokens.css, guide 7.1)과 움직임 줄이기(7.6)를 실제 브라우저에서 본다(#769).
 * jsdom은 var()와 calc()를 풀지 않아 vitest는 선언된 글과 읽기 함수의 변환만 본다(web/tests/tokens.test.ts, motionToken.test.ts).
 * 여기서는 브라우저가 계산한 값을 JS 읽기 함수(web/src/components/motionToken.ts)와 계산된 스타일로 읽는다.
 * 컴포넌트 카탈로그(/dev/components)는 개발 서버에만 있고 로그인 없이 열린다.
 */

const MODULE = '/src/components/motionToken.ts'

const names = [
  '--motion-scale',
  '--motion-fast',
  '--motion-base',
  '--motion-slow',
  '--motion-ease-enter',
  '--motion-ease-exit',
  '--motion-shift',
  '--motion-spring-bounce',
  '--motion-sheet-dismiss-distance',
  '--motion-sheet-dismiss-velocity',
  '--motion-sheet-duration',
  '--motion-sheet-easing',
  '--motion-press-duration',
  '--motion-press-scale',
  '--motion-toast-duration',
  '--motion-spinner-duration',
  '--motion-bar-fill-duration',
  '--motion-bar-fill-easing',
] as const

/** guide 7.1의 값을 ms, px, 수, 곡선 글로 */
const normal = {
  '--motion-scale': 1,
  '--motion-fast': 120,
  '--motion-base': 200,
  '--motion-slow': 280,
  '--motion-ease-enter': 'cubic-bezier(0.2, 0, 0, 1)',
  '--motion-ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
  '--motion-shift': 24,
  '--motion-spring-bounce': 0,
  '--motion-sheet-dismiss-distance': 0.3,
  '--motion-sheet-dismiss-velocity': 500,
  '--motion-sheet-duration': 200,
  '--motion-sheet-easing': 'cubic-bezier(0.2, 0, 0, 1)',
  '--motion-press-duration': 100,
  '--motion-press-scale': 0.98,
  '--motion-toast-duration': 150,
  '--motion-spinner-duration': 800,
  '--motion-bar-fill-duration': 300,
  '--motion-bar-fill-easing': 'ease-out',
} satisfies Record<(typeof names)[number], number | string>

async function openCatalog(page: Page) {
  await page.goto('/dev/components')
  await expect(page.getByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })).toBeVisible({ timeout: 15_000 })
}

/** 앱의 읽기 함수로 토큰을 모두 읽는다 */
function readTokens(page: Page) {
  return page.evaluate(
    async ({ path, names }) => {
      const { motionToken } = await import(path)
      return Object.fromEntries(names.map((name) => [name, motionToken(name)]))
    },
    { path: MODULE, names },
  )
}

/** 견본 안 요소의 계산된 스타일 한 가지 */
function computed(page: Page, sample: string, selector: string, property: string) {
  return page
    .getByTestId(`sample-${sample}`)
    .locator(selector)
    .evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), property)
}

test.describe('움직임을 줄이지 않은 기기', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('JS 읽기 함수가 guide 7.1의 값을 ms, px, 수, 곡선으로 준다', async ({ page }) => {
    await openCatalog(page)
    expect(await readTokens(page)).toEqual(normal)
  })

  test('--motion-scale 한 줄로 시간 토큰과 화면 CSS의 시간이 함께 바뀐다(처리 중 원 빼고)', async ({ page }) => {
    await openCatalog(page)
    await page.addStyleTag({ content: ':root { --motion-scale: 0.5; }' })
    const tokens = await readTokens(page)
    expect(tokens['--motion-base']).toBe(100)
    expect(tokens['--motion-sheet-duration']).toBe(100)
    expect(tokens['--motion-press-duration']).toBe(50)
    expect(tokens['--motion-spinner-duration']).toBe(800)
    expect(await computed(page, 'button-primary-default', 'button', 'transition-duration')).toBe('0.05s')
  })

  test('버튼은 100ms 동안 0.98로 줄어든다(guide 7.4)', async ({ page }) => {
    await openCatalog(page)
    expect(await computed(page, 'button-primary-default', 'button', 'transition-duration')).toBe('0.1s')
    // 눌림 견본은 그려진 뒤 눌림 규칙이 붙어 처음 100ms 동안 줄어든다
    await expect.poll(() => computed(page, 'button-primary-pressed', 'button', 'transform')).toBe('matrix(0.98, 0, 0, 0.98, 0, 0)')
  })
})

// playwright.config.ts가 모든 e2e를 움직임 줄이기로 돌린다(guide 7.7)
test.describe('움직임 줄이기(guide 7.6)', () => {
  test('시간 토큰이 0이 되고 누름 크기가 1이 된다. 처리 중 원과 다른 값은 그대로다', async ({ page }) => {
    await openCatalog(page)
    const zeroed = ['--motion-fast', '--motion-base', '--motion-slow', '--motion-sheet-duration', '--motion-press-duration', '--motion-toast-duration', '--motion-bar-fill-duration']
    expect(await readTokens(page)).toEqual({
      ...normal,
      ...Object.fromEntries(zeroed.map((name) => [name, 0])),
      '--motion-scale': 0,
      '--motion-press-scale': 1,
    })
  })

  test('버튼은 눌러도 크기가 바뀌지 않고, 처리 중 원은 계속 돈다', async ({ page }) => {
    await openCatalog(page)
    expect(await computed(page, 'button-primary-default', 'button', 'transition-duration')).toBe('0s')
    expect(await computed(page, 'button-primary-pressed', 'button', 'transform')).toBe('matrix(1, 0, 0, 1, 0, 0)')
    expect(await computed(page, 'button-primary-busy', '.status-motion', 'animation-duration')).toBe('0.8s')
  })
})
