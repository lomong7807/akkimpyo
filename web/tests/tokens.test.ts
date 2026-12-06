import { globSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { readWebFile, webPath } from './support/webFile'

// 값은 docs/design/tokens.md와 글자 그대로 같아야 한다. B안이 더하거나 바꾼 값은 docs/design/plan-b.md 2절을 따른다.
const colors = {
  '--color-bg': ['#F6F7F8', '#0F1214'],
  '--color-surface': ['#FFFFFF', '#181C1F'],
  '--color-inverse': ['#15181B', '#ECEFF1'],
  '--color-scrim': ['rgba(15, 18, 20, 0.40)', 'rgba(0, 0, 0, 0.60)'],
  '--color-text': ['#15181B', '#ECEFF1'],
  '--color-text-secondary': ['#5B6670', '#98A3AC'],
  '--color-on-accent': ['#FFFFFF', '#0F1214'],
  '--color-on-danger': ['#FFFFFF', '#0F1214'],
  '--color-on-inverse': ['#FFFFFF', '#0F1214'],
  '--color-inverse-action': ['#3CCB9E', '#0F7B5F'],
  '--color-border': ['#E4E7EA', '#2A3035'],
  '--color-border-strong': ['#808B94', '#646E77'],
  '--color-accent': ['#0F7B5F', '#3CCB9E'],
  '--color-danger': ['#C4372C', '#F0796E'],
  '--color-accent-weak': ['#E7F3EE', '#16322A'],
  '--color-press': ['#EFF1F3', '#21262A'],
} as const

/** 카테고리 색(plan-b 3절). 키마다 [밝은 화면 아이콘, 밝은 화면 원, 어두운 화면 아이콘, 어두운 화면 원]이고 hex는 표와 글자 그대로다. */
const categoryHexes = {
  food: ['#c06325', '#ffe8da', '#f5a06f', '#422616'],
  cafe: ['#b07100', '#fdecd5', '#e4ac59', '#3c2a0e'],
  transport: ['#3284d0', '#ddf1ff', '#7abdff', '#192f46'],
  housing: ['#7971d0', '#ebecff', '#afacff', '#2b2a46'],
  household: ['#00989a', '#d5f6f6', '#3bcfcf', '#023536'],
  health: ['#c6585d', '#ffe6e5', '#fb9797', '#442323'],
  culture: ['#a462b4', '#f9e7fe', '#d99ee7', '#39253d'],
  shopping: ['#bc598c', '#ffe5f2', '#f197c2', '#412331'],
  gift: ['#c35775', '#ffe5eb', '#f896ad', '#43232a'],
  education: ['#008fbe', '#d7f4ff', '#51c7f1', '#0a3341'],
  salary: ['#1c985a', '#ddf6e4', '#73ce95', '#173523'],
  'side-income': ['#599234', '#e5f4dd', '#96c979', '#233319'],
  allowance: ['#009a7b', '#d7f7ed', '#52d0b3', '#0a362c'],
  neutral: ['#808080', '#eeeeee', '#b7b7b7', '#2e2e2e'],
} as const

/** 카테고리 아이콘 색(`--color-category-{키}`)과 원 바탕(`-weak`)의 [밝은 화면, 어두운 화면] */
const categoryColors: Record<string, readonly [string, string]> = Object.fromEntries(
  Object.entries(categoryHexes).flatMap(([key, [icon, circle, darkIcon, darkCircle]]) => [
    [`--color-category-${key}`, [icon, darkIcon]],
    [`--color-category-${key}-weak`, [circle, darkCircle]],
  ]),
)

const shadows = {
  '--shadow-card': ['0 1px 2px rgba(15, 18, 20, 0.04), 0 2px 8px rgba(15, 18, 20, 0.04)', 'none'],
  '--shadow-quick-entry': ['0 4px 12px rgba(15, 18, 20, 0.16)', '0 4px 12px rgba(0, 0, 0, 0.48)'],
  '--shadow-sheet': ['0 -2px 16px rgba(15, 18, 20, 0.12)', '0 -2px 16px rgba(0, 0, 0, 0.48)'],
  '--shadow-dialog': ['0 8px 24px rgba(15, 18, 20, 0.12)', '0 8px 24px rgba(0, 0, 0, 0.48)'],
} as const

/** 글자 토큰: [굵기, 크기(px), 줄 높이(px)] */
const texts = {
  '--text-hero': [700, 36, 44],
  '--text-amount-input': [700, 32, 40],
  '--text-card-title': [700, 17, 24],
  '--text-title': [700, 20, 28],
  '--text-body': [400, 16, 24],
  '--text-body-strong': [600, 16, 24],
  '--text-label': [600, 14, 20],
  '--text-secondary': [400, 14, 20],
  '--text-caption': [400, 13, 18],
} as const

const spaces = {
  '--space-4': 4,
  '--space-8': 8,
  '--space-12': 12,
  '--space-16': 16,
  '--space-20': 20,
  '--space-24': 24,
  '--space-32': 32,
  '--space-40': 40,
} as const

const sizes = {
  '--size-topbar': 56,
  '--size-tabbar': 56,
  '--size-quick-entry': 44,
  '--size-button': 48,
  '--size-button-secondary': 44,
  '--size-field': 48,
  '--size-touch': 44,
  '--size-chip': 24,
  '--size-chip-choice': 32,
  '--size-icon-16': 16,
  '--size-icon-20': 20,
  '--size-icon-24': 24,
  '--size-row': 56,
  '--size-toast': 56,
  '--size-sheet-handle': 36,
  '--size-category-icon': 40,
  '--size-category-icon-small': 28,
  '--size-stacked-bar': 12,
  '--size-gauge': 8,
  '--size-legend-dot': 8,
} as const

const widths = {
  '--width-content-narrow': 640,
  '--width-content-wide': 960,
  '--width-auth': 400,
  '--width-sidebar': 240,
  '--width-list-min': 360,
  '--width-side-panel': 440,
  '--width-field-panel': 320,
  '--width-full-screen-form': 560,
  '--width-dialog': 480,
  '--width-toast': 480,
  '--width-welcome': 480,
  '--width-content-form': 480,
} as const

const heights = {
  '--height-field-panel': 360,
} as const

/** 움직임 토큰(guide 7.1의 두 표). 있던 토큰은 이름을 지키고 새 토큰을 가리킨다 */
const motions = {
  '--motion-scale': '1',
  '--motion-fast': 'calc(120ms * var(--motion-scale))',
  '--motion-base': 'calc(200ms * var(--motion-scale))',
  '--motion-slow': 'calc(280ms * var(--motion-scale))',
  '--motion-ease-enter': 'cubic-bezier(0.2, 0, 0, 1)',
  '--motion-ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
  '--motion-shift': 'var(--space-24)',
  '--motion-spring-bounce': '0',
  '--motion-sheet-dismiss-distance': '0.3',
  '--motion-sheet-dismiss-velocity': '500',
  '--motion-sheet-duration': 'var(--motion-base)',
  '--motion-sheet-easing': 'var(--motion-ease-enter)',
  '--motion-press-duration': 'calc(100ms * var(--motion-scale))',
  '--motion-press-scale': '0.98',
  '--motion-toast-duration': 'calc(150ms * var(--motion-scale))',
  '--motion-spinner-duration': '800ms',
  '--motion-bar-fill-duration': 'calc(300ms * var(--motion-scale))',
  '--motion-bar-fill-easing': 'ease-out',
} as const

interface Situation {
  systemDark?: boolean
  reducedMotion?: boolean
  dataTheme?: 'light' | 'dark'
}

function mediaMatches(media: string, { systemDark, reducedMotion }: Situation): boolean {
  if (media === '(prefers-color-scheme: dark)') return systemDark ?? false
  if (media === '(prefers-reduced-motion: reduce)') return reducedMotion ?? false
  throw new Error(`테스트가 모르는 미디어 조건: ${media}`)
}

/**
 * 주어진 상황에서 문서 루트에 적용되는 토큰 값을 읽는다.
 * jsdom은 `prefers-*` 조건을 계산하지 않으므로 맞는 조건의 규칙만 같은 순서로 펼쳐 넣고,
 * 선택자와 우선순위 계산은 jsdom에 맡긴다.
 */
function tokensIn(situation: Situation = {}): (name: string) => string {
  const style = document.createElement('style')
  document.head.append(style)
  style.textContent = readWebFile('src/styles/tokens.css')
  style.textContent = [...style.sheet!.cssRules]
    .flatMap((rule) => {
      if (!(rule instanceof CSSMediaRule)) return [rule]
      return mediaMatches(rule.media.mediaText, situation) ? [...rule.cssRules] : []
    })
    .map((rule) => rule.cssText)
    .join('\n')

  if (situation.dataTheme) document.documentElement.dataset.theme = situation.dataTheme
  const computed = getComputedStyle(document.documentElement)
  return (name) => compact(computed.getPropertyValue(name))
}

/** jsdom은 쉼표 뒤와 음수 앞의 공백을 지워서 돌려준다. 뜻이 같은 값끼리 비교하려고 기대 값도 같은 모양으로 맞춘다. */
function compact(value: string): string {
  return value.trim().replace(/\s+(?=-)|(?<=,)\s+/g, '')
}

function declaredNames(prefix: string): string[] {
  const names = [...readWebFile('src/styles/tokens.css').matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1])
  return [...new Set(names)].filter((name) => name.startsWith(prefix)).sort()
}

