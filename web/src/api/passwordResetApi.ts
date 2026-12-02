import { send } from './http'

/*
 * 비밀번호 재설정(F-012, F-013, 서버 #503·#507). 메일 요청은 가입 여부와 상관없이 늘 202다.
 * 링크 값은 요청 본문으로만 보내고 주소나 로그에 두지 않는다. 쓸 수 없는 링크(모름, 만료, 이미 씀)는 모두 409다.
 */

export async function requestPasswordResetMail(email: string): Promise<void> {
  await send('/auth/password-reset', { method: 'POST', body: { email }, successStatus: 202 })
}

export async function checkPasswordResetLink(token: string): Promise<void> {
  await send('/auth/password-reset/check', { method: 'POST', body: { token }, successStatus: 204 })
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  await send('/auth/password-reset/confirm', { method: 'POST', body: { token, newPassword }, successStatus: 204 })
}
