import type { Locator, Page } from '@playwright/test'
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

/*
 * 고르는 칸의 고른 표시가 새 칸으로 미끄러진다(guide 7.3 고르는 칸, #770).
 * 표시는 상자의 ::before라 요소로 잡을 수 없어 계산된 스타일로 읽는다. x, y는 transform으로 옮긴 거리이고,
 * 칸의 offsetLeft, offsetTop(상자 안쪽 기준)과 같으면 그 칸 위에 있다. 칸은 고르기의 역할과 이름(getByRole)으로 누른다.
 */
interface SegmentLook {
  x: number
  y: number
  width: number
  height: number
  /** 칸마다 [offsetLeft, offsetTop, offsetWidth, offsetHeight] */
  cells: [number, number, number, number][]
  /** 표시의 transition: 속성, 시간, 곡선 */
  mark: [string, string, string]
  /** 칸 글자의 transition: 속성, 시간, 곡선 */
  text: [string, string, string]
  /** 표시에 걸린 움직임 수(멈춘 것 포함, 끝난 것 빼고) */
  moving: number
}

/** 유형 고르기 견본(지출, 수입, 이체. 처음은 지출) */
const kindBox = (page: Page) => page.getByTestId('sample-segmented-choice-default').getByRole('radiogroup', { name: '유형' })
const kind = (page: Page, name: string) => kindBox(page).getByRole('radio', { name })

/** 상자의 표시와 칸. `step`이 있으면 표시에 걸린 움직임을 먼저 그 시점(ms)으로 옮겨 멈추거나 끝낸다('finish') */
function segmentLook(box: Locator, step?: number | 'finish'): Promise<SegmentLook> {
  return box.evaluate((box, step) => {
    const animations = () =>
      document.getAnimations().filter((animation) => {
        const effect = animation.effect as KeyframeEffect | null
        return effect?.target === box && effect.pseudoElement === '::before' && animation.playState !== 'finished'
      })
    for (const animation of animations()) {
      if (step === 'finish') animation.finish()
      else if (step !== undefined) {
        animation.pause()
        animation.currentTime = step
      }
    }
    const mark = getComputedStyle(box, '::before')
    const text = getComputedStyle(box.firstElementChild!)
    const { m41: x, m42: y } = new DOMMatrixReadOnly(mark.transform)
    return {
      x,
      y,
      width: parseFloat(mark.width),
      height: parseFloat(mark.height),
      cells: [...box.children].map((cell) => {
        const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = cell as HTMLElement
        return [offsetLeft, offsetTop, offsetWidth, offsetHeight] as [number, number, number, number]
      }),
      mark: [mark.transitionProperty, mark.transitionDuration, mark.transitionTimingFunction] as [string, string, string],
      text: [text.transitionProperty, text.transitionDuration, text.transitionTimingFunction] as [string, string, string],
      moving: animations().length,
    }
  }, step)
}

/** 표시가 칸 `index` 위에 칸 크기로 있다. offset 값은 정수로 반올림되므로 1px까지 본다 */
function expectOn(look: SegmentLook, index: number) {
  const [left, top, width, height] = look.cells[index]
  expect(Math.abs(look.x - left), `x ${look.x}, 칸 ${index} ${left}`).toBeLessThanOrEqual(1)
  expect(Math.abs(look.y - top), `y ${look.y}, 칸 ${index} ${top}`).toBeLessThanOrEqual(1)
  expect(Math.abs(look.width - width), `폭 ${look.width}, 칸 ${width}`).toBeLessThanOrEqual(1)
  expect(Math.abs(look.height - height), `높이 ${look.height}, 칸 ${height}`).toBeLessThanOrEqual(1)
}

