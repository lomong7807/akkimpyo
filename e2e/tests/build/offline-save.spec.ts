import type { BrowserContext, Locator, Page, Request } from '@playwright/test'
import { expect, test } from '../support/test'
import { fixBrowserClock } from '../support/clock'
import {
  createFirstBankAccount,
  expectHomeBalances,
  expectMonthTotals,
  fillNewTransaction,
  newUser,
  signUp,
  toast,
} from '../support/ledger'

/*
 * 연결이 없을 때 저장한 새 거래가 기기에 쌓이고 다시 연결되면 저절로 보내지는 흐름(F-103, F-105, P-904, #703).
 * 데이터를 잃을 수 있는 길이라 배포 빌드(playwright.build.config.ts)를 실제 서버에 붙여 돌린다.
 * 근거: 화면설계서 02 D-04 예외 처리의 네트워크 오류, 00-common 4.3과 6.5(B-04), 기능정의서 F-103, F-105, P-904, ADR 006 결정 3.
 *
 * - 연결은 브라우저 맥락을 offline으로 바꿔 끊는다(context.setOffline). 앱은 브라우저의 신호와 요청 실패로 연결 없음을 안다.
 * - service worker는 막는다. 켜면 끊긴 동안 받으려 한 조각을 미리 캐시에서 내주어, 입력 화면이 열려 있을 때 쌓는 코드가 이미
 *   기기에 있는지(architect #102, PR #699) 볼 수 없다. 그래서 앱을 연 뒤 끊고 입력 화면을 처음 여는 경우(미리 캐시, F-120)는 보지 않는다.
 * - 계좌 잔액과 이번 달 합계에는 보내지 않은 입력을 더하지 않는다(C-01, 작성자 판단 43). 다시 연결한 뒤 이 값이 바뀌면 서버에 생긴
 *   거래를 서버에서 다시 받은 것이다.
 */

test.use({ serviceWorkers: 'block' })

/** 기기에 쌓았을 때의 토스트(F-103, D-04 네트워크 오류) */
const QUEUED_TOAST = '기기에 저장했어요. 연결되면 보낼게요.'

/**
 * 다시 연결한 뒤 저절로 보내 화면에 닿기까지 기다리는 시간. 브라우저의 online 신호가 늦으면 앱은 연결 확인 요청(첫 간격 5초,
 * web/src/api/connection.ts)으로 연결을 안다. 그 뒤 보내고 서버에서 다시 받는다.
 */
const SEND_TIMEOUT_MS = 20_000

// 테스트 하나가 가입, 첫 계좌, 입력, 끊고 쌓기, 다시 연결해 보내기까지 한다. 위 기다림을 넣어도 넘지 않게 둔다
test.describe.configure({ timeout: 60_000 })

test('연결이 없을 때 저장한 새 거래는 기기에 쌓이고, 다시 연결되면 저절로 보내져 서버에 생긴다', async ({
  page,
  context,
  isMobile,
}) => {
  const day = await fixBrowserClock(page)
  const network = watchNetwork(page, context)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')
  await expectHomeBalances(page, [['은행', '1,000,000원']], '1,000,000원')

  // 연결이 있을 때 거래 입력(D-04)을 열어 칸을 채운 뒤 연결을 끊고 저장한다
  await fillNewTransaction(page, isMobile, { type: '지출', amount: '12,300', account: '월급 통장' })
  await network.settle()
  await network.disconnect()
  await page.getByRole('button', { name: '저장', exact: true }).click()

  // 연결이 없어도 저장할 수 있고 기기에 쌓는다. 화면을 닫고 토스트를 보인다(D-04 네트워크 오류, F-103)
  await expect(toast(page, QUEUED_TOAST)).toBeVisible()
  await expect(page).toHaveURL('/home')
  // B-04 1건. 쌓은 거래는 최근 거래에 "보내지 않음"과 함께 보인다(C-01 (10))
  await expect(syncStatus(page, 1)).toBeVisible()
  await expect(recentRow(page, `미분류 12,300원 ${day.dayName} 12:00 미분류 · 월급 통장 보내지 않음`)).toBeVisible()
  // 쌓는 코드는 입력 화면과 함께 이미 받아져 있다. 끊긴 동안 받으려 한 JS·CSS 조각이 없다(architect #102, #701)
  expect(network.assetsRequestedOffline()).toEqual([])

  // 다시 연결하면 저절로 보낸다(F-105). 보내면 B-04가 사라지고 줄의 "보내지 않음"이 빠진다
  await network.reconnect()
  await expect(anySyncStatus(page)).toHaveCount(0, { timeout: SEND_TIMEOUT_MS })
  await expect(recentRow(page, `미분류 12,300원 ${day.dayName} 12:00 미분류 · 월급 통장`)).toBeVisible()
  // 서버에 생겼다. 1,000,000 - 12,300 = 987,700. 이번 달 지출 12,300, 수입 0, 넘은 돈 12,300 - 0 = 12,300
  await expectHomeBalances(page, [['은행', '987,700원']], '987,700원')
  await expectMonthTotals(page, day.monthName, { expense: '12,300원', income: '0원', remaining: ['넘은 돈', '12,300원'] })
})

