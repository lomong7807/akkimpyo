import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { fixBrowserClock } from './support/clock'
import {
  createFirstBankAccount,
  enterTransaction,
  fillNewTransaction,
  newUser,
  openRecentTransaction,
  signUp,
} from './support/ledger'

/*
 * 비교 판(ConflictPanel)의 버튼이 글자 200%에서도 판 안에 든다(#398).
 * 판 둘을 실제 서버의 409로 연다.
 * - N-04 같은 거래를 다시 보낸 때의 선택 판 "이미 저장된 거래가 있어요"(#239, B-05와 같은 판): 새 거래 저장의 409 ID_CONFLICT
 * - D-04 다른 곳에서 바뀜 판 "다른 기기에서 먼저 고쳤어요": 거래 수정 저장의 409 STALE_VERSION
 * "다른 기기"는 앱이 보낸 저장을 가로채 금액만 바꾼 같은 요청을 먼저 서버에 보내고, 앱의 요청은 그 뒤에 보내 흉내 낸다.
 *
 * 버튼 둘은 한 줄에 같은 폭으로 놓고, 한 줄에 못 들어가면 주 버튼이 위로 쌓인다. 쌓여도 판 폭보다 긴 글자는 그 버튼 안에서
 * 줄을 바꾼다(designer #398). 글꼴이 실행하는 기기마다 달라 어느 쪽이 되는지는 정하지 않고, 이 규칙이 지켜지는지를 잰다.
 */

/** 버튼 칸 하나의 위치와 글자 줄 수. 위치는 화면 px */
interface ButtonBox {
  label: string
  left: number
  right: number
  top: number
  bottom: number
  height: number
  /** 버튼의 최소 높이(공통 Button의 min-height) */
  minHeight: number
  lines: number
}

interface ActionsLayout {
  /** 버튼 자리(.actions)의 좌우 */
  left: number
  right: number
  /** 버튼 자리 안에서 내용이 제 폭보다 넓은 요소. "요소 내용폭/폭" */
  overflows: string[]
  /** 보조 버튼(닫기 자리), 주 버튼 순서 */
  buttons: ButtonBox[]
}

/** 반올림으로 생기는 차이(px) */
const ROUNDING = 1

/** 판의 버튼 자리를 잰다. labels는 보조 버튼, 주 버튼의 글자다 */
async function measureActions(dialog: Locator, labels: string[]): Promise<ActionsLayout> {
  return dialog.evaluate((node, labels) => {
    const buttons = labels.map(
      (label) => Array.from(node.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)!,
    )
    // 버튼 > 칸 > 버튼 자리(ConflictPanel.tsx)
    const actions = buttons[0].parentElement!.parentElement!
    const overflows = [actions, ...Array.from(actions.querySelectorAll<HTMLElement>('*'))]
      .filter((element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth)
      .map((element) => `${element.tagName} ${element.textContent?.trim()} ${element.scrollWidth}/${element.clientWidth}`)

    /** 글자가 놓인 줄 수. 글자 조각마다 줄 상자를 받아 위치가 다른 줄을 센다 */
    function linesOf(button: HTMLElement): number {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
      const tops: number[] = []
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(text)
        tops.push(...Array.from(range.getClientRects(), (rect) => rect.top))
      }
      tops.sort((a, b) => a - b)
      return tops.filter((top, index) => index === 0 || top - tops[index - 1] > 2).length
    }

    const box = actions.getBoundingClientRect()
    return {
      left: box.left,
      right: box.right,
      overflows,
      buttons: buttons.map((button, index) => {
        const rect = button.getBoundingClientRect()
        return {
          label: labels[index],
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          minHeight: parseFloat(getComputedStyle(button).minHeight),
          lines: linesOf(button),
        }
      }),
    }
  }, labels)
}

