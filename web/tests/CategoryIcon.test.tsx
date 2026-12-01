import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CategoryIcon, { type CategoryColor } from '../src/components/CategoryIcon'
import { ForkKnifeFill } from '../src/components/categoryIcons'
import { readWebFile } from './support/webFile'

// docs/design/plan-b.md 3절의 색 키
const colors: CategoryColor[] = [
  'food',
  'cafe',
  'transport',
  'housing',
  'household',
  'health',
  'culture',
  'shopping',
  'gift',
  'education',
  'salary',
  'side-income',
  'allowance',
  'neutral',
]

afterEach(cleanup)

function circle(): HTMLElement {
  return document.body.querySelector<HTMLElement>('[data-testid="root"] > span')!
}

function renderIcon(props: Partial<Parameters<typeof CategoryIcon>[0]> = {}) {
  render(
    <div data-testid="root">
      <CategoryIcon color="food" icon={ForkKnifeFill} size="large" {...props} />
    </div>,
  )
}

describe('카테고리 아이콘', () => {
  it('장식이라 화면 낭독기가 읽지 않는다', () => {
    renderIcon()
    expect(circle().getAttribute('aria-hidden')).toBe('true')
    expect(screen.queryByRole('img')).toBeNull()
    expect(circle().querySelectorAll('svg')).toHaveLength(1)
  })

  it('원 안에 레포에 둔 Phosphor Fill 모양을 그린다', () => {
    renderIcon()
    const file = new DOMParser().parseFromString(readWebFile('src/assets/icons/phosphor/fork-knife-fill.svg'), 'image/svg+xml')
    const paths = (root: Document | Element) => [...root.querySelectorAll('path')].map((path) => path.getAttribute('d'))
    expect(paths(circle())).toEqual(paths(file))
  })

  it.each([
    ['large', 'var(--size-category-icon)', 'var(--size-icon-24)'],
    // 28px 원 안은 16px(owner 결정 2026-12-01, B-2)
    ['small', 'var(--size-category-icon-small)', 'var(--size-icon-16)'],
  ] as const)('%s는 원이 %s이고 안의 아이콘이 %s다', (size, circleSize, iconSize) => {
    renderIcon({ size })
    const style = getComputedStyle(circle())
    expect(style.width).toBe(circleSize)
    expect(style.height).toBe(circleSize)
    const icon = getComputedStyle(circle().querySelector('svg')!)
    expect(icon.width).toBe(iconSize)
    expect(icon.height).toBe(iconSize)
  })

  it('원은 완전히 둥글고 줄어들지 않는다', () => {
    renderIcon()
    const style = getComputedStyle(circle())
    expect(style.borderRadius).toBe('var(--radius-full)')
    expect(style.flexShrink).toBe('0')
  })

  it('원 배경과 아이콘 색은 색 키가 준 변수를 쓴다', () => {
    renderIcon()
    const style = getComputedStyle(circle())
    expect(style.backgroundColor).toBe('var(--category-bg)')
    expect(style.color).toBe('var(--category-fg)')
    expect(circle().querySelector('svg')!.getAttribute('fill')).toBe('currentColor')
  })

  it.each(colors)('%s는 원 배경이 -weak 토큰이고 아이콘 색이 바탕 토큰이다', (color) => {
    renderIcon({ color })
    const style = getComputedStyle(circle())
    expect(style.getPropertyValue('--category-bg')).toBe(`var(--color-category-${color}-weak)`)
    expect(style.getPropertyValue('--category-fg')).toBe(`var(--color-category-${color})`)
  })
})