test('저장 요청 중에 연결이 끊기면 같은 거래 id로 기기에 쌓고, 다시 연결되면 보내되 서버에 두 번 생기지 않는다', async ({
  page,
  context,
  isMobile,
}) => {
  const day = await fixBrowserClock(page)
  const network = watchNetwork(page, context)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')
  await expectHomeBalances(page, [['은행', '1,000,000원']], '1,000,000원')

  await fillNewTransaction(page, isMobile, { type: '지출', amount: '4,500', account: '월급 통장' })
  await network.settle()

  // 새 거래 만들기 요청이 서버에 닿아 저장된 뒤, 응답이 오기 전에 연결이 끊긴다. 응답을 지어내지 않고 서버의 응답을 버린다
  const created: Sent[] = []
  await page.route(isTransactionCreate, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const response = await route.fetch()
    created.push({ id: transactionIdOf(route.request()), status: response.status() })
    await network.disconnect()
    await route.abort('internetdisconnected')
  })
  await page.getByRole('button', { name: '저장', exact: true }).click()

  // 요청 중에 끊겨도 같은 거래 id로 기기에 쌓고 화면을 닫으며 토스트를 보인다(D-04 네트워크 오류, P-904, P-225)
  await expect(toast(page, QUEUED_TOAST)).toBeVisible()
  await expect(page).toHaveURL('/home')
  // 서버는 처음 받은 것이라 201로 만들었다(ADR 006 결정 3)
  expect(created).toEqual([{ id: expect.any(String), status: 201 }])
  await expect(syncStatus(page, 1)).toBeVisible()
  await expect(recentRow(page, `미분류 4,500원 ${day.dayName} 12:00 미분류 · 월급 통장 보내지 않음`)).toBeVisible()
  expect(network.assetsRequestedOffline()).toEqual([])

  // 다시 연결하면 저절로 보낸다(F-105). 같은 id라 서버는 이미 저장된 것을 200으로 돌려주고 새로 만들지 않는다(ADR 006 결정 3)
  await page.unroute(isTransactionCreate)
  const resent: Sent[] = []
  page.on('response', (response) => {
    const request = response.request()
    if (request.method() !== 'POST' || !isTransactionCreate(new URL(request.url()))) return
    resent.push({ id: transactionIdOf(request), status: response.status() })
  })
  await network.reconnect()
  await expect(anySyncStatus(page)).toHaveCount(0, { timeout: SEND_TIMEOUT_MS })
  // 서버는 이미 그 거래를 가져 보내지 않고 지워도 아래 값은 같다. 그래서 다시 보낸 요청을 직접 본다. 새 id였으면 201이다
  await expect.poll(() => resent).toEqual([{ id: created[0].id, status: 200 }])
  await expect(recentRow(page, `미분류 4,500원 ${day.dayName} 12:00 미분류 · 월급 통장`)).toBeVisible()
  // 1,000,000 - 4,500 = 995,500. 두 번 생겼으면 1,000,000 - 4,500 × 2 = 991,000이고 이번 달 지출은 9,000원이다
  await expectHomeBalances(page, [['은행', '995,500원']], '995,500원')
  await expectMonthTotals(page, day.monthName, { expense: '4,500원', income: '0원', remaining: ['넘은 돈', '4,500원'] })
})