/** 버튼 자리가 규칙을 어긴 곳. 비어 있으면 지킨다 */
function brokenRules(layout: ActionsLayout, largeText: boolean): string[] {
  const broken = layout.overflows.map((overflow) => `넘침: ${overflow}`)
  for (const button of layout.buttons) {
    if (button.left < layout.left - ROUNDING || button.right > layout.right + ROUNDING) {
      broken.push(`${button.label}: 버튼 자리 밖(${button.left}~${button.right}, 자리 ${layout.left}~${layout.right})`)
    }
    if (button.height < button.minHeight - ROUNDING) broken.push(`${button.label}: 높이 ${button.height} < ${button.minHeight}`)
    // 글자 100%에서는 지금 배치 그대로 한 줄이다
    if (!largeText && button.lines !== 1) broken.push(`${button.label}: 글자 100%에서 ${button.lines}줄`)
  }
  const [secondary, primary] = layout.buttons
  if (primary === undefined) return broken

  const width = layout.right - layout.left
  if (Math.abs(secondary.top - primary.top) <= ROUNDING) {
    // 한 줄: 두 칸이 같은 폭이고 글자는 한 줄이다
    const widths = [secondary.right - secondary.left, primary.right - primary.left]
    if (Math.abs(widths[0] - widths[1]) > ROUNDING) broken.push(`한 줄인데 폭이 다르다(${widths.join(', ')})`)
    for (const button of layout.buttons) {
      if (button.lines !== 1) broken.push(`${button.label}: 한 줄에 놓였는데 글자가 ${button.lines}줄`)
    }
  } else {
    // 쌓임: 주 버튼이 위이고 두 칸이 자리의 폭 전부다
    if (primary.bottom > secondary.top + ROUNDING) broken.push('쌓였는데 주 버튼이 위가 아니다')
    for (const button of layout.buttons) {
      if (Math.abs(button.right - button.left - width) > ROUNDING) {
        broken.push(`${button.label}: 쌓였는데 폭 ${button.right - button.left} ≠ ${width}`)
      }
    }
  }
  return broken
}

/** 판이 움직임을 마치고 규칙을 지키는지, 글자 100%와 200%에서 본다 */
async function expectTidyAtBothTextSizes(page: Page, dialog: Locator, labels: string[]) {
  for (const button of labels) await expect(dialog.getByRole('button', { name: button, exact: true })).toBeVisible()
  await expect.poll(async () => brokenRules(await measureActions(dialog, labels), false)).toEqual([])

  // 글자 200%: 토큰이 rem이라 뿌리 글자 크기를 두 배로 한다
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
  await expect.poll(async () => brokenRules(await measureActions(dialog, labels), true)).toEqual([])
}

/**
 * 거래 저장 요청(method) 한 번을 가로채, 금액만 바꾼 같은 요청을 먼저 서버에 보낸 뒤 앱의 요청을 보낸다.
 * 앱은 "다른 기기가 먼저 바꾼" 서버의 응답(409)을 받는다.
 */
async function letAnotherDeviceSaveFirst(page: Page, method: 'POST' | 'PUT') {
  let raced = false
  await page.route(
    (url) => /\/transactions(\/[^/]+)?$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== method || raced) return route.fallback()
      raced = true
      const mine = route.request().postDataJSON() as { amount: number }
      await route.fetch({ postData: JSON.stringify({ ...mine, amount: mine.amount + 1000 }) })
      await route.fulfill({ response: await route.fetch() })
    },
  )
}

for (const [width, height] of [
  [390, 844],
  [1280, 720],
]) {
  test.describe(`폭 ${width}px`, () => {
    test.use({ viewport: { width, height } })
    // 휴대폰 배치(1024px 미만)는 하단 탭에서 빠른 입력을 연다
    const narrow = width < 1024

    test.beforeEach(async ({ isMobile }) => {
      test.skip(isMobile && !narrow, '휴대폰 기기는 좁은 폭만 본다')
    })

    test('N-04 같은 거래를 다시 보낸 때의 선택 판: 버튼이 글자 100%·200%에서 판 안에 든다', async ({ page }) => {
      await fixBrowserClock(page)
      await signUp(page, newUser())
      await createFirstBankAccount(page, '월급 통장', '1,000,000')
      await fillNewTransaction(page, narrow, { type: '지출', amount: '12,300', account: '월급 통장' })
      await letAnotherDeviceSaveFirst(page, 'POST')
      await page.getByRole('button', { name: '저장', exact: true }).click()

      const dialog = page.getByRole('dialog', { name: '이미 저장된 거래가 있어요' })
      await expectTidyAtBothTextSizes(page, dialog, ['저장된 내용 그대로', '내 입력으로 고치기'])
    })

    test('D-04 다른 곳에서 바뀜 판: 버튼이 글자 100%·200%에서 판 안에 든다', async ({ page }) => {
      const day = await fixBrowserClock(page)
      await signUp(page, newUser())
      await createFirstBankAccount(page, '월급 통장', '1,000,000')
      await enterTransaction(page, narrow, { type: '지출', amount: '12,300', account: '월급 통장' })
      await openRecentTransaction(page, `미분류 12,300원 ${day.dayName} 12:00 미분류 · 월급 통장`)
      await page.getByRole('link', { name: '수정', exact: true }).click()
      const amount = page.getByRole('textbox', { name: '금액' })
      await expect(amount).toHaveValue('12,300')
      await amount.fill('45000')
      await letAnotherDeviceSaveFirst(page, 'PUT')
      await page.getByRole('button', { name: '저장', exact: true }).click()

      const dialog = page.getByRole('dialog', { name: '다른 기기에서 먼저 고쳤어요' })
      await expectTidyAtBothTextSizes(page, dialog, ['최신 내용 보기', '내 입력 다시 적용'])
    })
  })
}
