import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FieldSkeleton } from '../src/components/FieldsSkeleton'
import Skeleton, { LoadingStatus, SkeletonBar, SkeletonShape, SkeletonSpace } from '../src/components/Skeleton'
import { useLoadingMessage } from '../src/components/useLoadingMessage'
import { recordDom } from './support/recordDom'
import { readWebFile } from './support/webFile'

const loading = '불러오고 있어요.'

beforeEach(() => void vi.useFakeTimers())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms))

function open() {
  return render(
    <main>
      <Skeleton>
        <h2>모양</h2>
      </Skeleton>
    </main>,
  )
}

describe('뼈대(00-common 4.5)', () => {
  it('300ms까지는 빈 자리이고 그 뒤에 보인다', () => {
    open()
    pass(299)
    expect(screen.getByRole('main').textContent).toBe('')
    pass(1)
    expect(screen.getByText('모양')).toBeTruthy()
  })

  it('화면 읽기에는 "불러오고 있어요."만 한 번 알리고 모양은 읽히지 않는다', () => {
    open()
    const status = screen.getByRole('status')
    const dom = recordDom()
    pass(5000)
    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toBe(loading)
    expect(dom.sawText(loading)).toBe(true)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.getByText('모양').closest('[aria-hidden="true"]')).toBeTruthy()
    expect(status.closest('[aria-hidden]')).toBeNull()
  })

  it('알리는 글은 눈에 보이지 않고 자리를 차지하지 않는다', () => {
    open()
    const style = getComputedStyle(screen.getByRole('status'))
    expect(style.position).toBe('absolute')
    expect(style.width).toBe('1px')
    expect(style.height).toBe('1px')
    expect(style.overflow).toBe('hidden')
    expect(style.getPropertyValue('clip-path')).toBe('inset(50%)')
  })

  it('보이기 전에 끝나면 시계를 남기지 않는다', () => {
    const { unmount } = open()
    pass(100)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('뼈대 막대', () => {
  /** 글자 한 줄의 자리와 그 안의 막대 */
  function lineAndBar(bar: ReactElement) {
    const line = render(bar).container.firstElementChild!
    return { line: getComputedStyle(line), bar: getComputedStyle(line.firstElementChild!) }
  }

  it.each([
    ['label', 'var(--text-label)'],
    ['body', 'var(--text-body)'],
    ['title', 'var(--text-title)'],
  ] as const)('%s 글자 한 줄의 자리를 차지하고 막대 높이는 그 글자 크기다', (text, font) => {
    const { line, bar } = lineAndBar(<SkeletonBar kind="name" text={text} />)
    expect(line.font).toBe(font)
    expect(bar.height).toBe('1em')
    expect(bar.display).toBe('inline-block')
    expect(bar.verticalAlign).toBe('middle')
  })

  it('이름 쪽은 줄의 40%다', () => {
    const { line } = lineAndBar(<SkeletonBar kind="name" text="body" />)
    expect(line.width).toBe('40%')
    expect(line.flex).toBe('0 0 auto')
  })

  it('금액 쪽은 줄의 24%이고 오른쪽 끝에 놓인다', () => {
    const { line } = lineAndBar(<SkeletonBar kind="amount" text="body" />)
    expect(line.width).toBe('24%')
    expect(line.getPropertyValue('margin-inline-start')).toBe('auto')
  })

  it('막대는 테두리 색이고 모서리는 10px이다', () => {
    const { bar } = lineAndBar(<SkeletonBar kind="name" text="body" />)
    expect(bar.backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
    expect(bar.borderRadius).toBe('var(--radius-10)')
    expect(bar.width).toBe('100%')
  })

  it('멈춰 있다', () => {
    expect(readWebFile('src/components/Skeleton.module.css')).not.toMatch(/animation|transition|gradient|@keyframes/)
  })

  it('입력칸 모양 뼈대는 입력칸처럼 모서리가 12px이다(시안 C, #464)', () => {
    const { container } = render(<FieldSkeleton />)
    const box = container.firstElementChild!.lastElementChild!
    expect(getComputedStyle(box).borderRadius).toBe('var(--radius-12)')
  })
})

describe('뼈대 모양(막대·게이지 #497, 칩 #517)', () => {
  const shapeOf = (shape: 'stacked-bar' | 'gauge' | 'chip') =>
    getComputedStyle(render(<SkeletonShape shape={shape} />).container.firstElementChild!)

  it('누적 막대 자리는 StackedBar와 같은 높이 토큰이고 양 끝이 둥근 테두리 색 막대다', () => {
    const bar = shapeOf('stacked-bar')
    expect(bar.height).toBe('var(--size-stacked-bar)')
    expect(bar.borderRadius).toBe('var(--radius-full)')
    expect(bar.backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
    expect(readWebFile('src/components/StackedBar.module.css')).toMatch(/height: var\(--size-stacked-bar\);\s+overflow: hidden;\s+border-radius: var\(--radius-full\)/)
  })

  it('게이지 자리는 CategoryGaugeList와 같은 높이 토큰이고 양 끝이 둥근 테두리 색 막대이며 줄 폭을 다 쓴다', () => {
    const gauge = shapeOf('gauge')
    expect(gauge.height).toBe('var(--size-gauge)')
    expect(gauge.borderRadius).toBe('var(--radius-full)')
    expect(gauge.backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
    expect(gauge.width).toBe('100%')
    expect(readWebFile('src/components/CategoryGaugeList.module.css')).toMatch(/height: var\(--size-gauge\);\s+overflow: hidden;\s+border-radius: var\(--radius-full\)/)
  })

  it('칩 자리는 StatusChip과 같은 높이·모서리 토큰이고 테두리 색이며 놓인 칸의 폭을 다 쓴다', () => {
    const chip = shapeOf('chip')
    expect(chip.height).toBe('var(--size-chip)')
    expect(chip.borderRadius).toBe('var(--radius-full)')
    expect(chip.backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
    expect(chip.width).toBe('100%')
    expect(readWebFile('src/components/StatusChip.module.css')).toMatch(/\.chip \{[^}]*height: var\(--size-chip\);[^}]*border-radius: var\(--radius-full\);/)
  })

  it('블록으로 놓여 바깥 간격은 쓰는 화면이 정한다', () => {
    for (const shape of ['stacked-bar', 'gauge', 'chip'] as const) {
      expect(shapeOf(shape).display).toBe('block')
      cleanup()
    }
    const css = readWebFile('src/components/Skeleton.module.css')
    expect(css.slice(css.indexOf('.stackedBar,'))).not.toMatch(/margin/)
  })
})

describe('실제 내용 사이에 나뉜 뼈대', () => {
  function Split() {
    const message = useLoadingMessage()
    return (
      <main>
        <LoadingStatus message={message} />
        <h2>지출</h2>
        <SkeletonSpace shown={message !== undefined}>
          <span>막대</span>
        </SkeletonSpace>
        <h2>수입</h2>
        <SkeletonSpace shown={message !== undefined}>
          <span>막대</span>
        </SkeletonSpace>
      </main>
    )
  }
  const spaces = () => screen.getAllByText('막대').map((bar) => bar.parentElement!)

  it('300ms 전에도 자리를 차지하되 보이지 않고, 그 뒤 모두 함께 보인다', () => {
    render(<Split />)
    expect(spaces().map((space) => getComputedStyle(space).visibility)).toEqual(['hidden', 'hidden'])
    pass(299)
    expect(spaces().map((space) => getComputedStyle(space).visibility)).toEqual(['hidden', 'hidden'])
    pass(1)
    expect(spaces().map((space) => getComputedStyle(space).visibility)).not.toContain('hidden')
  })

  it('알림은 한 곳에서 한 번이고 뼈대는 읽히지 않는다. 소제목은 그대로 읽힌다', () => {
    render(<Split />)
    pass(300)
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual([loading])
    expect(spaces().every((space) => space.getAttribute('aria-hidden') === 'true')).toBe(true)
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['지출', '수입'])
  })
})
