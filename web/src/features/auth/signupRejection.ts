import { ApiError, type FieldError } from '../../api/apiError'
import type { FieldErrors } from '../../components/useFormFields'
import { invalidEmail } from './email'
import { nameRequired, nameTooLong, nameUnusable, passwordRule, passwordTooLong, type SignupField } from './signupForm'

/* 가입이 거부된 입력란의 이름과 code(ADR 002 4절, #29, 동의는 #504)는 이 파일에만 있다. */

/**
 * 동의가 거부된 까닭. required는 필수 동의가 없음, changed는 보낸 문서 버전이 서버의 지금 버전과 다름이다
 * (frontend 결정 #102: 화면을 새로고침해야 새 문서를 받는다).
 */
export type ConsentRejection = 'required' | 'changed'

export const consentMessages: Record<ConsentRejection, string> = {
  required: '필수 약관에 모두 동의해 주세요.',
  changed: '약관이 바뀌었어요. 화면을 새로고침한 뒤 다시 동의해 주세요.',
}

export interface SignupRejection {
  /** 칸마다의 문구 */
  fields: FieldErrors<SignupField>
  /** 동의 묶음의 까닭. 없으면 동의는 거부되지 않았다 */
  consent?: ConsentRejection
}

/** 서버가 거부한 칸과 동의. 어느 칸인지 알 수 없는 실패면 없다. */
export function rejectionOf(error: Error): SignupRejection | undefined {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_FAILED') return undefined
  const fields: FieldErrors<SignupField> = Object.assign({}, ...error.fieldErrors.map(messageOf))
  const consent = consentRejectionOf(error.fieldErrors)
  return Object.keys(fields).length > 0 || consent ? { fields, consent } : undefined
}

/** 버전이 다르면 다시 동의해도 소용없으므로 새로고침 문구가 앞선다 */
function consentRejectionOf(errors: FieldError[]): ConsentRejection | undefined {
  const fields = new Set(errors.map(({ field }) => field))
  if (fields.has('termsVersion') || fields.has('privacyVersion')) return 'changed'
  if (fields.has('termsAgreed') || fields.has('privacyAgreed')) return 'required'
}

function messageOf({ field, code }: FieldError): FieldErrors<SignupField> {
  switch (field) {
    case 'email':
      return { email: emailMessage(code) }
    case 'password':
      return { password: code === 'TOO_LONG' ? passwordTooLong : passwordRule }
    case 'displayName':
      return { displayName: displayNameMessage(code) }
    default:
      return {}
  }
}

function emailMessage(code: string): string {
  switch (code) {
    case 'DUPLICATE':
      return '이미 가입된 이메일이에요. 로그인해 주세요.'
    case 'NOT_ALLOWED':
      return '지금은 허용된 이메일만 가입할 수 있어요'
    // 탈퇴 유예 중인 계정의 이메일(P-110, #505). 로그인하면 탈퇴가 취소된다(F-019)
    case 'WITHDRAWAL_PENDING':
      return '탈퇴 처리 중인 이메일이에요. 로그인하면 탈퇴가 취소돼요.'
    default:
      return invalidEmail
  }
}

function displayNameMessage(code: string): string {
  switch (code) {
    case 'REQUIRED':
      return nameRequired
    case 'TOO_LONG':
      return nameTooLong
    default:
      return nameUnusable
  }
}
