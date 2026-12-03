import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'

/*
 * 컴포넌트 카탈로그(/dev/components, #449)의 화면 사진 비교(#450). 공통 컴포넌트의 모양이 바뀌면 실패하고,
 * 실패한 실행의 test-results/에 기준(-expected), 이번(-actual), 차이(-diff) 이미지가 남는다. CI는 이것을 아티팩트 e2e-traces로 올린다.
 * 기준 이미지는 CI와 같은 리눅스에서만 맞아 다른 OS에서는 건너뛴다. 만들고 바꾸는 법은 e2e/README.md "화면 사진 비교".
 *
 * 흔들림을 막는 것
 * - 움직임: --motion-scale을 0으로 두어 시간 토큰이 모두 0이다(guide 7.7). 남은 것(처리 중 원)은 toHaveScreenshot의
 *   animations 'disabled'(기본값)가 멈춘다. 다른 e2e와 달리 prefers-reduced-motion은 켜지 않는다(playwright.config.ts).
 *   앱이 줄인 움직임에서 눌림 크기를 1로 바꿔(web/src/styles/tokens.css) 눌림 견본이 기본과 같아진다.
 * - 캐럿: caret 'hide'(기본값).
 * - 크기: 화면은 프로젝트의 기기 값으로 고정이고(chromium 1280×720, webkit-iphone 402×681), scale 'css'(기본값)로 기기 화소 비율과 상관없이 찍는다.
 * - 글꼴: font-display optional이라 첫 그리기에 늦으면 그 문서 끝까지 대체 글꼴로 그린다(web/src/styles/fonts.css).
 *   앱 글꼴로 그렸는지 재 보고, 아니면 받아 둔 글꼴로 한 번 다시 연다.
 * - Skeleton: 0.3초 뒤에 보이므로 "불러오고 있어요."가 뜬 뒤에 찍는다.
 * - 시계와 데이터: 카탈로그가 스스로 2026-11-12 12:00(서울)과 고정 데이터로 그린다.
 * - 마우스: 누른 뒤 화면 왼쪽 위로 옮겨, 연 창 안의 요소가 마우스 아래 모양으로 찍히지 않게 한다.
 */

test.skip(process.platform !== 'linux', '기준 이미지는 CI와 같은 리눅스에서만 맞는다(e2e/README.md "화면 사진 비교")')

test.use({ reducedMotion: 'no-preference' })

type Theme = 'light' | 'dark'

const themes = [['light', '밝은 화면'], ['dark', '어두운 화면']] as const

/** 묶음: [사진 이름, 묶음 제목(region의 이름)] */
const sections = [
  ['buttons', '버튼'],
  ['fields', '입력칸'],
  ['choices', '고르기와 이동'],
  ['lists', '목록과 카드'],
  ['values', '금액과 표시'],
  ['bars', '막대'],
  ['messages', '안내와 오류'],
  ['loading', '불러오는 중'],
  ['dialogs', '창'],
] as const

/**
 * 눌러서 여는 것. 카탈로그 한 장에는 열린 모양이 없어 따로 찍는다.
 * 달력과 고르기 목록은 칸 아래 판(넓은 화면)이나 바닥 시트(휴대폰 폭)로 열리고, 둘 다 연 칸의 이름이 창의 이름이다.
 * 열린 창은 뒤 화면을 덮는 가림막과 자리까지 보도록 화면 전체를 찍는다.
 */
