import { globSync } from 'node:fs'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { ListGroup, ListLink } from '../src/components/ListRow'
import { Info } from '../src/components/icons'
import { readCssRule } from './support/cssRule'
import { readWebFile, webPath } from './support/webFile'

/*
 * 누를 수 있는 줄의 바탕 면(guide 7.4, #779). 올림·누름·고른 상태의 바탕과 초점 테두리는 공통 규칙 한 곳의 면에 그리고,
 * 면은 줄 내용보다 양옆으로 --space-12 넓고 모서리는 --radius-12다. 줄의 크기와 내용 자리는 그대로다.
 */
const COMMON = 'src/components/PressableRow.module.css'
const rule = (selector: string) => readCssRule(COMMON, selector)

afterEach(cleanup)

describe('공통 규칙', () => {
  it('면은 내용의 좌우 여백에서 넓힘 값(기본 --space-12)을 뺀 자리부터 그리고 모서리는 --radius-12다. 위아래는 줄 높이 그대로다', () => {
    const surface = rule('.row::before')
    expect(surface).toContain('inset-inline: calc(var(--pressable-inset, 0px) - var(--pressable-outset, var(--space-12)))')
    expect(surface).toContain('inset-block: 0')
    expect(surface).toContain('border-radius: var(--radius-12)')
    expect(surface).toContain('z-index: -1')
    expect(surface).toContain('pointer-events: none')
    expect(rule('.row')).toContain('position: relative')
    expect(rule('.row')).toContain('isolation: isolate')
  })

  it('누름과 마우스 올림 바탕은 면에 깔고, 올림은 마우스가 있을 때만이다', () => {
    expect(rule('.row:active::before')).toContain('background-color: var(--color-press)')
    expect(readWebFile(COMMON)).toMatch(/@media \(hover: hover\) \{\s*\.row:hover::before \{\s*background-color: var\(--color-press\);\s*\}\s*\}/)
  })

  it('키보드 초점 테두리는 줄 대신 면의 가장자리에 그려 바탕과 같은 모양이다', () => {
    expect(rule('.row:focus-visible')).toContain('outline: none')
    const ring = rule('.row:focus-visible::before')
    expect(ring).toContain('outline: var(--focus-ring-width) solid var(--color-accent)')
    expect(ring).toContain('outline-offset: calc(-1 * var(--focus-ring-width))')
  })

  it('화면에 놓인 줄에 실제로 걸린다', () => {
    render(
      <MemoryRouter>
        <ListGroup>
          <ListLink icon={Info} to="/accounts">
            계좌
          </ListLink>
        </ListGroup>
      </MemoryRouter>,
    )
    const row = getComputedStyle(screen.getByRole('link', { name: '계좌' }))
    expect(row.position).toBe('relative')
    expect(row.isolation).toBe('isolate')
  })
})

/** [CSS 파일, 줄 클래스, 내용의 좌우 여백, 넓힘 값을 낮추면 그 값] */
const rows: [string, string, string, string?][] = [
  ['src/components/ListRow.module.css', '.row', 'var(--space-16)'],
  ['src/components/OptionList.module.css', '.option', 'var(--space-16)'],
  ['src/features/transactions/TransactionList.module.css', '.row', 'var(--row-inset, var(--space-16))'],
  ['src/features/events/Events.module.css', '.row', 'var(--bleed)'],
  ['src/features/accounts/Accounts.module.css', '.link', 'var(--bleed)'],
  ['src/features/ledgers/LedgersPage.module.css', '.row', 'var(--bleed)'],
  ['src/features/ledgers/LedgerPanel.module.css', '.row', 'var(--space-16)'],
  ['src/features/pending/Pending.module.css', '.pressable', 'var(--space-16)'],
  // 면이 이미 글자에서 떨어진 사이드바 줄은 모서리만 준다(넓힘이 안쪽 여백과 같아 면이 줄과 같다)
  ['src/app/Sidebar.module.css', '.row', 'var(--space-8)', 'var(--pressable-inset)'],
  ['src/features/sync/SidebarSync.module.css', '.counts', 'var(--space-8)', 'var(--pressable-inset)'],
]