function rem(px: number): string {
  return `${px / 16}rem`
}

afterEach(() => {
  document.head.replaceChildren()
  document.documentElement.removeAttribute('data-theme')
})

describe('색과 그림자', () => {
  const themed = Object.entries({ ...colors, ...categoryColors, ...shadows })

  it.each(themed)('%s의 밝은 화면 값과 어두운 화면 값', (name, [light, dark]) => {
    expect(tokensIn()(name)).toBe(compact(light))
    document.head.replaceChildren()
    expect(tokensIn({ systemDark: true })(name)).toBe(compact(dark))
  })

  it('문서에 없는 색과 그림자가 없다', () => {
    expect(declaredNames('--color-')).toEqual(Object.keys({ ...colors, ...categoryColors }).sort())
    expect(declaredNames('--shadow-')).toEqual(Object.keys(shadows).sort())
  })
})

describe('테마', () => {
  it.each([
    { systemDark: false, dataTheme: undefined, expected: 'light' },
    { systemDark: true, dataTheme: undefined, expected: 'dark' },
    { systemDark: false, dataTheme: 'light', expected: 'light' },
    { systemDark: true, dataTheme: 'light', expected: 'light' },
    { systemDark: false, dataTheme: 'dark', expected: 'dark' },
    { systemDark: true, dataTheme: 'dark', expected: 'dark' },
  ] as const)(
    '시스템이 어두움=$systemDark, data-theme=$dataTheme 이면 $expected 값이 모두 적용된다',
    ({ systemDark, dataTheme, expected }) => {
      const token = tokensIn({ systemDark, dataTheme })
      const column = expected === 'light' ? 0 : 1
      for (const [name, values] of Object.entries({ ...colors, ...categoryColors, ...shadows })) {
        expect(token(name), name).toBe(compact(values[column]))
      }
      // 스크롤바와 입력칸 같은 브라우저 기본 요소도 같은 테마로 그린다.
      expect(token('color-scheme')).toBe(expected)
    },
  )
})

