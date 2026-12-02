import type { FieldErrors } from '../../components/useFormFields'
import { hasUnusableCharacter, lengthOf, normalizeName } from '../../lib/visibleText'
import { privacyDocument, termsDocument } from '../legal/legalDocuments'
import { emailError, invalidEmail, trimEmail } from './email'

export interface SignupValues {
  email: string
  password: string
  passwordConfirm: string
  displayName: string
}

export type SignupField = keyof SignupValues

/** 화면 위쪽부터 놓인 순서 */
export const signupFields: SignupField[] = ['email', 'password', 'passwordConfirm', 'displayName']

// 서버가 같은 까닭으로 거부해도 쓰는 문구
export const passwordRule = '8자 이상, 영문과 숫자를 함께 써 주세요'
export const passwordTooLong = '72자까지 쓸 수 있어요'
export const nameRequired = '표시 이름을 입력해 주세요'
export const nameTooLong = '1자부터 20자까지 쓸 수 있어요'
export const nameUnusable = '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.'

/** 칸마다 오류 문구. 맞는 칸은 없다(화면설계서 A-03 입력값 오류). */
export function validateSignup(values: SignupValues): FieldErrors<SignupField> {
  return {
    email: newEmailError(values.email),
    password: newPasswordError(values.password),
    passwordConfirm: passwordConfirmError(values.password, values.passwordConfirm),
    displayName: displayNameError(values.displayName),
  }
}

/** 약관 동의 묶음의 필수 세 확인란(A-03 (6), #663) */
export interface Consents {
  terms: boolean
  privacy: boolean
  /** 만 14세 이상이다(owner 결정 #102 2026-12-02). 화면에서만 확인하고 서버로 보내지 않는다(#663) */
  age: boolean
}

export interface NewAccount {
  email: string
  password: string
  displayName: string
  termsAgreed: boolean
  privacyAgreed: boolean
  termsVersion: string
  privacyVersion: string
}

/**
 * 서버에 보낼 값. 맞추는 것은 서버이므로 쓴 그대로다.
 * 표시 이름만 조합형으로 맞춘다. 서버가 받은 값의 글자 수를 세므로(#123 전), 맥에서 복사한 분해형 한글이
 * 화면의 검사만 지나고 거부되지 않게 한다. 동의한 버전은 "보기"로 여는 문서의 버전이다(P-112).
 */
export function toNewAccount({ email, password, displayName }: SignupValues, consents: Consents): NewAccount {
  return {
    email,
    password,
    displayName: displayName.normalize('NFC'),
    termsAgreed: consents.terms,
    privacyAgreed: consents.privacy,
    termsVersion: termsDocument.version,
    privacyVersion: privacyDocument.version,
  }
}

function newEmailError(email: string): string | undefined {
  return emailError(email) ?? (trimEmail(email).length > 254 ? invalidEmail : undefined)
}

/** 새로 정하는 비밀번호의 오류(P-101). 새 비밀번호(A-06)도 쓰고 빈 칸의 문구만 다르다 */
export function newPasswordError(password: string, required = '비밀번호를 입력해 주세요'): string | undefined {
  const normalized = normalizePassword(password)
  if (normalized === '') return required
  if (lengthOf(normalized) > 72) return passwordTooLong
  if (lengthOf(normalized) < 8 || !/[a-z]/i.test(normalized) || !/[0-9]/.test(normalized)) return passwordRule
}

export function passwordConfirmError(
  password: string,
  passwordConfirm: string,
  required = '비밀번호 확인을 입력해 주세요',
): string | undefined {
  if (passwordConfirm === '') return required
  if (normalizePassword(password) !== normalizePassword(passwordConfirm)) return '비밀번호가 서로 달라요'
}

function displayNameError(displayName: string): string | undefined {
  const name = normalizeName(displayName)
  if (name === '') return nameRequired
  if (hasUnusableCharacter(displayName)) return nameUnusable
  if (displayNameLength(displayName) > DISPLAY_NAME_MAX) return nameTooLong
}

export const DISPLAY_NAME_MAX = 20

export function displayNameLength(displayName: string): number {
  return lengthOf(normalizeName(displayName))
}

/** 서버가 검사하고 저장하는 비밀번호(P-101) */
function normalizePassword(password: string): string {
  return password.normalize('NFKC')
}
