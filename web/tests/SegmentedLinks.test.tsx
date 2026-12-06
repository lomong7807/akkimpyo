import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it } from 'vitest'
import SegmentedLinks from '../src/components/SegmentedLinks'
import { readCssRule } from './support/cssRule'
import { readWebFile } from './support/webFile'

/* 화면을 바꾸는 유형 고르기 모양의 전환(내역의 목록 | 달력, plan-b 6.2·B-6) */

const CSS = 'src/components/SegmentedLinks.module.css'

function Here() {
  const location = useLocation()
  return <output aria-label="지금 주소">{`${location.pathname} ${JSON.stringify(location.state)}`}</output>
}

const listFirst = [{ label: '목록' }, { label: '달력', to: '/calendar', state: { from: 'list' } }]

function open(items: readonly { label: string; to?: string; state?: unknown }[] = listFirst) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            <Here />
            <SegmentedLinks items={items} />
          </>
        ),
      },
    ],
    { initialEntries: ['/list'] },
  )
  render(<RouterProvider router={router} />)
  return userEvent.setup()
}

const styleOf = (element: Element) => getComputedStyle(element)

afterEach(cleanup)

describe('목록 | 달력 전환', () => {
  it('지금 화면의 칸은 aria-current="page"인 글이고 다른 칸은 그 화면으로 가는 링크다', async () => {
    const user = open()
    expect(screen.queryByRole('link', { name: '목록' })).toBeNull()
    expect(screen.getByText('목록').getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: '달력' }).getAttribute('aria-current')).toBeNull()
    await user.click(screen.getByRole('link', { name: '달력' }))
    expect(screen.getByLabelText('지금 주소').textContent).toBe('/calendar {"from":"list"}')
  })

  it('유형 고르기와 같은 상자와 칸이다. 지금 칸은 고른 칸의 모양이고 다른 칸은 보조 글자색, 본문이다', () => {
    open()
    const current = screen.getByText('목록')
    const other = screen.getByRole('link', { name: '달력' })
    expect(current.parentElement).toBe(other.parentElement)
    expect(current.parentElement!.className).toMatch(/_box_/)
    expect(styleOf(current.parentElement!).minHeight).toBe('var(--size-field)')
    // 옅은 강조 바탕은 칸이 아니라 상자의 고른 표시(SegmentedChoice.module.css의 .box::before)가 칠한다
    expect(styleOf(current).backgroundColor.replace('rgba(0, 0, 0, 0)', 'transparent')).toBe('transparent')
    expect(styleOf(current).color).toBe('var(--color-accent)')
    expect(styleOf(current).font).toBe('var(--text-body-strong)')
    expect(styleOf(other).color).toBe('var(--color-text-secondary)')
    expect(styleOf(other).font).toBe('var(--text-body)')
    expect(styleOf(other).textDecoration).toMatch(/^none/)
    expect(readCssRule(CSS, '.item')).toContain('padding-inline: var(--space-16)')
  })

  it('링크 칸은 누르는 동안과 마우스를 올린 동안 color-press 바탕이다. 지금 칸은 그대로다', () => {
    expect(readCssRule(CSS, '.link:active')).toContain('background-color: var(--color-press)')
    expect(readWebFile(CSS)).toMatch(/@media \(hover: hover\) \{\s*\.link:hover \{\s*background-color: var\(--color-press\);\s*\}\s*\}/)
    expect(readWebFile(CSS)).not.toMatch(/transform|transition/)
  })
})

describe('목록 | 달력 전환의 고른 표시(guide 7.3 고르는 칸)', () => {
  const place = () =>
    ['--segment-index', '--segment-count'].map((name) => (screen.getByText('목록').parentElement as HTMLElement).style.getPropertyValue(name))

  it('유형 고르기와 같은 표시를 쓴다. 상자는 지금 화면 칸의 번호(0부터)와 칸 수를 CSS 변수로 준다', () => {
    open()
    expect(place()).toEqual(['0', '2'])
    cleanup()
    open([{ label: '목록', to: '/list' }, { label: '달력' }])
    expect(place()).toEqual(['1', '2'])
  })
})
