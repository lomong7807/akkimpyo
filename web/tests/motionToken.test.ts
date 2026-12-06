import { afterEach, describe, expect, it, vi } from 'vitest'
import { motionToken, type MotionToken } from '../src/components/motionToken'
import { readWebFile } from './support/webFile'

/**
 * 브라우저가 계산해 돌려주는 값을 흉내 낸다. jsdom은 var()와 calc()를 풀지 않는다(실제 브라우저는 e2e/tests/motion.spec.ts).
 * 요소에 `var(토큰)`을 건 속성을 읽으면 그 토큰의 값을, 문서 루트의 토큰을 바로 읽으면 그 값을 준다.
 */
function browserComputes(values: Partial<Record<MotionToken, string>>) {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) =>
      ({
        getPropertyValue(property: string) {
          const pointed = /^var\((--[\w-]+)\)$/.exec((element as HTMLElement).style.getPropertyValue(property))?.[1]
          return values[(pointed ?? property) as MotionToken] ?? ''
        },
      }) as CSSStyleDeclaration,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('움직임 토큰 읽기(guide 7.7)', () => {
  it('시간 토큰은 브라우저가 계산한 값을 ms 수로 준다', () => {
    browserComputes({
      '--motion-fast': '0.12s',
      '--motion-base': '0.2s',
      '--motion-slow': '0.28s',
      '--motion-press-duration': '100ms',
    })
    expect(motionToken('--motion-fast')).toBe(120)
    expect(motionToken('--motion-base')).toBe(200)
    expect(motionToken('--motion-slow')).toBe(280)
    expect(motionToken('--motion-press-duration')).toBe(100)
  })

  it('배율을 반으로 줄이면 반이, 움직임 줄이기(배율 0)면 0이 온다', () => {
    browserComputes({ '--motion-base': '0.1s', '--motion-fast': '0s' })
    expect(motionToken('--motion-base')).toBe(100)
    expect(motionToken('--motion-fast')).toBe(0)
  })

  it('거리 토큰은 px 수로 준다', () => {
    browserComputes({ '--motion-shift': '24px' })
    expect(motionToken('--motion-shift')).toBe(24)
  })

  it('곡선은 브라우저가 준 글 그대로 준다(Web Animations의 easing에 그대로 넣는다)', () => {
    browserComputes({ '--motion-ease-exit': ' cubic-bezier(0.4, 0, 1, 1)' })
    expect(motionToken('--motion-ease-exit')).toBe('cubic-bezier(0.4, 0, 1, 1)')
  })

  it('나머지는 수로 준다', () => {
    browserComputes({
      '--motion-scale': '0.5',
      '--motion-press-scale': '1',
      '--motion-spring-bounce': '0',
      '--motion-sheet-dismiss-distance': '0.3',
      '--motion-sheet-dismiss-velocity': ' 500',
    })
    expect(motionToken('--motion-scale')).toBe(0.5)
    expect(motionToken('--motion-press-scale')).toBe(1)
    expect(motionToken('--motion-spring-bounce')).toBe(0)
    expect(motionToken('--motion-sheet-dismiss-distance')).toBe(0.3)
    expect(motionToken('--motion-sheet-dismiss-velocity')).toBe(500)
  })

  it.each([
    ['--motion-fast', ''],
    ['--motion-fast', 'calc(120ms * 1)'],
    ['--motion-shift', '1.5rem'],
    ['--motion-scale', ''],
    ['--motion-spring-bounce', 'auto'],
    ['--motion-ease-enter', ''],
  ] as const)('%s를 "%s"로 받으면 값을 지어내지 않고 오류를 낸다', (name, value) => {
    browserComputes({ [name]: value })
    expect(() => motionToken(name)).toThrow(name)
  })

  // jsdom은 var()가 든 값의 important를 버려 요소의 스타일로는 볼 수 없다. 실제 효과는 e2e/tests/motion.spec.ts가 본다
  it('움직임 줄이기의 안전망(base.css, 시간 !important 0)에 걸리지 않게 계산할 속성을 요소에 important로 건다', () => {
    browserComputes({ '--motion-spinner-duration': '0.8s', '--motion-shift': '24px' })
    const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty')
    motionToken('--motion-spinner-duration')
    motionToken('--motion-shift')
    expect(setProperty).toHaveBeenCalledWith('transition-duration', 'var(--motion-spinner-duration)', 'important')
    expect(setProperty).toHaveBeenCalledWith('margin-left', 'var(--motion-shift)', 'important')
  })

  it('계산하려고 붙인 요소를 남기지 않는다', () => {
    browserComputes({ '--motion-fast': '0.12s', '--motion-shift': '24px' })
    const before = document.documentElement.innerHTML
    motionToken('--motion-fast')
    motionToken('--motion-shift')
    expect(document.documentElement.innerHTML).toBe(before)
  })

  it('tokens.css의 움직임 토큰을 모두 읽을 수 있다', () => {
    const declared = [...readWebFile('src/styles/tokens.css').matchAll(/^\s*(--motion-[\w-]+)\s*:/gm)].map((match) => match[1])
    expect(declared.length).toBeGreaterThan(0)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element) =>
        ({
          getPropertyValue(property: string) {
            if ((element as HTMLElement).style.getPropertyValue(property) === '') return '0'
            return property === 'transition-duration' ? '0s' : '0px'
          },
        }) as CSSStyleDeclaration,
    )
    for (const name of declared) expect(() => motionToken(name as MotionToken), name).not.toThrow()
  })
})