describe.each(rows)('%s %s', (file, selector, inset, outset) => {
  const own = () => readCssRule(file, selector)

  it('공통 규칙을 쓰고 내용의 좌우 여백을 알려 준다', () => {
    expect(own()).toContain("composes: row from '")
    expect(own()).toMatch(/composes: row from '[./]*(components\/)?PressableRow\.module\.css'/)
    // 여백은 줄 클래스나 늘 함께 붙는 클래스(보낼 수 없음 줄의 .fixable)에 둔다
    expect(readWebFile(file)).toContain(`--pressable-inset: ${inset};`)
  })

  it(outset ? `넓힘 값을 ${outset}로 낮춘다` : '넓힘 값은 기본(--space-12) 그대로다', () => {
    if (outset) expect(own()).toContain(`--pressable-outset: ${outset}`)
    else expect(readWebFile(file)).not.toContain('--pressable-outset')
  })

  it('누름·올림 바탕과 초점 테두리 자리를 따로 정하지 않는다', () => {
    const css = readWebFile(file)
    expect(css).not.toMatch(new RegExp(`\\${selector}:(active|hover)[^{]*\\{[^}]*var\\(--color-press\\)`))
    expect(css).not.toMatch(new RegExp(`\\${selector}:focus-visible \\{[^}]*outline-offset`))
  })
})

describe('한 곳에서 바꾸면 모든 줄이 따른다', () => {
  // 줄이 아닌 공통 컴포넌트와 칸: 아이콘 버튼, 날짜 칸, 링크 카드, 고르는 칸, 상단 바의 동기화 표시(guide 7.4 표의 다른 대상)
  const notRows = [
    COMMON,
    'src/components/Button.module.css',
    'src/components/Calendar.module.css',
    'src/features/transactions/CalendarPage.module.css',
    'src/components/Card.module.css',
    'src/components/SegmentedChoice.module.css',
    'src/components/SegmentedLinks.module.css',
    'src/features/sync/SyncStatus.module.css',
  ]

  it('공통 규칙 밖의 줄 CSS는 누름·올림 바탕을 직접 깔지 않는다', () => {
    const files = globSync('src/**/*.module.css', { cwd: webPath('.') }).filter((file) => !notRows.includes(file))
    const painted = files.filter((file) => /:(active|hover)[^{]*\{[^}]*background-color: var\(--color-press\)/.test(readWebFile(file)))
    expect(painted).toEqual([])
  })
})

describe('면이 다른 것을 덮지 않는다', () => {
  it('거래 줄의 날짜 머리는 위에 붙어도 아래로 지나가는 줄의 면보다 위다. 쌓임은 날짜 묶음 안에서만이라 상단 바를 덮지 않는다', () => {
    const css = 'src/features/transactions/TransactionList.module.css'
    expect(readCssRule(css, '.dayHead')).toContain('z-index: 1')
    expect(readCssRule(css, '.group')).toContain('isolation: isolate')
  })

  it('장부 목록의 "장부 설정"은 줄과 겹쳐 놓이므로 줄 위에 있어 눌린다', () => {
    expect(readCssRule('src/features/ledgers/LedgersPage.module.css', '.settings')).toContain('position: relative')
  })

  it('고친 거래의 강조(고른 줄)도 같은 면에 깔고, 누름·올림보다 약하다', () => {
    const css = 'src/features/transactions/TransactionList.module.css'
    expect(readCssRule(css, '.highlighted::before')).toContain('background-color: var(--color-surface)')
    expect(readCssRule(css, ':where(.cardGroup) .highlighted::before')).toContain('background-color: var(--color-bg)')
  })

  it('보낼 수 없음 줄 안의 버튼을 누르거나 올릴 때는 줄 면을 깔지 않는다', () => {
    const css = 'src/features/pending/Pending.module.css'
    expect(readCssRule(css, '.pressable:has(.actions button:active)::before')).toContain('background-color: transparent')
    expect(readWebFile(css)).toMatch(
      /@media \(hover: hover\) \{\s*\.pressable:has\(\.actions button:hover\)::before \{\s*background-color: transparent;/,
    )
  })
})
