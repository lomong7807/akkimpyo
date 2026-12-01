import type { CSSProperties } from 'react'

/** 합계에 대한 몫을 소수 한 자리 %로 쓴 글자(guide 8.1, "24.7%"). 합계가 0 이하면 "0.0%"다. */
export function shareText(amount: number, total: number): string {
  if (total <= 0) return '0.0%'
  return `${(Math.round((amount * 1000) / total) / 10).toFixed(1)}%`
}

/** 가장 큰 값에 대한 막대 폭을 CSS 변수 --share로 넘긴다(guide 8.1). 0~100%로 자른다. */
export function shareWidth(amount: number, largest: number): CSSProperties {
  const percent = largest > 0 ? Math.min(100, Math.max(0, Math.round((amount / largest) * 10_000) / 100)) : 0
  return { '--share': `${percent}%` } as CSSProperties
}
