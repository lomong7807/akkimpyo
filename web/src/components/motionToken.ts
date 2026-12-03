/**
 * 움직임 토큰(tokens.css, guide 7.1)을 JS에서 쓰는 값으로 읽는 한 곳이다(guide 7.7). 시간, 곡선, 거리 값은 JS에 다시 적지 않는다.
 * 시간은 ms, 거리는 px, 곡선은 CSS 글 그대로(Web Animations의 easing), 나머지는 수다.
 *
 * 토큰은 `calc(120ms * var(--motion-scale))`, `var(--space-24)`(1.5rem)처럼 적혀 있어 글을 직접 풀지 않고 브라우저가 계산하게 한다.
 * 부를 때마다 다시 읽으므로 `--motion-scale`과 움직임 줄이기 설정(배율 0)이 그대로 닿는다. 움직임을 시작할 때 부른다.
 */
const kinds = {
  '--motion-scale': 'number',
  '--motion-fast': 'ms',
  '--motion-base': 'ms',
  '--motion-slow': 'ms',
  '--motion-ease-enter': 'easing',
  '--motion-ease-exit': 'easing',
  '--motion-shift': 'px',
  '--motion-spring-bounce': 'number',
  '--motion-sheet-dismiss-distance': 'number',
  '--motion-sheet-dismiss-velocity': 'number',
  '--motion-sheet-duration': 'ms',
  '--motion-sheet-easing': 'easing',
  '--motion-press-duration': 'ms',
  '--motion-press-scale': 'number',
  '--motion-toast-duration': 'ms',
  '--motion-spinner-duration': 'ms',
  '--motion-bar-fill-duration': 'ms',
  '--motion-bar-fill-easing': 'easing',
} as const

export type MotionToken = keyof typeof kinds

type MotionValue<T extends MotionToken> = (typeof kinds)[T] extends 'easing' ? string : number

/** 브라우저가 계산하게 할 속성. 계산한 값은 시간이 초(`0.12s`), 거리가 px(`24px`)다. */
const computedBy = { ms: 'transition-duration', px: 'margin-left' } as const

export function motionToken<T extends MotionToken>(name: T): MotionValue<T> {
  const kind: (typeof kinds)[MotionToken] | undefined = kinds[name]
  if (kind === undefined) throw new Error(`모르는 움직임 토큰이다: ${name}`)
  if (kind === 'ms' || kind === 'px') return toNumber(name, computed(computedBy[kind], name), kind) as MotionValue<T>

  // 수와 곡선은 적힌 글 그대로라 문서 루트에서 읽는다(var()는 브라우저가 풀어 준다)
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  if (kind === 'easing') {
    if (value === '') throw unreadable(name, value)
    return value as MotionValue<T>
  }
  return toNumber(name, value, '') as MotionValue<T>
}

/**
 * 보이지 않는 요소에 `property: var(name)`을 걸어 브라우저가 계산한 값을 읽는다. 요소는 읽자마자 뺀다.
 * body가 아니라 문서 루트에 붙인다. 화면 코드가 body 아래의 바뀜을 지켜보는 곳이 있다(openModal, ToastProvider).
 * important로 거는 까닭: 움직임 줄이기의 안전망(base.css)이 모든 요소의 transition-duration을 !important 0s로 바꿔,
 * 그대로면 배율을 곱하지 않는 처리 중 원 시간도 0으로 읽힌다. 요소에 직접 건 important는 스타일시트의 important보다 앞선다.
 */
function computed(property: string, name: string): string {
  const probe = document.createElement('div')
  probe.style.setProperty('display', 'none')
  probe.style.setProperty(property, `var(${name})`, 'important')
  document.documentElement.append(probe)
  try {
    return getComputedStyle(probe).getPropertyValue(property).trim()
  } finally {
    probe.remove()
  }
}

/** `0.12s`는 120, `24px`는 24, 단위가 없는 수는 그대로. 읽지 못하면 값을 지어내지 않고 오류를 낸다. */
function toNumber(name: string, value: string, unit: 'ms' | 'px' | ''): number {
  const match = /^(-?[\d.]+(?:e[+-]?\d+)?)(ms|s|px)?$/i.exec(value)
  const [, digits, found = ''] = match ?? []
  const fits = unit === 'ms' ? found === 'ms' || found === 's' : found === unit
  const number = Number(digits)
  if (!match || !fits || !Number.isFinite(number)) throw unreadable(name, value)
  // 초를 ms로 바꿀 때 생기는 0.28 * 1000 = 280.00000000000006 같은 끝자리를 마이크로초에서 끊는다
  return found === 's' ? Math.round(number * 1e6) / 1e3 : number
}

function unreadable(name: string, value: string): Error {
  return new Error(`움직임 토큰 ${name}을 읽지 못했다: "${value}"`)
}
