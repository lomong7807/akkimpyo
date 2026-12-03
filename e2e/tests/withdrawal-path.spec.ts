import { expect, test } from './support/test'
import { createFirstBankAccount, newUser, signUp } from './support/ledger'

/*
 * 회원 탈퇴(M-05)로 가는 길(#784, docs/design/guide.md 10.10 C-8). 휴대폰은 하단 탭의 더보기(M-01) 맨 아래 "회원 탈퇴"이고,
 * 넓은 화면은 사이드바 더보기 항목의 "설정" → 설정 목록(M-02 (13))의 "회원 탈퇴"다. 넓은 화면 사이드바에는 "회원 탈퇴"가 없다.
 * 화면에 들어오면 실제 서버에 사전 검사(F-018)를 묻고, 가입한 사람은 혼자 쓰는 장부만 있어 신청할 수 있는 상태다. 신청은 하지 않는다.
 */
test('설정(넓은 화면)이나 더보기(휴대폰)에서 회원 탈퇴 화면에 닿고, 넓은 화면 사이드바에는 회원 탈퇴가 없다', async ({ page, isMobile }) => {
  await signUp(page, newUser())
  await createFirstBankAccount(page, '월급 통장', '1,000,000')

  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await expect(menu.getByRole('link', { name: '회원 탈퇴', exact: true })).toHaveCount(0)
  if (isMobile) {
    await menu.getByRole('link', { name: '더보기', exact: true }).click()
    await expect(page).toHaveURL('/more')
  } else {
    await menu.getByRole('link', { name: '설정', exact: true }).click()
    await expect(page).toHaveURL('/settings')
    await expect(page.getByRole('heading', { level: 1, name: '설정' })).toBeVisible()
  }
  await page.getByRole('main').getByRole('link', { name: '회원 탈퇴', exact: true }).click()

  await expect(page).toHaveURL('/settings/withdrawal')
  await expect(page.getByRole('heading', { name: '회원 탈퇴', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: '탈퇴하면' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '비밀번호', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '탈퇴 신청', exact: true })).toBeVisible()
})
