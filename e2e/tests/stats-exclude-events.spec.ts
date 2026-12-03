import { expect, test } from './support/test'
import { fixBrowserClock } from './support/clock'
import { createEvent, createFirstBankAccount, enterTransaction, newUser, openStats, signUp } from './support/ledger'

/*
 * E-01 월별 통계의 "이벤트 지출 제외"(F-305, P-409, #631)를 실제 서버(server jar와 PostgreSQL)에 붙여 한 번 돌린다.
 * 화면이 excludeEvents=true를 처음 보내는 곳이라 서버가 그 쿼리를 받아 이벤트에 묶인 지출을 뺀 값을 주는지 본다(architect #631).
 *
 * 기대값: 오늘 12:00(브라우저 시계, support/clock.ts)의 지출 12,300원은 오늘 12:00 ~ 13:00 이벤트에 자동으로 묶인다
 * (시작 ≤ 날짜+시각 < 종료, 계약 3절). 끄면 이번 달 지출 12,300원, 켜면 그 지출을 빼 0원이다.
 */

test('이벤트 지출 제외를 켜면 excludeEvents=true로 받아 이벤트에 묶인 지출을 뺀 금액을 보이고, 끄면 되돌린다', async ({
  page,
  isMobile,
}) => {
  const day = await fixBrowserClock(page)
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')
  await enterTransaction(page, isMobile, { type: '지출', amount: '12,300', account: '월급 통장' })
  await createEvent(page, '제주 여행', { calendarDay: day.calendarDay, time: '13:00' })

  await openStats(page, day.monthName)
  const spending = page.getByRole('region', { name: `${day.monthName} 지출`, exact: true })
  await expect(spending).toContainText('12,300원')
  const exclude = page.getByRole('switch', { name: '이벤트 지출 제외' })
  await expect(exclude).not.toBeChecked()

  const excluded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/stats/monthly') &&
      new URL(response.url()).searchParams.get('excludeEvents') === 'true',
  )
  await exclude.click()
  expect((await excluded).status()).toBe(200)
  await expect(exclude).toBeChecked()
  await expect(spending).toContainText('이벤트 지출을 뺀 금액이에요')
  await expect(spending).not.toContainText('12,300원')
  await expect(page.getByText(`이벤트 지출을 빼면 ${day.monthName}에는 지출이 없어요`, { exact: true })).toBeVisible()

  await exclude.click()
  await expect(exclude).not.toBeChecked()
  await expect(spending).toContainText('12,300원')
  await expect(spending).not.toContainText('이벤트 지출을 뺀 금액이에요')
})
