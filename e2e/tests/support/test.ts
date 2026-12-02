import { expect, test as base } from '@playwright/test'

/*
 * 브라우저가 처음 쪽을 만드는 일을 테스트의 30초 밖에서 미리 한 번 한다.
 * CI의 WebKit은 워커의 첫 newPage가 가끔 26초쯤 걸린다(#453, 같은 시각에 시작한 두 테스트가 함께 그랬다).
 * 그 시간이 테스트 제한(30초)에서 빠져 첫 테스트는 클릭 한 번 못 하고 시간 초과가 났다.
 * 워커 픽스처는 자기 제한을 가지므로 여기서 기다려도 테스트의 시간은 줄지 않는다. 테스트의 기다림은 늘리지 않는다.
 */
const WARM_UP_TIMEOUT_MS = 120_000

export const test = base.extend<object, { warmUp: void }>({
  warmUp: [
    async ({ browser }, use) => {
      const context = await browser.newContext()
      await context.newPage()
      await context.close()
      await use()
    },
    { scope: 'worker', auto: true, timeout: WARM_UP_TIMEOUT_MS },
  ],
})

export { expect }
