import amountStyles from '../../src/components/Amount.module.css'

/**
 * 금액(Amount)을 보이는 글자 전체로 찾는다. getByText(byAmount('25,000원'))처럼 쓴다.
 * Amount는 "원"을 따로 감싸므로(guide 3.2, #438) 요소 자기 글자만 보는 getByText('25,000원')로는 찾지 못한다.
 * 찾는 것은 색, 취소선을 가진 Amount 요소 자체다. 숫자만 든 다른 글자는 찾지 않는다.
 */
export function byAmount(text: string | RegExp) {
  return (_: string, element: Element | null): boolean => {
    if (!element?.classList.contains(amountStyles.amount)) return false
    const shown = element.textContent ?? ''
    return typeof text === 'string' ? shown === text : text.test(shown)
  }
}
