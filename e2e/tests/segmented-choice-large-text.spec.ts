import { expect, test, type Locator, type Page } from '@playwright/test'
import { fixBrowserClock } from './support/clock'
import { newUser, signUp } from './support/ledger'

/*
 * 유형 고르기(SegmentedChoice)의 칸 글자가 글자 200%에서도 칸 안에 든다(#387).
 * 칸 글자는 고른 알약 안쪽에서 좌우 --space-8(글자 100%에서 8px, 토큰이 rem이라 200%에서 16px)을 띄우고, 넘치면 두 줄로 내려가며 칸 높이가 는다(designer, PR #386 검토).
 * 줄은 낱말 사이에서만 바꾼다. "지출"이 "지/출"처럼 한 글자씩 끊기지 않는다(#500).
 * 상자가 좁으면 칸을 세로로 쌓는다(한 줄에 한 칸, 폭 전체). 쌓여도 고른 칸은 알약이고 칸마다 44px 이상이다(#500).
 * 글자 100%에서는 지금 모양(상자 높이 48px, 글자 한 줄, 칸이 가로 한 줄) 그대로다.
 * 쓰는 화면 K-01 기간·형식, D-04 유형, G-02 계좌 종류, H-01 구분을 실제 서버로 연다.
 */

/** 칸 하나. 위치는 화면 px */
interface OptionBox {
  label: string
  /** 고른 알약(테두리 안쪽)의 좌우 */
  pillLeft: number
  pillRight: number
  paddingLeft: number
  paddingRight: number
  /** 글자 줄 상자들의 좌우·위아래 끝 */
  textLeft: number
  textRight: number
  textTop: number
  textBottom: number
  top: number
  bottom: number
  lines: number
  /** 칸(테두리 포함)의 좌우 */
  left: number
  right: number
  /** 둘 이상의 줄에 걸친 낱말. 한 글자씩 끊긴 낱말이다 */
  brokenWords: string[]
  /** 고른 칸이면 알약의 모서리 둥글기, 아니면 null */
  checkedRadius: string | null
}

interface GroupLayout {
  /** 상자의 위치와 높이 */
  left: number
  right: number
  top: number
  bottom: number
  height: number
  /** 상자 안에서 내용이 제 폭보다 넓은 요소. "요소 글자 내용폭/폭" */
  overflows: string[]
  /** 지금 글자 크기에서 --space-8의 px. 토큰이 rem이라 글자 200%에서는 16px이다 */
  inlinePadding: number
  options: OptionBox[]
}

/** 칸이 놓인 모양. 가로 한 줄, 세로로 쌓임, 그 밖 */
type Arrangement = 'row' | 'column' | 'mixed'

/** 반올림으로 생기는 차이(px) */
const ROUNDING = 1
/** 글자 100%의 상자 높이(--size-field) */
const FIELD_HEIGHT = 48
/** 누르는 영역의 최솟값(px) */
const TOUCH_MIN = 44

function arrangement(layout: GroupLayout): Arrangement {
  const [first, ...rest] = layout.options
  if (rest.every((option) => Math.abs(option.top - first.top) <= ROUNDING)) return 'row'
  const fullWidth = layout.options.every(
    (option) => Math.abs(option.left - first.left) <= ROUNDING && Math.abs(option.right - first.right) <= ROUNDING,
  )
  const descending = layout.options.every((option, index) => index === 0 || option.top >= layout.options[index - 1].bottom - ROUNDING)
  return fullWidth && descending ? 'column' : 'mixed'
}

