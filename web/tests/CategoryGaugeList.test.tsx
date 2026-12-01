import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CategoryGaugeList from '../src/components/CategoryGaugeList'
import { categoryLookOf } from '../src/features/categories/categoryLook'
import { readCssRule } from './support/cssRule'
import { resetViewport, setViewportWidth } from './support/viewport'
import { readWebFile } from './support/webFile'

const CSS = 'src/components/CategoryGaugeList.module.css'
const styleOf = (element: Element) => getComputedStyle(element)

afterEach(() => {
  resetViewport()
  cleanup()
})

const item = (name: string, amount: number) => ({ name, amount, ...categoryLookOf('EXPENSE', name) })
// 시안 C의 "지출이 큰 카테고리". 지출 합계 269,000원
const top5 = [
  item('식비', 66_500),
  item('주거·통신', 55_000),
  item('경조사·선물', 50_000),
  item('쇼핑', 39_000),
  item('문화·여가', 24_000),
]

const rows = () => screen.getAllByRole('listitem')
const gaugeOf = (row: Element) => row.querySelector(':scope > [aria-hidden="true"]:last-child')!

describe('카테고리 게이지 줄(guide 8.1, #464)', () => {
  it('줄마다 이름, 지출 합계에 대한 몫(소수 한 자리), 금액을 읽는다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    expect(screen.getByRole('list')).toBeTruthy()
    expect(rows().map((row) => row.textContent)).toEqual([
      '식비 24.7% 66,500원',
      '주거·통신 20.4% 55,000원',
      '경조사·선물 18.6% 50,000원',
      '쇼핑 14.5% 39,000원',
      '문화·여가 8.9% 24,000원',
    ])
  })

  it('맨 앞은 28px 원 안 16px 카테고리 아이콘이다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    const circle = rows()[0].querySelector('[aria-hidden="true"]')!
    expect(styleOf(circle).width).toBe('var(--size-category-icon-small)')
    expect(styleOf(circle).getPropertyValue('--category-fg')).toBe('var(--color-category-food)')
    expect(styleOf(circle.querySelector('svg')!).width).toBe('var(--size-icon-16)')
  })

  it('게이지는 화면 낭독기가 읽지 않고, 폭은 가장 큰 금액에 대한 비율을 --share로 넘긴다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    const fills = rows().map((row) => gaugeOf(row).firstElementChild as HTMLElement)
    expect(fills.map((fill) => fill.style.getPropertyValue('--share'))).toEqual(['100%', '82.71%', '75.19%', '58.65%', '36.09%'])
    expect(styleOf(fills[0]).width).toBe('var(--share)')
  })

  it('게이지는 높이 8px, 양 끝 둥글게, 트랙은 press 색, 채움은 카테고리 색이다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    const gauge = gaugeOf(rows()[1])
    const fill = gauge.firstElementChild!
    expect(styleOf(gauge).height).toBe('var(--size-gauge)')
    expect(styleOf(gauge).borderRadius).toBe('var(--radius-full)')
    expect(styleOf(gauge).backgroundColor).toBe('var(--color-press)')
    expect(styleOf(fill).borderRadius).toBe('var(--radius-full)')
    expect(styleOf(fill).getPropertyValue('--category-fg')).toBe('var(--color-category-housing)')
    expect(styleOf(fill).backgroundColor).toBe('var(--category-fg)')
  })

  it('몫은 보조 글자색 캡션, 금액은 굵은 본문이고 둘 다 tabular-nums로 오른쪽에 맞춘다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    const share = screen.getByText('24.7%')
    expect(share.className).toContain('tabular-nums')
    expect(styleOf(share).color).toBe('var(--color-text-secondary)')
    expect(styleOf(share).font).toBe('var(--text-caption)')
    expect(styleOf(share).textAlign).toBe('end')
    // Amount의 숫자 글자를 감싼 칸
    const amount = screen.getByText('66,500').parentElement!
    expect(styleOf(amount).font).toBe('var(--text-body-strong)')
    expect(styleOf(amount).textAlign).toBe('end')
  })

  it('휴대폰은 [아이콘 | 이름 | % | 금액] 아래 이름 줄부터 게이지, 1024px 이상은 한 줄이다(designer 2026-12-01)', () => {
    const css = readWebFile(CSS)
    expect(readCssRule(CSS, '.row')).toContain(`grid-template-areas: "icon name share amount" ". gauge gauge gauge"`)
    expect(css).toMatch(/@media \(width >= 1024px\) \{[^@]*\.row \{\s*grid-template-areas: "icon name gauge share amount";/)
  })

  it('휴대폰 배치에서 목록 폭이 글자 18자보다 좁으면(글자 125% 이상) [아이콘 | 이름] 아래 [% … 금액], 그 아래 게이지로 내린다(designer 2026-12-01, #465)', () => {
    expect(readCssRule(CSS, '.list')).toContain('container-type: inline-size')
    const narrow = readWebFile(CSS).match(/@media \(width < 1024px\) \{\s*@container \(width < 18em\) \{([\s\S]*?)\n {2}\}\n\}/)
    expect(narrow).not.toBeNull()
    const rules = narrow![1].replace(/\s+/g, ' ')
    expect(rules).toContain('.row { display: flex; flex-wrap: wrap;')
    // 이름과 게이지는 아이콘 옆 나머지 폭을 다 써서 줄을 나누고, %·게이지는 이름 시작선에, 금액은 오른쪽 끝에 둔다
    const besideIcon = 'calc(100% - var(--size-category-icon-small) - var(--space-12))'
    const nameStart = 'margin-inline-start: calc(var(--size-category-icon-small) + var(--space-12))'
    expect(rules).toContain(`.name { flex: 1 0 ${besideIcon}; }`)
    expect(rules).toContain(`.share { ${nameStart}; }`)
    expect(rules).toContain('.amount { margin-inline-start: auto; }')
    expect(rules).toContain(`.gauge { flex: 1 0 ${besideIcon}; ${nameStart}; }`)
  })

  it('화면 폭을 흉내 낸 테스트에서도 좁은 배치 규칙은 1024px 미만에만 남는다(통계·홈 화면 테스트가 쓴다, #465)', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    const narrowLayout = () =>
      [...document.querySelectorAll('style')].some((style) => /@container \(width < 18em\) \{[^}]*_row_/.test(style.textContent))
    setViewportWidth(390)
    expect(narrowLayout()).toBe(true)
    setViewportWidth(1280)
    expect(narrowLayout()).toBe(false)
  })

  it('하나뿐이면 게이지가 다 차고 몫은 합계에 대한 것이다', () => {
    render(<CategoryGaugeList items={top5.slice(0, 1)} total={66_500} />)
    expect(rows().map((row) => row.textContent)).toEqual(['식비 100.0% 66,500원'])
    expect((gaugeOf(rows()[0]).firstElementChild as HTMLElement).style.getPropertyValue('--share')).toBe('100%')
  })

  it('채움은 누적 막대와 같이 처음 한 번 차오르고 움직임 줄이기면 다 찬 상태다', () => {
    render(<CategoryGaugeList items={top5} total={269_000} />)
    expect(gaugeOf(rows()[0]).firstElementChild!.className).toMatch(/barFill/)
  })
})