const openStates: readonly { shot: string; trigger: (page: Page) => Locator; dialog: string }[] = [
  { shot: 'calendar', trigger: (page) => page.getByTestId('sample-date-field-default').getByRole('button'), dialog: '날짜' },
  { shot: 'option-list', trigger: (page) => page.getByTestId('sample-picker-field-default').getByRole('button'), dialog: '카테고리' },
  { shot: 'confirm-dialog', trigger: (page) => openButton(page, '확인 창 열기'), dialog: '거래를 삭제할까요?' },
  { shot: 'confirm-dialog-busy', trigger: (page) => openButton(page, '처리 중인 확인 창 열기'), dialog: '거래를 삭제할까요?' },
  { shot: 'confirm-dialog-failure', trigger: (page) => openButton(page, '실패한 확인 창 열기'), dialog: '거래를 삭제할까요?' },
  { shot: 'confirm-dialog-disabled', trigger: (page) => openButton(page, '누를 수 없는 확인 창 열기'), dialog: '거래를 삭제할까요?' },
  { shot: 'bottom-sheet', trigger: (page) => openButton(page, '바닥 시트 열기'), dialog: '정렬' },
  { shot: 'bottom-sheet-full', trigger: (page) => openButton(page, '긴 글 시트 열기'), dialog: '이용약관' },
  { shot: 'center-dialog', trigger: (page) => openButton(page, '가운데 창 열기'), dialog: '안내' },
]

function openButton(page: Page, name: string) {
  return page.getByRole('region', { name: '창', exact: true }).getByRole('button', { name, exact: true })
}

/** 이 문서가 앱 글꼴(Pretendard)로 글자를 그리는지. 같은 글을 앱 글꼴과 대체 글꼴로 그려 폭을 견준다 */
async function drawsWithAppFont(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: '컴포넌트 카탈로그' })).toBeVisible({ timeout: 15_000 })
  return page.evaluate(async () => {
    await document.fonts.ready
    const width = (family: string) => {
      const probe = document.createElement('span')
      probe.style.cssText = `position: absolute; visibility: hidden; white-space: nowrap; font: 400 40px ${family}`
      probe.textContent = '아낌표 컴포넌트 카탈로그 0123456789'
      document.body.append(probe)
      const result = probe.getBoundingClientRect().width
      probe.remove()
      return result
    }
    return width('"Pretendard Variable", monospace') !== width('monospace')
  })
}

async function openCatalog(page: Page, theme: Theme) {
  await page.goto(`/dev/components?theme=${theme}`)
  // 글꼴이 첫 그리기에 늦었다. 이제 받아 두었으므로 다시 열면 첫 그리기에 쓰인다
  if (!(await drawsWithAppFont(page))) await page.reload()
  expect(await drawsWithAppFont(page), '앱 글꼴(Pretendard)로 그린다').toBe(true)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  // 움직임 끄기. 배율은 :root에서 바꿔야 시간 토큰에 닿는다(web/src/styles/tokens.css). 다시 연 뒤에 넣는다
  await page.addStyleTag({ content: ':root { --motion-scale: 0 !important; }' })
  // Skeleton과 FieldsSkeleton은 0.3초 뒤에 뼈대를 보인다(web/src/components/useLoadingMessage.ts)
  await expect(page.getByRole('region', { name: '불러오는 중', exact: true }).getByRole('status')).toHaveText([
    '불러오고 있어요.',
    '불러오고 있어요.',
  ])
}

for (const [theme, themeName] of themes) {
  test.describe(themeName, () => {
    test('카탈로그의 묶음마다 기준 이미지와 같다', async ({ page }) => {
      await openCatalog(page, theme)
      for (const [shot, title] of sections) {
        // 한 묶음이 달라도 나머지 묶음까지 견주어 차이 이미지를 모두 남긴다
        await expect.soft(page.getByRole('region', { name: title, exact: true })).toHaveScreenshot(`${shot}-${theme}.png`)
      }
    })

    for (const { shot, trigger, dialog } of openStates) {
      test(`${shot}를 연 모양이 기준 이미지와 같다`, async ({ page }) => {
        await openCatalog(page, theme)
        await trigger(page).click()
        await expect(page.getByRole('dialog', { name: dialog, exact: true })).toBeVisible()
        await page.mouse.move(0, 0)
        await expect(page).toHaveScreenshot(`${shot}-${theme}.png`)
      })
    }
  })
}
