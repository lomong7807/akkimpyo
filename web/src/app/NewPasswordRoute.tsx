import { use } from 'react'
import { checkPasswordResetLink, confirmPasswordReset } from '../api/passwordResetApi'
import NewPasswordPage from '../features/auth/NewPasswordPage'
import { ResetLinkToken } from './resetLinkToken'

/** 새 비밀번호(A-06) 화면에 링크 값과 서버 요청을 넘긴다. */
export default function NewPasswordRoute() {
  return (
    <NewPasswordPage
      token={use(ResetLinkToken)}
      checkLink={checkPasswordResetLink}
      changePassword={confirmPasswordReset}
    />
  )
}
