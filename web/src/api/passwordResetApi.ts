import { send } from './http'

/* 비밀번호 재설정(F-012, 서버 #503). 메일 요청은 가입 여부와 상관없이 늘 202다. */

export async function requestPasswordResetMail(email: string): Promise<void> {
  await send('/auth/password-reset', { method: 'POST', body: { email }, successStatus: 202 })
}