async function measureGroup(group: Locator): Promise<GroupLayout> {
  return group.evaluate((box) => {
    const overflows = [box, ...Array.from(box.querySelectorAll<HTMLElement>('*'))]
      .filter((element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth)
      .map((element) => `${element.tagName} ${element.textContent?.trim()} ${element.scrollWidth}/${element.clientWidth}`)

    const options = Array.from(box.querySelectorAll<HTMLElement>('[role="radio"]')).map((option) => {
      const rects: DOMRect[] = []
      const walker = document.createTreeWalker(option, NodeFilter.SHOW_TEXT)
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(text)
        rects.push(...Array.from(range.getClientRects()).filter((rect) => rect.width > 0))
      }
      const tops = rects.map((rect) => rect.top).sort((a, b) => a - b)
      // 낱말마다 글자 하나하나의 줄(위치)을 본다. 줄이 둘 이상이면 낱말 안에서 끊겼다
      const brokenWords: string[] = []
      const text = option.firstChild
      if (text?.nodeType === Node.TEXT_NODE) {
        const content = text.textContent ?? ''
        let start = 0
        for (const word of content.split(' ')) {
          const lineTops = new Set<number>()
          for (let index = start; index < start + word.length; index += 1) {
            const range = document.createRange()
            range.setStart(text, index)
            range.setEnd(text, index + 1)
            const charRect = Array.from(range.getClientRects()).find((r) => r.width > 0)
            if (charRect) lineTops.add(Math.round(charRect.top / 4))
          }
          if (lineTops.size > 1) brokenWords.push(word)
          start += word.length + 1
        }
      }
      const rect = option.getBoundingClientRect()
      const style = getComputedStyle(option)
      return {
        label: option.textContent?.trim() ?? '',
        pillLeft: rect.left + parseFloat(style.borderLeftWidth),
        pillRight: rect.right - parseFloat(style.borderRightWidth),
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        textLeft: Math.min(...rects.map((r) => r.left)),
        textRight: Math.max(...rects.map((r) => r.right)),
        textTop: Math.min(...rects.map((r) => r.top)),
        textBottom: Math.max(...rects.map((r) => r.bottom)),
        top: rect.top,
        bottom: rect.bottom,
        lines: tops.filter((top, index) => index === 0 || top - tops[index - 1] > 2).length,
        left: rect.left,
        right: rect.right,
        brokenWords,
        checkedRadius: option.getAttribute('aria-checked') === 'true' ? style.borderTopLeftRadius : null,
      }
    })
    const probe = document.createElement('div')
    probe.style.paddingLeft = 'var(--space-8)'
    document.body.append(probe)
    const inlinePadding = parseFloat(getComputedStyle(probe).paddingLeft)
    probe.remove()
    const rect = box.getBoundingClientRect()
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, overflows, inlinePadding, options }
  })
}

/** 상자가 규칙을 어긴 곳. 비어 있으면 지킨다 */
function brokenRules(layout: GroupLayout, largeText: boolean): string[] {
  const broken = layout.overflows.map((overflow) => `넘침: ${overflow}`)
  if (!largeText && Math.abs(layout.height - FIELD_HEIGHT) > ROUNDING) broken.push(`글자 100%에서 상자 높이 ${layout.height}`)
  const padding = layout.inlinePadding
  for (const option of layout.options) {
    const { label } = option
    if (option.paddingLeft !== padding || option.paddingRight !== padding) {
      broken.push(`${label}: 좌우 안쪽 여백 ${option.paddingLeft}, ${option.paddingRight} ≠ --space-8 ${padding}`)
    }
    if (option.textLeft < option.pillLeft + padding - ROUNDING || option.textRight > option.pillRight - padding + ROUNDING) {
      broken.push(`${label}: 글자(${option.textLeft}~${option.textRight})가 알약 안쪽 ${padding}px(${option.pillLeft}~${option.pillRight})을 넘는다`)
    }
    if (option.textTop < option.top - ROUNDING || option.textBottom > option.bottom + ROUNDING) {
      broken.push(`${label}: 글자가 칸 위아래 밖(${option.textTop}~${option.textBottom}, 칸 ${option.top}~${option.bottom})`)
    }
    if (option.top < layout.top - ROUNDING || option.bottom > layout.bottom + ROUNDING) broken.push(`${label}: 칸이 상자 밖`)
    if (!largeText && option.lines !== 1) broken.push(`${label}: 글자 100%에서 ${option.lines}줄`)
    if (option.brokenWords.length > 0) broken.push(`${label}: 낱말이 끊겼다(${option.brokenWords.join(', ')})`)
    if (option.bottom - option.top < TOUCH_MIN - ROUNDING) broken.push(`${label}: 칸 높이 ${option.bottom - option.top} < ${TOUCH_MIN}`)
    if (option.checkedRadius !== null && option.checkedRadius !== '9999px') broken.push(`${label}: 고른 칸 둥글기 ${option.checkedRadius}`)
  }
  const arranged = arrangement(layout)
  if (arranged === 'mixed') broken.push('칸이 가로 한 줄도 세로 한 줄도 아니다')
  if (!largeText && arranged !== 'row') broken.push(`글자 100%에서 칸이 ${arranged}`)
  return broken
}

