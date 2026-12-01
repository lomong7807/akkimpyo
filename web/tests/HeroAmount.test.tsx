import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import HeroAmount from '../src/components/HeroAmount'
import { readCssRule } from './support/cssRule'
import { readWebFile } from './support/webFile'

const CSS = 'src/components/HeroAmount.module.css'
const styleOf = (element: Element) => getComputedStyle(element)

afterEach(cleanup)

function renderHero(props: Parameters<typeof HeroAmount>[0]) {
  const { container } = render(<HeroAmount {...props} />)
  const hero = container.firstElementChild!
  const [fallback, big] = [...hero.querySelectorAll('.tabular-nums')].map((copy) => copy.parentElement!)
  return { hero, fallback, big }
}

describe('큰 금액 (L-12, 통계 #465)', () => {
  it('금액 한 줄(p)이고 text-hero다. 칸을 넘을 때 쓰는 text-title 짝은 화면 읽기에 숨긴다', () => {
    const { hero, fallback } = renderHero({ kind: 'expense', value: 1245300 })
    expect(hero.tagName).toBe('P')
    expect(styleOf(hero).font).toBe('var(--text-hero)')
    const copies = hero.querySelectorAll('.tabular-nums')
    expect([...copies].map((copy) => copy.textContent)).toEqual(['1,245,300원', '1,245,300원'])
    expect(fallback.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(styleOf(fallback).font).toBe('var(--text-title)')
  })

  it('as="dd"이면 정의 목록의 값 칸(dd) 자체가 되고 문단(p)이 끼지 않는다. 모양은 p일 때와 같다(홈 이번 달 합계, #466)', () => {
    const { container } = render(
      <dl>
        <dt>지출</dt>
        <HeroAmount as="dd" kind="expense" value={1245300} />
      </dl>,
    )
    const hero = container.querySelector('dt')!.nextElementSibling!
    expect(hero.tagName).toBe('DD')
    expect(hero.querySelector('p')).toBeNull()
    expect(styleOf(hero).font).toBe('var(--text-hero)')
    expect([...hero.querySelectorAll('.tabular-nums')].map((copy) => copy.textContent)).toEqual([
      '1,245,300원',
      '1,245,300원',
    ])
  })

  it('금액의 모양은 Amount의 종류를 따른다(음수 잔액은 "-"와 본문 글자색)', () => {
    const { big } = renderHero({ kind: 'balance', value: -3000 })
    expect(big.textContent).toBe('-3,000원')
    expect(styleOf(big.querySelector('.tabular-nums')!.parentElement!).color).not.toBe('var(--color-expense)')
  })

  it('글자 사이는 큰 숫자에만 --letter-spacing-amount이고, 넘칠 때의 text-title 짝은 아니다(guide 3.2)', () => {
    const { fallback, big } = renderHero({ kind: 'expense', value: 1245300 })
    expect(styleOf(big).letterSpacing).toBe('var(--letter-spacing-amount)')
    expect(styleOf(fallback).letterSpacing).not.toBe('var(--letter-spacing-amount)')
  })

  it('큰 숫자를 재지 않고 CSS로 내린다: 한 줄에 들어가면 큰 숫자, 넘치면 작은 짝이 첫 줄을 차지한다', () => {
    const box = readCssRule(CSS, '.hero')
    expect(box).toContain('display: flex;')
    expect(box).toContain('flex-wrap: wrap;')
    expect(box).toContain('overflow: hidden;')
    expect(readCssRule(CSS, '.heroAmount')).toContain('height: 0;')
    expect(readCssRule(CSS, '.heroAmount')).toContain('white-space: nowrap;')
    expect(readCssRule(CSS, '.heroFallback')).toContain('flex: 1 0 0;')
    expect(readCssRule(CSS, '.heroFallback')).toContain('container-type: inline-size;')
    expect(readCssRule(CSS, '.heroFallbackAmount')).toContain('display: none;')
    expect(readCssRule(CSS, '.heroStrut')).toContain('height: 1lh;')
    expect(readWebFile(CSS)).toMatch(
      /@container \(width >= 1em\) \{\s*\.heroStrut \{\s*display: none;\s*\}\s*\.heroFallbackAmount \{\s*display: block;/,
    )
  })
})
