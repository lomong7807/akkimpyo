import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { fixBrowserClock } from './support/clock'
import { createFirstBankAccount, enterTransaction, newUser, openRecentTransaction, signUp } from './support/ledger'

/*
 * 거래 입력·수정(D-04)의 칸과 저장 자리(#442). 입력은 칸만 스크롤하고 저장 자리는 맨 아래에 고정한다(FullScreenForm).
 * 넓은 화면은 내역 옆 오른쪽 칸(#414), 휴대폰은 전체 화면이다. "더 보기"(8)를 펼친 아래의 칸과, 키보드로 옮긴 초점의
 * 테두리가 저장 자리 뒤에 가려지지 않는지 화면의 위치로 본다.
 *
 * 입력의 form은 칸(스크롤하는 영역)과 저장 자리, 두 자식이다. 보이는 칸은 그 스크롤 영역의 안쪽이다.
 */

/** 재는 요소가 칸 영역 밖으로 나가 가려진 높이(px). 위와 아래를 더한다 */
interface Clip {
  /** 잰 요소. 실패할 때 어느 것인지 알린다 */
  name: string
  hidden: number
}

/**
 * 요소가 보이는 범위가 칸 영역 안에 다 드는지 잰다. 칸 영역은 스크롤 영역의 안쪽이고, 저장 자리의 위를 넘지 않는다.
 * whole이면 칸 전체(이름, 칸, 도움말·글자 수)를, 아니면 그 요소와 보이는 초점 테두리(outline)를 잰다.
 */
async function clipOf(element: Locator, whole: boolean): Promise<Clip> {
  return element.evaluate((node, whole) => {
    const form = node.closest('form')!
    const fields = form.firstElementChild!
    const saveBar = form.lastElementChild!
    const port = fields.getBoundingClientRect()
    const visibleTop = port.top + fields.clientTop
    const visibleBottom = Math.min(visibleTop + fields.clientHeight, saveBar.getBoundingClientRect().top)

    const parts = [node]
    if (whole) {
      const labelled = node as HTMLTextAreaElement
      parts.push(...Array.from(labelled.labels ?? []))
      for (const id of (node.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)) {
        parts.push(document.getElementById(id)!)
      }
    }
    const rects = parts.map((part) => part.getBoundingClientRect())
    let top = Math.min(...rects.map((rect) => rect.top))
    let bottom = Math.max(...rects.map((rect) => rect.bottom))
    // 보이는 초점 테두리는 요소 바깥으로 굵기 + 띄움만큼 나간다. 칸의 초점은 투명한 테두리라 안쪽 선만 보인다
    const style = getComputedStyle(node)
    if (node.matches(':focus-visible') && style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)') {
      const ring = Math.max(0, Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset))
      top -= ring
      bottom += ring
    }
    const name = node.getAttribute('aria-label') ?? node.textContent?.trim() ?? node.id
    return { name: `${node.tagName} ${name}`, hidden: Math.max(0, visibleTop - top) + Math.max(0, bottom - visibleBottom) }
  }, whole)
}

/** 소수점 아래로 반올림되는 차이(1px 미만)는 가린 것으로 보지 않는다 */
const ROUNDING = 0.5

async function expectNotHidden(element: Locator, whole: boolean) {
  await expect
    .poll(async () => {
      const { name, hidden } = await clipOf(element, whole)
      return hidden <= ROUNDING ? 'visible' : `${name}: ${hidden}px hidden`
    })
    .toBe('visible')
}

/** 그 칸이 든 칸 영역을 끝까지 스크롤한다 */
async function scrollFieldsToEnd(field: Locator) {
  await field.evaluate((node) => {
    const fields = node.closest('form')!.firstElementChild!
    fields.scrollTo({ top: fields.scrollHeight })
  })
}

/** 지금 초점이 있는 요소 */
function focused(page: Page): Locator {
  return page.locator(':focus')
}

/**
 * 금액(3)에서 Tab으로 메모까지 갔다가 Shift+Tab으로 금액까지 돌아오며, 초점이 간 칸마다 테두리까지 칸 영역 안에 보인다.
 * 지나간 요소의 이름을 돌려준다.
 */
