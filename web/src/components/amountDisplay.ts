/** 금액의 종류. 색과 부호는 종류로만 정한다(Amount). */
export type AmountKind = 'expense' | 'income' | 'transfer' | 'balance' | 'remaining'

const digits = new Intl.NumberFormat('ko-KR')

/**
 * 원 단위 금액이 화면에 보이는 글자(Amount). 화면 읽기 이름에 금액을 넣을 때도 쓴다(계좌 줄 링크 등, #243).
 * 금액 칸의 글자(lib/amountText)와는 다르다. 그것은 칸을 쓰는 화면만 싣는다.
 */
export function amountText(kind: AmountKind, value: number): string {
  return `${amountNumber(kind, value)}원`
}

/** 금액 글자에서 "원"을 뺀 부호와 숫자. Amount는 "원"만 따로 감싸 작고 옅게 보인다(guide 3.2, #438). */
export function amountNumber(kind: AmountKind, value: number): string {
  return `${signOf(kind, value)}${digits.format(Math.abs(value))}`
}

/**
 * 수입·지출 합계의 종류(00-common 2.2). 값 자체가 음수인 합계(환불이 더 큰 날·달, #390)는 잔액처럼 "-"와 본문 글자색이고,
 * 0원인 수입은 부호와 강조색이 없다.
 */
export function totalKind(type: 'income' | 'expense', value: number): 'income' | 'expense' | 'balance' {
  if (type === 'income') return value > 0 ? 'income' : 'balance'
  return value < 0 ? 'balance' : 'expense'
}

/**
 * 남은 돈(수입 − 지출)의 이름. 음수면 "넘은 돈"이고 금액은 부호 없이 보인다(00-common 3.3, 02 0.2, 시안 D D-6).
 * 화면 읽기 이름에도 같은 이름을 쓴다.
 */
export function remainingName(value: number): '남은 돈' | '넘은 돈' {
  return value < 0 ? '넘은 돈' : '남은 돈'
}

/**
 * 거래의 부호는 유형이 정한다. 값의 부호를 보이는 것은 잔액과 합계, 남은 돈뿐이다.
 * 남은 돈은 양수에 "+"를 붙이고(화면설계서 01 작성자 판단 37), 음수는 이름이 "넘은 돈"이라 부호가 없다(02 0.2). 0원은 부호가 없다.
 */
function signOf(kind: AmountKind, value: number): string {
  if (kind === 'income') return '+'
  if (kind === 'remaining') return value > 0 ? '+' : ''
  return kind === 'balance' && value < 0 ? '-' : ''
}
