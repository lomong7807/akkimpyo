import type { Locator, Page, Route } from '@playwright/test'
import { fixBrowserClock } from './support/clock'
import {
  createFirstBankAccount,
  deleteTransaction,
  enterTransaction,
  expectHomeBalances,
  moveHistoryToPreviousMonth,
  newUser,
  openHistory,
  openHome,
  openStats,
  pressBack,
  signUp,
  toast,
  undoDelete,
} from './support/ledger'
import { expect, test } from './support/test'

/*
 * 움직임 토큰(web/src/styles/tokens.css, guide 7.1)과 움직임 줄이기(7.6)를 실제 브라우저에서 본다(#769).
 * jsdom은 var()와 calc()를 풀지 않아 vitest는 선언된 글과 읽기 함수의 변환만 본다(web/tests/tokens.test.ts, motionToken.test.ts).
 * 여기서는 브라우저가 계산한 값을 JS 읽기 함수(web/src/components/motionToken.ts)와 계산된 스타일로 읽는다.
 * 컴포넌트 카탈로그(/dev/components)는 개발 서버에만 있고 로그인 없이 열린다.
 */

const MODULE = '/src/components/motionToken.ts'
// 화면 전환 코드의 개발 서버 모듈 주소(#806)
const SCREEN_MOTION_CODE = '**/src/app/ScreenMotion.tsx*'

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

  /*
   * 움직임을 켠 채 닫히고 빠지는 길의 연기 테스트(#777). 닫히는 층과 토스트, 접히는 줄은 움직임이 끝나기(Animation.finished)를
   * 기다린 뒤 빠진다(Overlay의 useClosing, Toast, FoldingItems). 다른 e2e는 움직임 줄이기로 돌아 기다릴 움직임이 없으므로
   * 이 길을 지나지 않는다(guide 7.7). 움직임이 끝나지 않아 요소가 남거나 누름을 가리는 결함은 여기서만 보인다.
   * 기다림은 정한 시간이 아니라 요소가 빠지는 것으로 한다. 움직임이 끝나야 맞는 동작을 더하는 PR은 여기에 하나씩 더한다(e2e/README.md).
   */
  for (const { opener, title, closer, what } of [
    { opener: '바닥 시트 열기', title: '정렬', closer: '닫기', what: '바닥 시트를 X로' },
    // 확인 창은 넓은 화면(chromium)이 가운데 창, 휴대폰 배치(webkit-iphone)가 바닥 시트다(DialogFrame, 00-common 5.4)
    { opener: '확인 창 열기', title: '거래를 삭제할까요?', closer: '취소', what: '확인 창을 취소로' },
  ]) {
    test(`${what} 닫으면 닫히는 움직임 뒤에 화면에서 빠지고 아래 화면을 다시 누를 수 있다`, async ({ page }) => {
      await openCatalog(page)
      await page.getByRole('button', { name: opener, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: title, exact: true })
      await expect(dialog).toBeVisible()
      // 움직임이 켜져 있다: 면은 --motion-sheet-duration(200ms) 동안 움직인다. 움직임 줄이기면 0s라 기다릴 것 없이 빠진다
      expect(new Set(await panelDurations(dialog))).toEqual(new Set(['0.2s']))

      await dialog.getByRole('button', { name: closer, exact: true }).click()
      await expect(dialog).toBeHidden()
      // 층이나 닫은 뒤의 덮개(pressGuard)가 남으면 누름이 그것에 막혀 끝나지 않는다
      await kind(page, '수입').click()
      await expect(kind(page, '수입')).toHaveAttribute('aria-checked', 'true')
    })
  }

  test('토스트가 떴다가 보이는 시간이 지나면 흐려지는 움직임 뒤에 화면에서 빠진다(00-common 5.7)', async ({ page, isMobile }) => {
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    await enterTransaction(page, isMobile, { type: '지출', amount: '12,300', account: '월급 통장' })
    const saved = toast(page, '저장했어요')
    await expect(saved).toBeVisible()
    // 움직임이 켜져 있다: 토스트는 --motion-toast-duration(150ms) 동안 흐려지며 사라진다. 움직임 줄이기면 0s다
    expect(await saved.evaluate((region) => getComputedStyle(region.firstElementChild!).transitionDuration)).toBe('0.15s')
    // 마우스가 토스트 위에 남으면 보이는 시간이 멈춘다(설계대로). 누른 자리에서 치운다
    await page.mouse.move(1, 1)
    // 되돌리기가 없는 토스트는 4초 동안 보인다(00-common 5.7). 그 뒤 흐려지는 움직임이 끝나면 빠진다.
    // 기다림의 상한일 뿐 정한 시간을 기다리지 않는다
    await expect(saved).toBeHidden({ timeout: 10_000 })
  })

  /*
   * 넓은 화면 내역(D-01)의 줄 삭제와 되돌리기(guide 7.3 "줄 삭제", #773). 지운 줄은 그 자리에 남아 흐려지며 접힌 뒤 빠지고,
   * 되돌리기로 돌아오면 펴진다. 접히는 중에 돌아오면 그 자리에서 되돌아 펴진다(FoldingItems, 7.2).
   * 휴대폰 배치는 상세가 따로 화면이라 지운 뒤 돌아온 목록에 그 줄이 처음부터 없다. 넓은 화면은 목록이 남아 접힌다.
   * WebKit도 폭을 넓혀 돈다(아이패드 가로처럼 WebKit에서도 넓은 화면이 된다). 그래서 빠른 입력은 사이드바 것이다.
   */
  test.describe('넓은 화면 내역의 지운 줄', () => {
    test.use({ viewport: { width: 1280, height: 720 } })

    test('지우면 접힌 뒤 화면에서 빠지고, 되돌리면 줄 높이로 다시 보인다', async ({ page }) => {
      const rowName = await openHistoryWithTwoRows(page)
      const row = await historyRow(page, rowName('1,000'))
      await openRow(row)
      await deleteTransaction(page)
      // 접히는 동안은 누를 수 없고 화면 읽기에 없다(inert, aria-hidden). 접힘이 끝나면 요소가 빠진다
      await expect(row.shown).toHaveCount(0)
      await expect(row.present).toHaveCount(0)
      await expect(page.getByRole('link', { name: rowName('2,000'), exact: true })).toBeVisible()

      await undoDelete(page)
      await expect(row.shown).toBeVisible()
      await expect.poll(() => foldLook(row.fold)).toEqual(SETTLED)
    })

    test('접히는 중에 되돌리면 빠지지 않고 그 자리에서 되돌아 펴진다', async ({ page }) => {
      const rowName = await openHistoryWithTwoRows(page)
      // 접히는 중에 되돌리려고 줄 펴기와 접기(--motion-slow, 280ms)만 50배(14초)로 늘린다. 다른 움직임은 그대로다
      await page.addStyleTag({ content: `:root { --motion-slow: ${normal['--motion-slow'] * 50}ms; }` })
      const row = await historyRow(page, rowName('1,000'))
      await openRow(row)
      await deleteTransaction(page)
      await expect(row.shown).toHaveCount(0)
      await expect(row.fold).toHaveAttribute('inert')
      expect(await foldLook(row.fold)).toMatchObject({ folding: true, moving: ['running'] })
      const folding = await row.fold.elementHandle()

      await undoDelete(page)
      await expect(row.shown).toBeVisible()
      // 다 접혀 빠진 뒤 돌아왔다면 새 요소다
      expect(await row.fold.evaluate((fold, before) => fold === before, folding)).toBe(true)
      // 되돌아 펴지는 시간은 접히던 시간만큼이다(움직임을 뒤집는다). 기다림의 상한일 뿐이다
      await expect.poll(() => foldLook(row.fold), { timeout: 15_000 }).toEqual(SETTLED)
    })
  })

  /*
   * 화면 전환(guide 7.3, #771). 탭 이동과 줄 열기·뒤로 가기는 브라우저의 View Transitions로 움직이고, 움직이는 동안
   * <html data-screen-motion>에 움직임 종류가 있다(web/src/app/ScreenMotion.tsx, web/src/styles/screenMotion.css).
   * 전환 중에도 누름은 지금 화면에 닿는다(7.2). 두 엔진 모두 찍힌 요소(뿌리를 찍으면 모든 곳)에 누름을 보내지 않으므로 앞 화면 칸만 찍는다.
   * 누름이 막히면 Playwright는 누를 수 없다고 기다리다 실패한다. 움직임 줄이기와 View Transitions가 없는 브라우저는 web의 vitest가 본다.
   */
  test('탭 이동은 내용이 교차 페이드하고, 움직이는 중에도 새 화면을 누를 수 있다', async ({ page }) => {
    const day = await fixBrowserClock(page)
    const motions = await recordScreenMotions(page)
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    // 움직이는 중에 누르려고 시간을 20배(탭 이동 2.4초)로 늘린다
    await page.addStyleTag({ content: ':root { --motion-scale: 20; }' })
    await motions.take()

    // 휴대폰은 하단 탭, 넓은 화면은 사이드바의 "내역"이다. 내역은 주소에 달을 더해 바꿔 넣는데, 그래도 움직임이 이어진다
    await openHistory(page, day.month, day.monthName)
    await expect(page.locator('html')).toHaveAttribute('data-screen-motion', 'tab')
    // 앞 화면의 그림만 새 화면 위에서 사라진다. 새 화면은 찍지 않아 살아 있다
    await expect.poll(() => screenAnimations(page)).toEqual(['::view-transition-old(screen-from) screen-fade-out 2400'])
    // 달 넘기기는 돌던 탭 이동을 끊고 제 전환을 연다(#772)
    await moveHistoryToPreviousMonth(page, day.previousMonth, day.previousMonthName)

    await expect(page.locator('html')).not.toHaveAttribute('data-screen-motion')
    expect(await motions.take()).toEqual(['tab', 'month-previous'])
  })

  /*
   * 달 넘기기(guide 7.3, #772). 다음 달은 오른쪽, 앞 달은 왼쪽에서 들어오고, 앞 달 그림은 같은 쪽으로 밀려 나가며 사라진다.
   * 달 이름과 그 달 내용만 찍고 앞 달·다음 달 버튼은 찍지 않아 움직이는 중에도 누를 수 있다. 거듭 누르면 마지막에 누른 달에 선다.
   */
  test('달 넘기기는 달 이름과 내용만 넘긴 쪽으로 밀고, 움직이는 중에 거듭 눌러도 마지막에 누른 달에서 멈춘다', async ({ page }) => {
    const day = await fixBrowserClock(page)
    const motions = await recordScreenMotions(page)
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    await openHistory(page, day.month, day.monthName)
    await settled(page)
    // 움직이는 중에 누르려고 시간을 20배(앞 달 그림 2.4초, 새 달 4초)로 늘린다
    await page.addStyleTag({ content: ':root { --motion-scale: 20; }' })
    await motions.take()
    const html = page.locator('html')
    const previous = page.getByRole('button', { name: '이전 달', exact: true })

    await page.getByRole('button', { name: '다음 달', exact: true }).click()
    await expect(html).toHaveAttribute('data-screen-motion', 'month-next')
    await expect.poll(() => screenAnimations(page)).toEqual([
      '::view-transition-old(month-body) screen-leave-to-start 2400',
      '::view-transition-old(month-label) screen-leave-to-start 2400',
    ])
    await expect.poll(() => monthAnimations(page)).toEqual(['DIV month-enter-from-end 4000', 'H2 month-enter-from-end 4000'])
    await previous.click()
    await previous.click()
    await previous.click()
    await page.getByRole('button', { name: '다음 달', exact: true }).click()

    await expect(page).toHaveURL(`/transactions?month=${day.previousMonth}`)
    await expect(page.getByRole('heading', { level: 2, name: day.previousMonthName, exact: true })).toBeVisible()
    await expect(html).toHaveAttribute('data-screen-motion', 'month-next')
    await settled(page)
    const seen = await motions.take()
    expect(seen[0]).toBe('month-next')
    expect(seen.at(-1), '마지막에 누른 쪽으로 민다').toBe('month-next')
    expect(seen.every((motion) => motion.startsWith('month'))).toBe(true)
  })

  // 통계(S-01)의 달 넘기기(#815)도 같다. 미는 곳은 달 이름과 그 달 내용(합계 카드부터 아래)이고 달 이동 버튼은 찍지 않는다
  test('통계의 달 넘기기도 달 이름과 합계 카드부터 아래만 밀고, 움직이는 중에 거듭 눌러도 마지막에 누른 달에서 멈춘다', async ({ page }) => {
    const day = await fixBrowserClock(page)
    const motions = await recordScreenMotions(page)
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    await openStats(page, day.monthName)
    await settled(page)
    // 움직이는 중에 누르려고 시간을 20배(앞 달 그림 2.4초, 새 달 4초)로 늘린다
    await page.addStyleTag({ content: ':root { --motion-scale: 20; }' })
    await motions.take()
    const html = page.locator('html')
    const previous = page.getByRole('button', { name: '이전 달', exact: true })

    await page.getByRole('button', { name: '다음 달', exact: true }).click()
    await expect(html).toHaveAttribute('data-screen-motion', 'month-next')
    await expect.poll(() => screenAnimations(page)).toEqual([
      '::view-transition-old(month-body) screen-leave-to-start 2400',
      '::view-transition-old(month-label) screen-leave-to-start 2400',
    ])
    await expect.poll(() => monthAnimations(page)).toEqual(['DIV month-enter-from-end 4000', 'H2 month-enter-from-end 4000'])
    await previous.click()
    await previous.click()
    await previous.click()
    await page.getByRole('button', { name: '다음 달', exact: true }).click()

    await expect(page).toHaveURL(`/stats/monthly?month=${day.previousMonth}`)
    await expect(page.getByRole('heading', { level: 2, name: day.previousMonthName, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: `${day.previousMonthName} 지출`, exact: true })).toBeVisible()
    await settled(page)
    const seen = await motions.take()
    expect(seen[0]).toBe('month-next')
    expect(seen.at(-1), '마지막에 누른 쪽으로 민다').toBe('month-next')
    expect(seen.every((motion) => motion.startsWith('month'))).toBe(true)
  })

  test('목록 ↔ 달력은 내용이 겹쳐 바뀌고, 달력의 달 넘기기는 달 이름과 날짜 줄만 민다', async ({ page }) => {
    const day = await fixBrowserClock(page)
    const motions = await recordScreenMotions(page)
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    await openHistory(page, day.month, day.monthName)
    await settled(page)
    await page.addStyleTag({ content: ':root { --motion-scale: 20; }' })
    await motions.take()
    const html = page.locator('html')

    await page.getByRole('link', { name: '달력', exact: true }).click()
    await expect(html).toHaveAttribute('data-screen-motion', 'tab')
    await expect.poll(() => screenAnimations(page)).toEqual(['::view-transition-old(screen-from) screen-fade-out 2400'])
    await expect(page.getByRole('grid')).toBeVisible()
    await settled(page)
    await page.getByRole('button', { name: '이전 달', exact: true }).click()
    await expect(html).toHaveAttribute('data-screen-motion', 'month-previous')
    await expect.poll(() => screenAnimations(page)).toEqual([
      '::view-transition-old(month-body) screen-leave-to-end 2400',
      '::view-transition-old(month-label) screen-leave-to-end 2400',
    ])
    await expect.poll(() => monthAnimations(page)).toEqual(['H2 month-enter-from-start 4000', 'TBODY month-enter-from-start 4000'])
    await settled(page)
    await page.goBack()

    await expect(page).toHaveURL(`/transactions?month=${day.month}`)
    // 주소는 새 화면을 그리기 전에 바뀐다. 목록이 그려진 뒤(달력에는 목록 | 달력 전환이 없다) 전환이 끝나기를 기다린다
    await expect(page.getByRole('link', { name: '달력', exact: true })).toBeVisible()
    await settled(page)
    expect(await motions.take()).toEqual(['tab', 'month-previous', 'tab'])
  })

  /*
   * 화면 전환 코드(web/src/app/ScreenMotion.tsx)는 첫 그림 뒤에 받는다(#806). 받기 전에는 앱이 전환을 열지 않아 바로 바뀌고,
   * 라우터가 뒤로 가기에 연 전환(앞서 전환으로 오간 주소, 새로고침해도 남는다)도 뿌리를 찍지 않아 누름이 막히지 않는다.
   * 받기는 이 테스트 안에서만 개발 서버의 모듈 주소를 붙잡아 늦춘다. 뿌리가 찍히면 60초 동안 누를 수 없게 그림의 시간을 늘린다.
   */
  test('화면 전환 코드를 받기 전에는 이동과 뒤로 가기가 바로 바뀌고 누름이 막히지 않으며, 받은 뒤의 이동부터 움직인다', async ({ page }) => {
    const day = await fixBrowserClock(page)
    const motions = await recordScreenMotions(page)
    const transitions = await countViewTransitions(page)
    await signUp(page, newUser())
    await createFirstBankAccount(page, '월급 통장', '1,000,000')
    await motions.take()
    // 홈 → 내역을 전환으로 옮겨 라우터가 그 짝을 적어 둔다
    await openHistory(page, day.month, day.monthName)
    await settled(page)
    expect(await motions.take()).toEqual(['tab'])

    const held: Route[] = []
    await page.route(SCREEN_MOTION_CODE, (route) => void held.push(route))
    // 붙잡은 받기가 load를 늦추는 엔진(WebKit)이 있어 새로 고치기와 뒤로 가기는 load를 기다리지 않고 화면을 기다린다
    await page.reload({ waitUntil: 'commit' })
    await expect(page.getByRole('heading', { level: 2, name: day.monthName, exact: true })).toBeVisible()
    await expect.poll(() => held.length, '화면 전환 코드를 받는 중이다').toBeGreaterThan(0)
    const html = page.locator('html')
    await expect(html).not.toHaveAttribute('data-screen-motion-ready')
    const slow = await page.addStyleTag({
      content: '::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation-duration: 60s !important; }',
    })

    // 새로 고친 뒤부터 센다. 새 화면은 전환을 열었다면 그 안에서 그려지므로 그려진 뒤에 센다
    await openHome(page)
    await expectHomeBalances(page, [['은행', '1,000,000원']], '1,000,000원')
    expect(await transitions.count(), '앱은 전환을 열지 않는다').toBe(0)
    await page.goBack({ waitUntil: 'commit' })
    await expect(page.getByRole('heading', { level: 2, name: day.monthName, exact: true })).toBeVisible()
    expect(await transitions.count(), '라우터는 뒤로 가기에 전환을 연다').toBe(1)
    // 뿌리가 찍혔으면 누를 수 없다고 기다리다 실패한다
    await page.getByRole('button', { name: '이전 달', exact: true }).click({ timeout: 3_000 })
    await expect(page.getByRole('heading', { level: 2, name: day.previousMonthName, exact: true })).toBeVisible()
    expect(await transitions.count()).toBe(1)
    expect(await motions.take()).toEqual([])

    for (const route of held) await route.continue()
    await page.unroute(SCREEN_MOTION_CODE)
    await slow.evaluate((tag) => tag.remove())
    await expect(html).toHaveAttribute('data-screen-motion-ready')
    await openHome(page)
    await expectHomeBalances(page, [['은행', '1,000,000원']], '1,000,000원')
    expect(await transitions.count()).toBe(2)
    await settled(page)
    expect(await motions.take()).toEqual(['tab'])
  })

  /*
   * 휴대폰 폭의 줄 열기와 뒤로 가기(guide 7.3, #771). 줄을 열면 거래 상세가 오른쪽에서 들어오고, 뒤로 가면(브라우저의 뒤로,
   * 상단 바의 "뒤로") 거꾸로 돈다. 돌아온 목록은 다시 그려지므로 스크롤 위치(00-common 4.5)와 연 줄의 초점이 맞는지 본다.
   * Chromium도 폭을 줄여 휴대폰 배치(1024px 미만)로 돈다. 높이를 줄여 거래 몇 개로도 목록이 스크롤된다.
   */
  test.describe('휴대폰 폭 내역의 줄 열기와 뒤로 가기', () => {
    test.use({ viewport: { width: 390, height: 560 } })

    test('줄을 열면 앞으로, 뒤로 오면 거꾸로 돌고, 목록은 보던 스크롤 위치이며 연 줄에 초점이 있다', async ({ page }) => {
      const day = await fixBrowserClock(page)
      const motions = await recordScreenMotions(page)
      await signUp(page, newUser())
      await createFirstBankAccount(page, '월급 통장', '1,000,000')
      for (const amount of ['1,000', '2,000', '3,000', '4,000']) await enterTransaction(page, true, { type: '지출', amount, account: '월급 통장' })
      await openHistory(page, day.month, day.monthName)
      await settled(page)
      // 목록 끝까지 내린다(모바일 WebKit은 mouse.wheel이 없다). 맨 아래 줄을 연다
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      const row = page.getByRole('link', { name: `미분류 1,000원 ${day.dayName} 12:00 미분류 · 월급 통장`, exact: true })
      await row.scrollIntoViewIfNeeded()
      const scrolled = await page.evaluate(() => scrollY)
      expect(scrolled, '목록이 스크롤된다').toBeGreaterThan(0)
      await motions.take()

      for (const goBack of [() => page.goBack(), () => pressBack(page)]) {
        await row.click()
        await expect(page.getByRole('heading', { level: 1, name: '거래 상세', exact: true })).toBeVisible()
        await settled(page)
        await goBack()
        await expect(row).toBeFocused()
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrolled)
        await settled(page)
      }
      expect(await motions.take()).toEqual(['forward', 'back', 'forward', 'back'])
    })
  })

  /*
   * 목록을 내린 채 달 넘기기(#817). 휴대폰 폭은 상단 바가 위에 붙어 있어, 그 밑으로 지나간 달 이름·내용의 앞 달 그림이 사라지는
   * 동안 상단 바를 덮을 수 있다. 그림 층의 위를 상단 바만큼 자른다(하단 탭 쪽과 같은 방식, #814).
   */
  test.describe('휴대폰 폭에서 목록을 내린 채 달 넘기기', () => {
    test.use({ viewport: { width: 390, height: 560 } })

    test('사라지는 앞 달 그림이 상단 바 위에 보이지 않는다(내역·달력)', async ({ page }) => {
      const day = await fixBrowserClock(page)
      await signUp(page, newUser())
      await createFirstBankAccount(page, '월급 통장', '1,000,000')
      for (const amount of ['1,000', '2,000', '3,000', '4,000']) await enterTransaction(page, true, { type: '지출', amount, account: '월급 통장' })
      await openHistory(page, day.month, day.monthName)
      await settled(page)
      // 스크롤 막대는 스크롤 위치(달을 넘기면 맨 위로 간다)에 따라 상단 바 옆에서 움직이므로 숨긴다
      await page.addStyleTag({ content: ':root { --motion-scale: 20; scrollbar-width: none; }' })

      await expectTopBarCleanWhileMoving(page, '이전 달')
      await expect(page.getByRole('heading', { level: 2, name: day.previousMonthName, exact: true })).toBeVisible()
      await page.getByRole('link', { name: '달력', exact: true }).click()
      await expect(page.getByRole('grid')).toBeVisible()
      await settled(page)
      await expectTopBarCleanWhileMoving(page, '다음 달')
      await expect(page.getByRole('heading', { level: 2, name: day.monthName, exact: true })).toBeVisible()
    })
  })
})