async function tabThroughFields(page: Page, form: Locator): Promise<string[]> {
  const amount = form.getByRole('textbox', { name: '금액' })
  const memo = form.getByRole('textbox', { name: '메모 (선택)', exact: true })
  const passed: string[] = []
  await amount.focus()
  for (const key of ['Tab', 'Shift+Tab']) {
    const end = key === 'Tab' ? memo : amount
    for (let step = 0; step < 20; step++) {
      await page.keyboard.press(key)
      await expectNotHidden(focused(page), false)
      passed.push((await clipOf(focused(page), false)).name)
      if (await end.evaluate((node) => node === document.activeElement)) break
    }
    await expect(end).toBeFocused()
  }
  return passed
}

test('넓은 화면 오른쪽 칸의 거래 수정·입력: 펼친 "더 보기" 아래 메모까지 저장 자리 위에 보이고, Tab으로 옮긴 초점의 테두리도 가려지지 않는다', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, '오른쪽 칸은 넓은 화면(1024px 이상)에만 있다')
  // 창이 낮을수록 칸 영역이 짧아 가려지기 쉽다. Desktop Chrome의 크기를 그대로 적어 둔다
  await page.setViewportSize({ width: 1280, height: 720 })
  const day = await fixBrowserClock(page)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')
  await enterTransaction(page, false, { type: '지출', amount: '12,300', account: '월급 통장' })

  // 거래 수정: 상세(D-06)의 "수정"으로 연다. 수정은 "더 보기"를 펼친 채 연다(D-04 (8))
  await openRecentTransaction(page, `미분류 12,300원 ${day.dayName} 12:00 미분류 · 월급 통장`)
  await page.getByRole('link', { name: '수정', exact: true }).click()
  const edit = page.getByRole('region', { name: '거래 수정', exact: true })
  await expect(edit.getByRole('textbox', { name: '금액' })).toHaveValue('12,300')
  await expect(edit.getByRole('button', { name: '더 보기' })).toHaveAttribute('aria-expanded', 'true')

  const editMemo = edit.getByRole('textbox', { name: '메모 (선택)', exact: true })
  await scrollFieldsToEnd(editMemo)
  await expectNotHidden(editMemo, true)
  const passed = await tabThroughFields(page, edit)
  // 펼친 버튼은 날짜와 시각 사이에 있어 Tab으로 저장 자리 바로 위까지 내려온다
  expect(passed).toContain('BUTTON 더 보기')

  // 거래 입력: 내역에서 누른 사이드바의 "거래 입력"은 오른쪽 칸에 연다. 새 입력은 "더 보기"를 접은 채 연다(D-04 (8))
  await edit.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(page.getByRole('region', { name: '거래 상세', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '거래 입력', exact: true }).first().click()
  const entry = page.getByRole('region', { name: '거래 입력', exact: true })
  const more = entry.getByRole('button', { name: '더 보기' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')

  const entryMemo = entry.getByRole('textbox', { name: '메모 (선택)', exact: true })
  await scrollFieldsToEnd(entryMemo)
  await expectNotHidden(entryMemo, true)
  expect(await tabThroughFields(page, entry)).toContain('BUTTON 더 보기')
})

test('휴대폰 전체 화면의 거래 입력: 저장 자리는 화면 맨 아래에 있고, 펼친 "더 보기" 아래 메모까지 그 위에 보인다', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, '전체 화면 입력의 휴대폰 배치')
  await fixBrowserClock(page)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')

  // 빠른 입력(B-03)은 하단 탭 가운데 칸이다
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '거래 입력', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '거래 입력' })).toBeVisible()
  const entry = page.locator('form').filter({ has: page.getByRole('button', { name: '저장', exact: true }) })
  const more = entry.getByRole('button', { name: '더 보기' })
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')

  // 저장 자리의 아래 끝이 화면의 아래 끝이다
  const save = entry.getByRole('button', { name: '저장', exact: true })
  const saveBarBottom = () => save.evaluate((button) => button.closest('form > *')!.getBoundingClientRect().bottom)
  const screenBottom = await page.evaluate(() => window.innerHeight)
  await expect.poll(saveBarBottom).toBeCloseTo(screenBottom, 0)

  const memo = entry.getByRole('textbox', { name: '메모 (선택)', exact: true })
  await scrollFieldsToEnd(memo)
  await expectNotHidden(memo, true)
  await memo.focus()
  await expectNotHidden(memo, false)
  expect(await saveBarBottom()).toBeCloseTo(screenBottom, 0)
})
