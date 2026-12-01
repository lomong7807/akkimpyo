import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import StackedBar from '../src/components/StackedBar'
import { readCssRule } from './support/cssRule'
import { readWebFile } from './support/webFile'

const CSS = 'src/components/StackedBar.module.css'
const styleOf = (element: Element) => getComputedStyle(element)

afterEach(cleanup)

// 시안 C의 통계 맨 위 카드와 같은 값. 합계 269,000원
const top5 = [
  { name: '식비', color: 'food', amount: 66_500 },
  { name: '주거·통신', color: 'housing', amount: 55_000 },
  { name: '경조사·선물', color: 'gift', amount: 50_000 },
  { name: '쇼핑', color: 'shopping', amount: 39_000 },
  { name: '문화·여가', color: 'culture', amount: 24_000 },
] as const

function renderBar(props: Parameters<typeof StackedBar>[0]) {
  const { container } = render(<StackedBar {...props} />)
  const bar = container.querySelector('[aria-hidden="true"]')!
  return { bar, segments: [...bar.children] }
}

describe('누적 막대(guide 8.1, #464)', () => {
  it('범례는 이름과 지출 합계에 대한 몫을 소수 한 자리로 읽고, "그 밖"이 마지막이다', () => {
    renderBar({ segments: top5, rest: 34_500 })
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '식비 24.7%',
      '주거·통신 20.4%',
      '경조사·선물 18.6%',
      '쇼핑 14.5%',
      '문화·여가 8.9%',
      '그 밖 12.8%',
    ])
  })

  it('막대는 화면 낭독기가 읽지 않고, 조각마다 금액을 폭의 비율로 넘긴다', () => {
    const { bar, segments } = renderBar({ segments: top5, rest: 34_500 })
    expect(bar.getAttribute('aria-hidden')).toBe('true')
    expect(segments.map((segment) => (segment as HTMLElement).style.getPropertyValue('--grow'))).toEqual([
      '66500',
      '55000',
      '50000',
      '39000',
      '24000',
      '34500',
    ])
    expect(readCssRule(CSS, '.segment')).toContain('flex: var(--grow) 1 0')
  })

  it('조각은 카테고리 색이고 "그 밖"은 보조 글자색이다. 범례 점도 같은 색이다', () => {
    const { segments } = renderBar({ segments: top5, rest: 34_500 })
    const fills = segments.map((segment) => styleOf(segment).getPropertyValue('--category-fg'))
    expect(fills).toEqual([
      'var(--color-category-food)',
      'var(--color-category-housing)',
      'var(--color-category-gift)',
      'var(--color-category-shopping)',
      'var(--color-category-culture)',
      'var(--color-text-secondary)',
    ])
    expect(styleOf(segments[0]).backgroundColor).toBe('var(--category-fg)')
    const dots = screen.getAllByRole('listitem').map((item) => item.firstElementChild!)
    expect(dots.map((dot) => styleOf(dot).getPropertyValue('--category-fg'))).toEqual(fills)
    expect(styleOf(dots[0]).backgroundColor).toBe('var(--category-fg)')
  })

  it('높이 12px, 양 끝 둥글게, 조각 사이 2px 틈이다', () => {
    const { bar } = renderBar({ segments: top5, rest: 34_500 })
    expect(styleOf(bar).display).toBe('flex')
    expect(styleOf(bar).height).toBe('var(--size-stacked-bar)')
    expect(styleOf(bar).borderRadius).toBe('var(--radius-full)')
    expect(styleOf(bar).overflow).toBe('hidden')
    expect(readCssRule(CSS, '.bar')).toContain('gap: var(--size-stacked-bar-gap)')
  })

  it('범례 점은 8px 원이고 몫은 보조 글자색 tabular-nums다', () => {
    renderBar({ segments: top5, rest: 34_500 })
    const [dot, , share] = [...screen.getAllByRole('listitem')[0].children]
    expect(styleOf(dot).width).toBe('var(--size-legend-dot)')
    expect(styleOf(dot).height).toBe('var(--size-legend-dot)')
    expect(styleOf(dot).borderRadius).toBe('var(--radius-full)')
    expect(dot.getAttribute('aria-hidden')).toBe('true')
    expect(share.className).toContain('tabular-nums')
    expect(styleOf(share).color).toBe('var(--color-text-secondary)')
    expect(styleOf(screen.getByRole('list')).font).toBe('var(--text-caption)')
  })

  it('범례는 768px 미만에서 두 칸 격자, 768px 이상에서 한 줄로 이어 흐른다', () => {
    renderBar({ segments: top5, rest: 34_500 })
    expect(styleOf(screen.getByRole('list')).display).toBe('grid')
    expect(readCssRule(CSS, '.legend')).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
    expect(readWebFile(CSS)).toMatch(/@media \(width >= 768px\) \{\s*\.legend \{\s*display: flex;\s*flex-wrap: wrap;/)
  })

  it('막대 폭이 글자 18자보다 좁으면(글자 125% 이상) 범례를 한 칸으로 내린다(designer 2026-12-01, #465)', () => {
    const { bar } = renderBar({ segments: top5, rest: 34_500 })
    expect(bar.parentElement!.className).toMatch(/root/)
    expect(readCssRule(CSS, '.root')).toContain('container-type: inline-size')
    expect(readWebFile(CSS)).toMatch(/@container \(width < 18em\) \{\s*\.legend \{\s*grid-template-columns: minmax\(0, 1fr\);\s*\}\s*\}/)
  })

  it('"그 밖"이 0원이면 그 조각과 범례 줄을 두지 않는다', () => {
    const { segments } = renderBar({ segments: top5.slice(0, 1) })
    expect(segments).toHaveLength(1)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['식비 100.0%'])
  })

  it('지출이 0원이면 press 색 트랙만 두고 범례가 없다(designer 2026-12-01)', () => {
    const { bar, segments } = renderBar({ segments: [] })
    expect(segments).toHaveLength(0)
    expect(screen.queryByRole('list')).toBeNull()
    expect(styleOf(bar).backgroundColor).toBe('var(--color-press)')
    expect(styleOf(bar).borderRadius).toBe('var(--radius-full)')
  })

  it('처음 한 번 왼쪽에서 차오르고, 움직임 줄이기면 처음부터 다 찬 상태다(guide 7.1)', () => {
    const { bar } = renderBar({ segments: top5, rest: 34_500 })
    expect(bar.className).toMatch(/barFill/)
    const fill = readCssRule('src/components/barFill.module.css', '.barFill')
    expect(fill).toContain('transform-origin: left center')
    expect(fill).toContain('animation: barFill var(--motion-bar-fill-duration) var(--motion-bar-fill-easing) both')
    expect(readWebFile('src/components/barFill.module.css')).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.barFill \{\s*animation: none;\s*\}\s*\}/,
    )
  })
})