/** 장부의 새 거래 만들기(POST /api/v1/ledgers/{id}/transactions). 같은 주소의 목록 받기(GET)는 라우트 안에서 그대로 보낸다 */
function isTransactionCreate(url: URL): boolean {
  return /^\/api\/v1\/ledgers\/[^/]+\/transactions$/.test(url.pathname)
}

/** 보낸 새 거래 만들기 요청의 거래 id와 서버 응답의 상태 */
interface Sent {
  id: string
  status: number
}

/** 새 거래 만들기 본문의 거래 id. 기기가 만들어 넣는다(P-225) */
function transactionIdOf(request: Request): string {
  return (request.postDataJSON() as { id: string }).id
}

/**
 * 동기화 상태 표시(B-04, 00-common 6.5). 휴대폰은 상단 바, 넓은 화면은 사이드바의 건수 줄(2-4)이고 접근성 이름이 같다.
 * 보낼 수 없음이 없을 때의 이름이다.
 */
function syncStatus(page: Page, count: number): Locator {
  return page.getByRole('link', { name: `보내지 않은 입력 ${count}건, 목록 보기`, exact: true })
}

/** 건수와 상관없는 B-04. 보내지 않은 입력이 0건이면 자리도 없다(F-104) */
function anySyncStatus(page: Page): Locator {
  return page.getByRole('link', { name: /^보내지 않은 입력 \d+건/ })
}

/** 홈의 최근 거래(C-01 (8))의 줄. 줄 링크의 이름은 내역의 거래 줄과 같고, 쌓은 줄은 끝에 "보내지 않음"이 붙는다(02 0.4) */
function recentRow(page: Page, row: string): Locator {
  return page.getByRole('region', { name: '최근 거래', exact: true }).getByRole('link', { name: row, exact: true })
}

/**
 * 연결을 끊고 잇고, 끊긴 동안 페이지가 받으려 한 JS·CSS(배포 빌드의 /assets/…)를 모은다. 페이지를 열기 전에 부른다.
 * 서버 응답으로 끝난 것이든 실패한 것이든 받으려 한 것은 모두 센다.
 */
function watchNetwork(page: Page, context: BrowserContext) {
  let offline = false
  let assetsInFlight = 0
  const requestedOffline: string[] = []

  const isAsset = (request: Request) => /\.(js|css)$/.test(new URL(request.url()).pathname)
  page.on('request', (request) => {
    if (!isAsset(request)) return
    assetsInFlight += 1
    if (offline) requestedOffline.push(new URL(request.url()).pathname)
  })
  const finished = (request: Request) => {
    if (isAsset(request)) assetsInFlight -= 1
  }
  page.on('requestfinished', finished)
  page.on('requestfailed', finished)

  return {
    /**
     * 끊기 전에, 앱이 한가할 때 미리 받는 조각(web/src/app/preloadWhenIdle.ts)을 받기 시작하고 받는 중인 JS·CSS가 없을 때까지
     * 기다린다. 끊긴 뒤에 미리 받기가 돌면 저장과 상관없는 조각을 받으려 한 것으로 세게 된다.
     * 앱과 같은 방법과 값(requestIdleCallback의 timeout 2초, 없으면 200ms 뒤)으로 뒤에 걸어 둔 것이 불렸으면 앞서 걸어 둔 앱의
     * 것은 이미 불렸다.
     */
    async settle() {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 2000 })
            else window.setTimeout(resolve, 200)
          }),
      )
      await expect.poll(() => assetsInFlight).toBe(0)
    },
    async disconnect() {
      offline = true
      await context.setOffline(true)
    },
    async reconnect() {
      await context.setOffline(false)
      offline = false
    },
    assetsRequestedOffline: () => [...requestedOffline],
  }
}