/**
 * 달 이름 줄이 상단 바 밑에 반 넘게 들어가게 목록을 내리고, 앞 달·다음 달 버튼의 보이는 아래쪽을 눌러 달을 넘긴다(#817).
 * 앞 달 그림이 가장 진한 첫 프레임에 전환을 멈추고, 그대로 상단 바를 찍은 것과 앞 달 그림만 숨기고 찍은 것이 같은지 본다.
 * 두 장을 같은 멈춘 순간에 잇달아 찍어, 앞 달 그림 말고는 다를 것이 없다(누르기 전에 찍은 것과 비교하면 CI의 WebKit에서
 * 화면 귀퉁이 1px이 달랐다). 본 뒤 전환을 마저 돌린다.
 */
async function expectTopBarCleanWhileMoving(page: Page, name: '이전 달' | '다음 달') {
  const button = page.getByRole('button', { name, exact: true })
  const bar = (await page.getByRole('banner').boundingBox())!
  const barBottom = bar.y + bar.height
  const before = (await button.boundingBox())!
  await page.evaluate((by) => scrollBy(0, by), before.y + (before.height * 3) / 4 - barBottom)
  const shown = (await button.boundingBox())!
  expect(shown.y + shown.height / 2, '달 이름 줄이 상단 바 밑에 반 넘게 들어갔다').toBeLessThan(barBottom)
  expect(shown.y + shown.height, '버튼 아래쪽은 보인다').toBeGreaterThan(barBottom + 4)
  const clip = { x: 0, y: 0, width: bar.width, height: barBottom }

  await button.click({ position: { x: shown.width / 2, y: shown.height - 4 } })
  await expect(page.locator('html')).toHaveAttribute('data-screen-motion', /^month-/)
  await expect.poll(() => screenAnimations(page)).toHaveLength(2)
  await moveScreenAnimations(page, 'hold')
  const moving = await page.screenshot({ clip })
  const hide = await page.addStyleTag({
    content: '::view-transition-old(month-label), ::view-transition-old(month-body) { visibility: hidden; }',
  })
  const clean = await page.screenshot({ clip })
  await hide.evaluate((style) => style.remove())
  await moveScreenAnimations(page, 'play')
  await settled(page)

  if (!moving.equals(clean)) {
    await test.info().attach(`${name} 앞 달 그림을 숨긴 상단 바`, { body: clean, contentType: 'image/png' })
    await test.info().attach(`${name} 전환 중 상단 바`, { body: moving, contentType: 'image/png' })
  }
  expect(moving.equals(clean), '전환 중의 상단 바에 앞 달 그림이 없다').toBe(true)
}

