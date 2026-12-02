import { use } from 'react'
import { checkPasswordResetLink, confirmPasswordReset } from '../api/passwordResetApi'
import { logoutAfterPasswordReset } from '../api/session'
import NewPasswordPage from '../features/auth/NewPasswordPage'
import { ResetLinkToken } from './resetLinkToken'

/** 새 비밀번호(A-06) 화면에 링크 값과 서버 요청을 넘긴다. */
export default function NewPasswordRoute() {
  return (
    <NewPasswordPage
      token={use(ResetLinkToken)}
      checkLink={checkPasswordResetLink}
      changePassword={changePassword}
    />
  )
}

/** 바꾸면 결과를 보이기 전에 이 기기도 로그아웃한다(A-06 성공 뒤 동작, P-107, #563) */
async function changePassword(token: string, newPassword: string): Promise<void> {
  await confirmPasswordReset(token, newPassword)
  logoutAfterPasswordReset()
}