test.describe('고르는 칸의 고른 표시, 움직임을 줄이지 않은 기기(guide 7.3)', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('표시는 --motion-fast(120ms) 동안 ease-enter로 옮겨 가고, 글자 색은 같은 시간에 겹쳐 바뀐다', async ({ page }) => {
    await openCatalog(page)
    const look = await segmentLook(kindBox(page))
    expect(look.mark).toEqual(['transform', '0.12s', 'cubic-bezier(0.2, 0, 0, 1)'])
    expect(look.text).toEqual(['color', '0.12s', 'cubic-bezier(0.2, 0, 0, 1)'])
    expect(look.moving).toBe(0)
    expectOn(look, 0)
  })

  test('새 칸을 고르면 표시가 이전 칸에서 새 칸으로 미끄러지고, 움직이는 중에 다시 고르면 그 자리에서 새 칸으로 간다(7.2)', async ({ page }) => {
    await openCatalog(page)
    // 움직임 중간을 보려고 시간을 20배(2.4초)로 늘린다. 배율이 시간 토큰을 거쳐 표시에 닿는 것도 함께 본다
    await page.addStyleTag({ content: ':root { --motion-scale: 20; }' })
    expect((await segmentLook(kindBox(page))).mark[1]).toBe('2.4s')

    await kind(page, '수입').click()
    await expect(kind(page, '수입')).toHaveAttribute('aria-checked', 'true')
    const middle = await segmentLook(kindBox(page), 600)
    expect(middle.moving).toBe(1)
    const [[expense], [income]] = middle.cells
    expect(middle.x).toBeGreaterThan(expense + 1)
    expect(middle.x).toBeLessThan(income - 1)

    // 멈춘 자리에서 이체를 고르면 새 움직임은 지출이나 수입이 아니라 멈춘 자리에서 시작한다
    await kind(page, '이체').click()
    await expect(kind(page, '이체')).toHaveAttribute('aria-checked', 'true')
    const restart = await segmentLook(kindBox(page), 0)
    expect(restart.moving).toBe(1)
    expect(Math.abs(restart.x - middle.x), `다시 시작한 자리 ${restart.x}, 멈춘 자리 ${middle.x}`).toBeLessThanOrEqual(1)
    const end = await segmentLook(kindBox(page), 'finish')
    expect(end.moving).toBe(0)
    expectOn(end, 2)
  })
})

test.describe('고르는 칸의 고른 표시, 움직임 줄이기(guide 7.6)', () => {
  test('누르면 표시가 움직임 없이 바로 새 칸에 놓인다', async ({ page }) => {
    await openCatalog(page)
    const before = await segmentLook(kindBox(page))
    expect(before.mark).toEqual(['transform', '0s', 'cubic-bezier(0.2, 0, 0, 1)'])
    expect(before.text[1]).toBe('0s')
    await kind(page, '이체').click()
    await expect(kind(page, '이체')).toHaveAttribute('aria-checked', 'true')
    const after = await segmentLook(kindBox(page))
    expect(after.moving).toBe(0)
    expectOn(after, 2)
  })

  test('키보드: 고른 칸에 초점을 두고 화살표를 치면 초점과 고른 칸, 표시가 함께 옮겨진다', async ({ page }) => {
    await openCatalog(page)
    await kind(page, '지출').focus()
    await page.keyboard.press('ArrowLeft')
    await expect(kind(page, '이체')).toBeFocused()
    await expect(kind(page, '이체')).toHaveAttribute('aria-checked', 'true')
    expectOn(await segmentLook(kindBox(page)), 2)
    await page.keyboard.press('ArrowRight')
    await expect(kind(page, '지출')).toBeFocused()
    await expect(kind(page, '지출')).toHaveAttribute('aria-checked', 'true')
    expectOn(await segmentLook(kindBox(page)), 0)
  })

  test('칸이 세로로 쌓이는 좁은 상자에서는 표시가 칸 하나의 높이로 세로로 놓인다(#500)', async ({ page }) => {
    await openCatalog(page)
    // 상자를 감싼 틀이 18em보다 좁으면 쌓인다
    await page.getByTestId('sample-segmented-choice-default').evaluate((sample) => sample.style.setProperty('width', '12em'))
    const stacked = await segmentLook(kindBox(page))
    expect(stacked.cells.map(([left]) => left)).toEqual([0, 0, 0])
    expectOn(stacked, 0)
    await kind(page, '수입').click()
    await expect(kind(page, '수입')).toHaveAttribute('aria-checked', 'true')
    expectOn(await segmentLook(kindBox(page)), 1)
  })

  test('쌓인 칸 하나의 글자가 두 줄로 넘어가도 칸 높이가 같아 표시가 칸 위에 놓인다', async ({ page }) => {
    await openCatalog(page)
    await page.getByTestId('sample-segmented-choice-default').evaluate((sample) => sample.style.setProperty('width', '12em'))
    // 아주 큰 글자에서 긴 칸 글자가 넘어가는 경우를 둘째 칸 글자를 길게 해 흉내 낸다
    await kind(page, '수입').evaluate((cell) => (cell.textContent = '수입 수입 수입 수입 수입 수입'))
    const wrapped = await segmentLook(kindBox(page))
    expect(new Set(wrapped.cells.map(([, , , height]) => height)).size, `칸 높이 ${wrapped.cells.map((cell) => cell[3])}`).toBe(1)
    await kind(page, '이체').click()
    await expect(kind(page, '이체')).toHaveAttribute('aria-checked', 'true')
    expectOn(await segmentLook(kindBox(page)), 2)
  })

  test('목록 | 달력 같은 전환(SegmentedLinks)도 같은 표시가 지금 화면의 칸 위에 있다', async ({ page }) => {
    await openCatalog(page)
    const links = await segmentLook(page.getByTestId('sample-segmented-links-default').getByText('월별').locator('..'))
    expect(links.mark[0]).toBe('transform')
    expectOn(links, 0)
  })
})