/** 지금 도는 화면 전환 그림(::view-transition-*)의 움직임을 첫 프레임에 멈추거나(hold) 다시 돌린다(play) */
function moveScreenAnimations(page: Page, how: 'hold' | 'play') {
  return page.evaluate((how) => {
    for (const animation of document.getAnimations()) {
      if (!(animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')) continue
      if (how === 'play') {
        animation.play()
      } else {
        animation.pause()
        animation.currentTime = 0
      }
    }
  }, how)
}

/**
 * <html data-screen-motion>에 적힌 움직임을 전환마다 하나씩 차례로 모은다(app/ScreenMotion). 페이지를 열기 전에 부른다.
 * `take`는 모은 것을 돌려주고 비운다.
 */
async function recordScreenMotions(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = []
    let last: string | undefined
    Object.assign(window, { __screenMotions: seen })
    new MutationObserver(() => {
      const motion = document.documentElement.dataset.screenMotion
      if (motion !== undefined && motion !== last) seen.push(motion)
      last = motion
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-screen-motion'] })
  })
  return {
    take: () => page.evaluate(() => (window as unknown as { __screenMotions: string[] }).__screenMotions.splice(0)),
  }
}

/** 페이지를 연 뒤(새로 고치면 다시) 연 View Transition(document.startViewTransition을 부른 것)의 수. 페이지를 열기 전에 부른다 */
async function countViewTransitions(page: Page) {
  await page.addInitScript(() => {
    const counter = { opened: 0 }
    Object.assign(window, { __viewTransitions: counter })
    const start = document.startViewTransition?.bind(document)
    if (!start) return
    document.startViewTransition = ((update) => {
      counter.opened += 1
      return start(update)
    }) as typeof document.startViewTransition
  })
  return {
    count: () => page.evaluate(() => (window as unknown as { __viewTransitions: { opened: number } }).__viewTransitions.opened),
  }
}

/** 화면 전환이 끝났다(표시가 지워졌다) */
async function settled(page: Page) {
  await expect(page.locator('html')).not.toHaveAttribute('data-screen-motion')
}

/**
 * 지금 도는 화면 전환 그림(::view-transition-*)의 움직임 "그림 이름 시간(ms)", 이름순.
 * <html data-screen-motion>은 새 화면을 찍기 전에 붙고 움직임은 그 뒤 프레임에 생긴다. 속성을 본 뒤에는 expect.poll로 읽는다(#826)
 */
function screenAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .flatMap((animation) => {
        const effect = animation.effect as KeyframeEffect | null
        if (!effect?.pseudoElement?.startsWith('::view-transition')) return []
        return [`${effect.pseudoElement} ${(animation as CSSAnimation).animationName} ${Number(effect.getTiming().duration)}`]
      })
      .sort(),
  )
}