describe('글자', () => {
  it.each(Object.entries(texts))('%s는 굵기, 크기, 줄 높이를 한 변수에 담고 rem을 쓴다', (name, [weight, size, line]) => {
    expect(tokensIn()(name)).toBe(`${weight} ${rem(size)}/${rem(line)} var(--font-family)`)
  })

  it('글자 단계는 9개뿐이다', () => {
    expect(declaredNames('--text-')).toEqual(Object.keys(texts).sort())
  })

  it('금액 뒤 "원"은 0.8em이고 큰 숫자의 글자 사이는 -0.03em이다(plan-b 2절)', () => {
    const token = tokensIn()
    expect(token('--font-size-unit')).toBe('0.8em')
    expect(token('--letter-spacing-amount')).toBe('-0.03em')
  })

  it('초대 코드의 글자 사이는 0.15em이다(guide.md 숫자 표, designer 결정 2026-12-02)', () => {
    expect(tokensIn()('--letter-spacing-code')).toBe('0.15em')
  })

  it('글꼴은 Pretendard Variable이고 대체 글꼴 순서는 설계서 2.3과 같다', () => {
    expect(tokensIn()('--font-family')).toBe(
      compact('"Pretendard Variable", -apple-system, "Apple SD Gothic Neo", system-ui, sans-serif'),
    )
  })
})

