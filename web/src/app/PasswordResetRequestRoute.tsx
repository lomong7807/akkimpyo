import { useLocation } from 'react-router'
import { requestPasswordResetMail } from '../api/passwordResetApi'
import PasswordResetRequestPage from '../features/auth/PasswordResetRequestPage'
import { passedEmail } from './passedEmail'

/** 비밀번호 재설정 요청(A-05) 화면에 로그인 화면이 넘긴 이메일과 서버 요청을 넘긴다. */
export default function PasswordResetRequestRoute() {
  const { state } = useLocation()
  return <PasswordResetRequestPage requestMail={requestPasswordResetMail} initialEmail={passedEmail(state)} />
}