/** 지금 도는 새 달의 움직임(달 이름과 그 달 내용) "요소 이름 시간(ms)", 이름순. CSS Modules가 이름 앞뒤에 붙인 것은 뗀다 */
function monthAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .flatMap((animation) => {
        const name = /month-enter-from-(end|start)/.exec((animation as CSSAnimation).animationName ?? '')?.[0]
        const effect = animation.effect as KeyframeEffect | null
        if (name === undefined || !effect?.target) return []
        return [`${effect.target.tagName} ${name} ${Number(effect.getTiming().duration)}`]
      })
      .sort(),
  )
}

/** 층(dialog) 안 면(시트나 창)의 transition 시간들 */
function panelDurations(dialog: Locator): Promise<string[]> {
  return dialog.evaluate((layer) => getComputedStyle(layer.firstElementChild!).transitionDuration.split(', '))
}

/**
 * 넓은 화면 내역(D-01)에 오늘 지출 두 줄(1,000원, 2,000원)을 두고 이번 달을 연다. 브라우저 시계를 고정해 줄 이름에 그날이 든다.
 * 돌려주는 것은 금액으로 내역 거래 줄 링크의 이름을 만든다(02 0.4).
 */
async function openHistoryWithTwoRows(page: Page): Promise<(amount: string) => string> {
  const day = await fixBrowserClock(page)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')
  for (const amount of ['1,000', '2,000']) await enterTransaction(page, false, { type: '지출', amount, account: '월급 통장' })
  await openHistory(page, day.month, day.monthName)
  return (amount) => `미분류 ${amount}원 ${day.dayName} 12:00 미분류 · 월급 통장`
}

