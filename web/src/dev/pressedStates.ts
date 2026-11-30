import { useLayoutEffect } from 'react'

/*
 * 카탈로그(#449)에서 눌림 상태를 멈춰 보이게 한다. 공통 컴포넌트의 눌림은 CSS :active뿐이라 누르고 있지 않으면 보이지 않는다.
 * 컴포넌트 코드와 CSS를 고치지 않고, 읽힌 :active 규칙을 "이 표시가 붙은 칸 안"이라는 조건으로 바꾼 사본을 더한다.
 * 그래서 눌림 모양은 언제나 컴포넌트 CSS 그대로다. 카탈로그를 닫으면 사본을 지운다.
 */

/** 이 속성을 붙인 요소와 그 안의 요소는 눌린 모양으로 그린다 */
export const PRESSED_ATTRIBUTE = 'data-catalog-pressed'

const PRESSED_SELECTOR = `:is([${PRESSED_ATTRIBUTE}], [${PRESSED_ATTRIBUTE}] *)`

/** :active 규칙을 눌림 표시 조건으로 바꾼 CSS 글. @media 안의 규칙은 같은 조건으로 감싼다. */
function pressedRules(rules: CSSRuleList): string[] {
  return Array.from(rules).flatMap((rule) => {
    if (rule instanceof CSSStyleRule && rule.selectorText.includes(':active')) {
      return [`${rule.selectorText.replaceAll(':active', PRESSED_SELECTOR)} { ${rule.style.cssText} }`]
    }
    if (!(rule instanceof CSSMediaRule)) return []
    const inner = pressedRules(rule.cssRules)
    return inner.length > 0 ? [`@media ${rule.conditionText} { ${inner.join(' ')} }`] : []
  })
}

/** 카탈로그가 열려 있는 동안 문서에 읽힌 스타일 전체의 눌림 규칙을 둔다. 다른 출처의 스타일은 읽을 수 없으므로 건너뛴다. */
export function usePressedStates() {
  useLayoutEffect(() => {
    const style = document.createElement('style')
    style.dataset.catalogPressedRules = ''
    style.textContent = Array.from(document.styleSheets)
      .flatMap((sheet) => {
        try {
          return pressedRules(sheet.cssRules)
        } catch {
          return []
        }
      })
      .join('\n')
    document.head.append(style)
    return () => style.remove()
  }, [])
}