/**
 * 화면의 유형 고르기 모두가 글자 100%와 200%에서 규칙을 지키는지 본다. 끝나면 글자를 100%로 돌린다.
 * stackedAtLargeText에 적은 고르기는 글자 200%에서 세로로 쌓여야 한다
 */
async function expectTidyAtBothTextSizes(page: Page, groups: string[], stackedAtLargeText: string[] = []) {
  const locators = groups.map((name) => page.getByRole('radiogroup', { name, exact: true }))
  for (const group of locators) await expect(group).toBeVisible()
  for (const group of locators) await expect.poll(async () => brokenRules(await measureGroup(group), false)).toEqual([])

  // 글자 200%: 토큰이 rem이라 뿌리 글자 크기를 두 배로 한다
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
  for (const group of locators) await expect.poll(async () => brokenRules(await measureGroup(group), true)).toEqual([])
  for (const name of stackedAtLargeText) {
    const group = page.getByRole('radiogroup', { name, exact: true })
    await expect.poll(async () => arrangement(await measureGroup(group)), { message: `${name}이 세로로 쌓인다` }).toBe('column')
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = ''
  })
}

for (const [width, height] of [
  [390, 844],
  [1280, 720],
]) {
  test.describe(`폭 ${width}px`, () => {
    test.use({ viewport: { width, height } })

    test.beforeEach(async ({ isMobile }) => {
      test.skip(isMobile && width >= 1024, '휴대폰 기기는 좁은 폭만 본다')
    })

    test('유형 고르기의 칸 글자가 글자 100%·200%에서 칸 안에 든다', async ({ page }) => {
      await fixBrowserClock(page)
      await signUp(page, newUser())
      // C-02 첫 계좌의 종류
      await page.getByRole('button', { name: '다음', exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: '첫 계좌를 만들어 주세요' })).toBeVisible()
      await expectTidyAtBothTextSizes(page, ['종류'])
      await page.getByRole('textbox', { name: '계좌 이름', exact: true }).fill('월급 통장')
      await page.getByRole('textbox', { name: '시작 잔액' }).fill('1000000')
      await page.getByRole('button', { name: '계좌 만들기', exact: true }).click()
      await expect(page).toHaveURL('/home')

      // K-01 기간("기간 정하기"에서 #386이 봤다)·형식
      await page.goto('/export')
      await expect(page.getByRole('heading', { level: 1, name: '내보내기' })).toBeVisible()
      await expectTidyAtBothTextSizes(page, ['기간', '형식'])

      // D-04 유형
      await page.goto('/transactions/new')
      await expect(page.getByRole('heading', { level: 1, name: '거래 입력' })).toBeVisible()
      // 390px·글자 200%에서 카드 안 유형은 좁아 "지/출"로 끊겼다(#500). 세로로 쌓인다
      await expectTidyAtBothTextSizes(page, ['유형'], width < 1024 ? ['유형'] : [])

      // G-02 계좌 종류
      await page.goto('/accounts/new')
      await expect(page.getByRole('heading', { name: '계좌 추가', exact: true })).toBeVisible()
      await expectTidyAtBothTextSizes(page, ['종류'])

      // H-01 구분
      await page.goto('/categories')
      await expectTidyAtBothTextSizes(page, ['구분'])
    })
  })
}