/**
 * 내역의 거래 줄. `shown`은 화면 읽기에 보이는 줄이고, `present`는 접히는 중(aria-hidden)이어도 잡는다.
 * 숨은 줄은 이름으로 잡을 수 없어(includeHidden은 숨은 글자까지 이름에 넣는다) 보이는 동안 읽은 주소로 잡는다.
 * `fold`는 줄을 감싸 펴고 접는 칸(FoldingItems의 li)이다.
 */
async function historyRow(page: Page, name: string) {
  const shown = page.getByRole('link', { name, exact: true })
  await expect(shown).toBeVisible()
  const present = page.locator(`a[href="${await shown.getAttribute('href')}"]`)
  await expect(present).toHaveCount(1)
  return { shown, present, fold: present.locator('xpath=ancestor::li[1]') }
}

/** 줄을 눌러 오른쪽 칸에 거래 상세를 연다(D-01 (13), #244) */
async function openRow(row: Awaited<ReturnType<typeof historyRow>>) {
  await row.shown.click()
  await expect(row.shown.page().getByRole('heading', { name: '거래 상세', exact: true })).toBeVisible()
}

/** 다 펴져 움직임이 없는 칸 */
const SETTLED = { folding: false, moving: [], opacity: '1', open: true }

/** 펴고 접는 칸의 모양 */
function foldLook(fold: Locator) {
  return fold.evaluate((li) => {
    const { height } = li.getBoundingClientRect()
    const row = li.querySelector('a')!.getBoundingClientRect().height
    return {
      /** 펴거나 접는 중(움직이는 동안만 넘친 것을 자른다) */
      folding: li.hasAttribute('data-folding'),
      /** 칸에 걸린 움직임의 상태 */
      moving: li.getAnimations().map(({ playState }) => playState),
      opacity: getComputedStyle(li).opacity,
      /** 칸이 줄 높이만큼 펴져 있다. 끝난 접힘이 붙들려 남으면 0이다 */
      open: height > 0 && height + 0.5 >= row,
    }
  })
}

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