describe('간격, 모서리, 크기, 선', () => {
  it.each(Object.entries({ ...spaces, ...sizes, ...widths, ...heights }))('%s는 %dpx를 rem으로 쓴 값이다', (name, px) => {
    expect(tokensIn()(name)).toBe(rem(px))
  })

  it('높이 토큰은 펼친 판의 최대 높이 하나다', () => {
    expect(declaredNames('--height-')).toEqual(Object.keys(heights).sort())
  })

  it('간격은 척도의 여덟 값뿐이다', () => {
    expect(declaredNames('--space-')).toEqual(Object.keys(spaces).sort())
  })

  it('모서리는 6px(앱 표식 아이콘, 시안 E), 10px, 12px, 16px, 완전히 둥글게 다섯 값뿐이다', () => {
    const token = tokensIn()
    expect(token('--radius-6')).toBe(rem(6))
    expect(token('--radius-10')).toBe(rem(10))
    expect(token('--radius-12')).toBe(rem(12))
    expect(token('--radius-16')).toBe(rem(16))
    expect(token('--radius-full')).toBe('9999px')
    expect(declaredNames('--radius-')).toHaveLength(5)
  })

  it('초점 테두리와 강조 선의 2px는 변수로 있다 (T-1)', () => {
    const token = tokensIn()
    expect(token('--focus-ring-width')).toBe('2px')
    expect(token('--focus-ring-offset')).toBe('2px')
    expect(token('--border-width-strong')).toBe('2px')
  })

  it('누적 막대 조각 사이 틈 2px는 선처럼 글자 크기를 따르지 않는다(guide 4.1, 시안 C)', () => {
    expect(tokensIn()('--size-stacked-bar-gap')).toBe('2px')
  })
})

describe('움직임', () => {
  /** jsdom은 calc()와 cubic-bezier()의 공백을 지워서 돌려준다. 공백만 다른 값은 같은 값으로 본다. */
  const bare = (value: string) => value.replace(/\s+/g, '')

  /** var() 하나로 다른 토큰을 가리키면 가리키는 토큰의 선언까지 따라간다. */
  function declaration(token: (name: string) => string, name: string): string {
    const value = bare(token(name))
    const pointed = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
    return pointed ? declaration(token, pointed) : value
  }

  it.each(Object.entries(motions))('%s는 %s이다(guide 7.1)', (name, value) => {
    expect(bare(tokensIn()(name))).toBe(bare(value))
  })

  it('guide 7.1에 없는 움직임 토큰이 없다', () => {
    expect(declaredNames('--motion-')).toEqual(Object.keys(motions).sort())
  })

  it('처리 중 원 말고 모든 시간 토큰은 --motion-scale을 곱해 한 줄로 세기가 바뀐다', () => {
    const token = tokensIn()
    const times = declaredNames('--motion-').filter((name) => /\d+ms/.test(declaration(token, name)))
    expect(times).toEqual(expect.arrayContaining(['--motion-fast', '--motion-sheet-duration', '--motion-bar-fill-duration']))
    for (const name of times.filter((time) => time !== '--motion-spinner-duration')) {
      expect(declaration(token, name), name).toMatch(/^calc\(\d+ms\*var\(--motion-scale\)\)$/)
    }
    expect(declaration(token, '--motion-spinner-duration')).toBe('800ms')
  })

  it('움직임 줄이기를 켜면 배율이 0이 되어 시간이 모두 0이 되고, 눌러도 크기가 바뀌지 않는다(guide 7.6)', () => {
    const token = tokensIn({ reducedMotion: true })
    expect(token('--motion-scale')).toBe('0')
    expect(token('--motion-press-scale')).toBe('1')
    // 처리 중 원은 배율을 곱하지 않아 그대로 돈다
    expect(token('--motion-spinner-duration')).toBe('800ms')
  })

  it('움직임 줄이기가 바꾸는 토큰은 배율과 누름 크기 둘뿐이다(막대 채움 토큰은 그대로, guide 7.6)', () => {
    const names = declaredNames('--motion-')
    const normal = tokensIn()
    const before = names.map((name) => bare(normal(name)))
    document.head.replaceChildren()
    const reduced = tokensIn({ reducedMotion: true })
    expect(names.filter((name, index) => bare(reduced(name)) !== before[index])).toEqual([
      '--motion-press-scale',
      '--motion-scale',
    ])
  })

  // 시간은 stylelint(unit-disallowed-list)가 막는다. 처리 중 원의 등속 회전(linear)은 곡선이 아니라 둔다
  it('화면 CSS는 움직임 곡선을 직접 쓰지 않고 토큰으로 쓴다(guide 7.7)', () => {
    const curve = /^\s*(?:transition|animation)(?:-timing-function)?\s*:[^;]*?(?<![\w-])(ease(?:-in|-out|-in-out)?|cubic-bezier|steps)(?![\w-])/gm
    const found = globSync('src/**/*.module.css', { cwd: webPath('.') }).flatMap((file) =>
      [...readWebFile(file).matchAll(curve)].map((match) => `${file} ${match[1]}`),
    )
    expect(found).toEqual([])
  })
})
