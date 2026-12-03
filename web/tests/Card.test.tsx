import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import Card from '../src/components/Card'
import { SkeletonBar, SkeletonShape } from '../src/components/Skeleton'
import { readCssRule } from './support/cssRule'
import { readWebFile } from './support/webFile'

const CSS = 'src/components/Card.module.css'
const styleOf = (element: Element) => getComputedStyle(element)

afterEach(cleanup)

describe('카드 (plan-b 4절)', () => {
  it('머리를 이름으로 가진 구역이고 머리 오른쪽에 덧붙일 것을 둘 수 있다', () => {
    render(
      <Card title="최근 거래" action={<button type="button">모두 보기</button>}>
        <p>내용</p>
      </Card>,
    )
    const card = screen.getByRole('region', { name: '최근 거래' })
    expect(screen.getByRole('heading', { level: 2, name: '최근 거래' })).toBeTruthy()
    expect(card.contains(screen.getByRole('button', { name: '모두 보기' }))).toBe(true)
    expect(card.textContent).toContain('내용')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('카드 바탕, 모서리 16px, 안쪽 여백 20px, 카드 그림자이고 테두리가 없다(시안 C)', () => {
    render(<Card title="11월 합계">내용</Card>)
    const card = screen.getByRole('region', { name: '11월 합계' })
    expect(styleOf(card).backgroundColor).toBe('var(--color-surface)')
    expect(styleOf(card).borderRadius).toBe('var(--radius-16)')
    expect(styleOf(card).boxShadow).toBe('var(--shadow-card)')
    // jsdom은 한 줄로 쓴 padding의 var()를 계산하지 못해 규칙을 글자로 읽는다
    expect(readCssRule(CSS, '.card')).toContain('padding: var(--space-20)')
    expect(readWebFile(CSS).match(/box-shadow/g)).toHaveLength(1)
    expect(readWebFile(CSS)).not.toMatch(/border:|border-(top|right|bottom|left|width|style|color)/)
  })

  it('머리는 카드 머리 글자다', () => {
    render(<Card title="11월 합계">내용</Card>)
    expect(styleOf(screen.getByRole('heading', { name: '11월 합계' })).font).toBe('var(--text-card-title)')
  })

  it('quietTitle이면 머리는 작은 보조 글자(text-label, 보조색)다. 안의 큰 숫자가 제목 노릇을 하는 카드에 쓴다(홈 이번 달 합계, guide 10.2)', () => {
    render(
      <Card title="11월에 쓴 돈" quietTitle tone="accent">
        내용
      </Card>,
    )
    const head = screen.getByRole('heading', { level: 2, name: '11월에 쓴 돈' })
    expect(styleOf(head).font).toBe('var(--text-label)')
    expect(styleOf(head).color).toBe('var(--color-text-secondary)')
    expect(screen.getByRole('region', { name: '11월에 쓴 돈' })).toBeTruthy()
  })

  it('카드 사이는 12px이다', () => {
    expect(readCssRule(CSS, '.card + .card')).toContain('margin-top: var(--space-12)')
  })

  it('머리를 주지 않으면 머리와 구역 이름 없이 같은 카드 면에 내용만 둔다(내역의 합계·날짜 카드, plan-b 6.2)', () => {
    const { container } = render(
      <>
        <Card>
          <p>수입</p>
        </Card>
        <Card>
          <p>11월 27일</p>
        </Card>
      </>,
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('region')).toBeNull()
    const [first, second] = container.children
    expect(first.textContent).toBe('수입')
    expect(styleOf(first).backgroundColor).toBe('var(--color-surface)')
    expect(styleOf(first).borderRadius).toBe('var(--radius-16)')
    expect(styleOf(second).marginTop).toBe('var(--space-12)')
  })

  it('머리와 오른쪽 것이 한 줄에 안 들어가면(글자 200% 등) 오른쪽 것이 다음 줄로 간다', () => {
    const head = readCssRule(CSS, '.head')
    expect(head).toContain('flex-wrap: wrap')
    expect(head).toContain('gap: var(--space-8)')
  })
})

describe('링크 카드', () => {
  function renderLinkCard() {
    render(
      <MemoryRouter>
        <Card title="계좌 잔액" to="/accounts" label="계좌 잔액, 계좌 화면으로">
          은행 1,202,900원
        </Card>
      </MemoryRouter>,
    )
    return { card: screen.getByRole('region', { name: '계좌 잔액' }), link: screen.getByRole('link') }
  }

  it('카드 전체가 다른 화면으로 가는 링크다', () => {
    const { card, link } = renderLinkCard()
    expect(link.getAttribute('href')).toBe('/accounts')
    expect(link.getAttribute('aria-label')).toBe('계좌 잔액, 계좌 화면으로')
    expect(card.firstElementChild).toBe(link)
    expect(link.contains(screen.getByRole('heading', { name: '계좌 잔액' }))).toBe(true)
    expect(link.textContent).toContain('은행 1,202,900원')
  })

  it('평소 바탕은 카드와 같고, 여백과 모서리는 링크가 가져 눌림 바탕이 카드 모서리 밖으로 나오지 않는다', () => {
    const { card, link } = renderLinkCard()
    expect(styleOf(card).backgroundColor).toBe('var(--color-surface)')
    expect(card.className).toContain('linkCard')
    expect(readCssRule(CSS, '.linkCard')).toContain('padding: 0')
    expect(styleOf(link).backgroundColor).not.toBe('var(--color-press)')
    expect(readCssRule(CSS, '.link')).toContain('padding: var(--space-20)')
    expect(styleOf(link).borderRadius).toBe('var(--radius-16)')
    expect(styleOf(link).color).toBe('var(--color-text)')
    expect(styleOf(link).textDecoration).toBe('none')
  })

  it('누르는 동안과 마우스를 올린 동안만 color-press 바탕이다. 손가락으로 누른 뒤에는 남지 않는다', () => {
    expect(readCssRule(CSS, '.link:active')).toContain('background-color: var(--color-press)')
    expect(readWebFile(CSS)).toMatch(
      /@media \(hover: hover\) \{\s*\.link:hover \{\s*background-color: var\(--color-press\);\s*\}\s*\}/,
    )
  })

  it('초점 테두리는 링크 안쪽(-2px)에 그린다', () => {
    expect(readCssRule(CSS, '.link:focus-visible')).toContain('outline-offset: calc(-1 * var(--focus-ring-width))')
  })
})

describe('강조 바탕 카드 (tone="accent", guide 2.2)', () => {
  it('바탕이 accent-weak이고 모서리·그림자·글자색은 기본 카드와 같다', () => {
    render(
      <Card title="11월 합계" tone="accent">
        내용
      </Card>,
    )
    const card = screen.getByRole('region', { name: '11월 합계' })
    expect(styleOf(card).backgroundColor).toBe('var(--color-accent-weak)')
    expect(styleOf(card).borderRadius).toBe('var(--radius-16)')
    expect(styleOf(card).boxShadow).toBe('var(--shadow-card)')
    expect(styleOf(card).color).toBe('var(--color-text)')
  })

  it('머리가 없는 카드에도 줄 수 있다', () => {
    const { container } = render(<Card tone="accent">내용</Card>)
    expect(styleOf(container.firstElementChild as Element).backgroundColor).toBe('var(--color-accent-weak)')
  })

  it('링크 카드도 평소 바탕은 accent-weak이고, 누르는 동안과 마우스를 올린 동안은 링크가 덮는 color-press다', () => {
    render(
      <MemoryRouter>
        <Card title="11월 합계" to="/stats" label="11월 합계, 월별 통계로" tone="accent">
          지출 482,000원
        </Card>
      </MemoryRouter>,
    )
    const card = screen.getByRole('region', { name: '11월 합계' })
    const link = screen.getByRole('link')
    expect(styleOf(card).backgroundColor).toBe('var(--color-accent-weak)')
    expect(card.className).toContain('linkCard')
    expect(styleOf(link).backgroundColor).not.toBe('var(--color-press)')
    expect(readCssRule(CSS, '.link:active')).toContain('background-color: var(--color-press)')
  })

  it('tone을 주지 않으면 지금처럼 surface 바탕이다', () => {
    render(<Card title="계좌 잔액">내용</Card>)
    expect(styleOf(screen.getByRole('region', { name: '계좌 잔액' })).backgroundColor).toBe('var(--color-surface)')
  })

  // accent-weak 위 color-border 막대는 대비가 1.09 / 1.03이라 거의 보이지 않는다. surface는 1.14 / 1.24로 흰 카드 위 뼈대에 가깝다(designer #486)
  it('안의 뼈대 막대는 surface 색이다. 흰 카드 안은 그대로 border 색이다', () => {
    render(
      <>
        <Card title="11월 합계" tone="accent">
          <SkeletonBar kind="name" text="hero" />
          <SkeletonShape shape="stacked-bar" />
        </Card>
        <Card title="계좌 잔액">
          <SkeletonBar kind="name" text="body" />
        </Card>
      </>,
    )
    const accent = screen.getByRole('region', { name: '11월 합계' })
    const plain = screen.getByRole('region', { name: '계좌 잔액' })
    expect(styleOf(accent).getPropertyValue('--skeleton-color')).toBe('var(--color-surface)')
    expect(styleOf(plain).getPropertyValue('--skeleton-color')).toBe('')
    // 뼈대는 이 값을 읽고, 없으면 border 색이다. 화면 CSS가 뼈대 색을 덮지 않는다
    const bars = [...accent.querySelectorAll('[class*="bar"]'), accent.querySelector('[class*="stackedBar"]')!]
    for (const bar of bars) expect(styleOf(bar).backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
  })
})
