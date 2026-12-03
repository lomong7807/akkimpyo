import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SegmentedChoice from '../src/components/SegmentedChoice'
import { SegmentedChoiceSpace } from '../src/components/SegmentedChoiceSpace'
import { readCssRule } from './support/cssRule'
import { readWebFile } from './support/webFile'

const CSS = 'src/components/SegmentedChoice.module.css'

const expense = { value: 'EXPENSE', label: '지출' }
const income = { value: 'INCOME', label: '수입' }
const transfer = { value: 'TRANSFER', label: '이체' }
const two = [expense, income]
const three = [expense, income, transfer]

/** 앞뒤에 버튼이 있는 화면. 고른 값은 화면이 들고 있다. */
function renderChoice(options = two, initial = 'EXPENSE') {
  const onChange = vi.fn()
  function Screen() {
    const [value, setValue] = useState(initial)
    return (
      <>
        <button type="button">앞</button>
        <SegmentedChoice
          label="구분"
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next)
            setValue(next)
          }}
        />
        <button type="button">뒤</button>
      </>
    )
  }
  render(<Screen />)
  return { onChange, user: userEvent.setup() }
}

const group = () => screen.getByRole('radiogroup', { name: '구분' })
const option = (name: string) => screen.getByRole('radio', { name })
const checkedNames = () => screen.getAllByRole('radio', { checked: true }).map((radio) => radio.textContent)
const focusedName = () => document.activeElement?.textContent

afterEach(cleanup)

describe('유형 고르기', () => {
  it('이름이 있는 고르기 묶음 안에 준 순서대로 칸이 있고 하나만 골라져 있다', () => {
    renderChoice(three, 'INCOME')
    expect([...group().children]).toEqual(screen.getAllByRole('radio'))
    expect(screen.getAllByRole('radio').map((radio) => [radio.textContent, radio.getAttribute('aria-checked')])).toEqual([
      ['지출', 'false'],
      ['수입', 'true'],
      ['이체', 'false'],
    ])
  })

  it('칸을 누르면 그 값을 알리고 그 칸만 골라진다', async () => {
    const { onChange, user } = renderChoice()
    await user.click(option('수입'))
    expect(onChange.mock.calls).toEqual([['INCOME']])
    expect(checkedNames()).toEqual(['수입'])
  })

  it('이미 고른 칸은 누르거나 Space, Enter를 쳐도 알리지 않는다', async () => {
    const { onChange, user } = renderChoice()
    await user.click(option('지출'))
    await user.keyboard(' {Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(checkedNames()).toEqual(['지출'])
  })

  it('양식 안에 있어도 양식을 보내지 않는다', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault())
    const { user } = renderChoice()
    const form = document.createElement('form')
    form.addEventListener('submit', onSubmit)
    document.body.append(form)
    // 고르기는 쌓일지를 정하는 틀 안에 있다(#500). 그리는 자리째 옮긴다
    form.append(group().parentElement!.parentElement!)
    await user.click(option('수입'))
    expect(onSubmit).not.toHaveBeenCalled()
    form.remove()
  })
})

describe('유형 고르기의 키보드', () => {
  it('Tab으로는 고른 칸 하나에만 들어가고, 한 번 더 누르면 나간다', async () => {
    const { user } = renderChoice(three, 'INCOME')
    await user.tab()
    expect(focusedName()).toBe('앞')
    await user.tab()
    expect(focusedName()).toBe('수입')
    await user.tab()
    expect(focusedName()).toBe('뒤')
    await user.tab({ shift: true })
    expect(focusedName()).toBe('수입')
  })

  it.each([
    ['오른쪽', '{ArrowRight}', ['수입', '이체', '지출']],
    ['아래', '{ArrowDown}', ['수입', '이체', '지출']],
    ['왼쪽', '{ArrowLeft}', ['이체', '수입', '지출']],
    ['위', '{ArrowUp}', ['이체', '수입', '지출']],
  ])('%s 화살표로 옮기면 초점이 옮겨지며 바로 골라지고, 끝에서는 반대쪽 끝으로 간다', async (_, key, names) => {
    const { onChange, user } = renderChoice(three)
    option('지출').focus()
    for (const name of names) {
      await user.keyboard(key)
      expect(focusedName()).toBe(name)
      expect(checkedNames()).toEqual([name])
    }
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('화살표로 화면이 스크롤되지 않는다', () => {
    renderChoice()
    const event = createEvent.keyDown(option('지출'), { key: 'ArrowDown' })
    fireEvent(option('지출'), event)
    expect(event.defaultPrevented).toBe(true)
  })

  it.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])(
    '%s와 함께 누른 화살표는 브라우저의 것(뒤로 가기 등)이라 가로채지 않는다',
    (modifier) => {
      const { onChange } = renderChoice()
      const event = createEvent.keyDown(option('지출'), { key: 'ArrowLeft', [modifier]: true })
      fireEvent(option('지출'), event)
      expect(event.defaultPrevented).toBe(false)
      expect(onChange).not.toHaveBeenCalled()
    },
  )

  it.each(['a', 'Home', 'End', 'Escape', 'Tab'])('%s 키는 가로채지 않는다', (key) => {
    const { onChange } = renderChoice()
    const event = createEvent.keyDown(option('지출'), { key })
    fireEvent(option('지출'), event)
    expect(event.defaultPrevented).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('읽기 전용', () => {
  function renderReadOnly(readOnly: boolean) {
    const onChange = vi.fn()
    render(<SegmentedChoice label="구분" options={three} value="INCOME" onChange={onChange} readOnly={readOnly} />)
    return { onChange, user: userEvent.setup() }
  }

  it('눌러도 화살표를 쳐도 바뀌지 않고 초점도 옮기지 않으며, 바꿀 수 없음을 알린다', async () => {
    const { onChange, user } = renderReadOnly(true)
    expect(group().getAttribute('aria-readonly')).toBe('true')
    await user.click(option('이체'))
    option('수입').focus()
    await user.keyboard('{ArrowRight} {Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(focusedName()).toBe('수입')
  })

  it('모양은 그대로다', () => {
    const looks = [true, false].map((readOnly) => {
      renderReadOnly(readOnly)
      const look = [group(), ...screen.getAllByRole('radio')].map((element) => {
        const { backgroundColor, color, font, cursor, opacity } = getComputedStyle(element)
        return { backgroundColor, color, font, cursor, opacity }
      })
      cleanup()
      return look
    })
    expect(looks[0]).toEqual(looks[1])
  })

  it('읽기 전용이 아니면 aria-readonly가 없다', () => {
    renderReadOnly(false)
    expect(group().hasAttribute('aria-readonly')).toBe(false)
  })
})

describe('양식 안의 유형 고르기', () => {
  it('ref는 고른 칸이고 고른 칸이 바뀌면 따라간다', () => {
    const ref = { current: null as HTMLButtonElement | null }
    const choice = (value: string) => (
      <SegmentedChoice label="구분" options={two} value={value} onChange={() => {}} ref={ref} />
    )
    const { rerender } = render(choice('EXPENSE'))
    expect(ref.current).toBe(option('지출'))
    rerender(choice('INCOME'))
    expect(ref.current).toBe(option('수입'))
  })

  it('설명을 잇는다', () => {
    render(
      <>
        <p id="reason">오류 문구</p>
        <SegmentedChoice label="구분" options={two} value="INCOME" onChange={() => {}} aria-describedby="reason" />
      </>,
    )
    expect(group().getAttribute('aria-describedby')).toBe('reason')
  })
})

describe('유형 고르기의 모양(components.md 4절)', () => {
  const styleOf = (element: Element) => getComputedStyle(element)

  it('상자는 높이 48px, 1px 테두리, 알약 모양, 면 색이고 고른 칸의 바탕을 모서리를 따라 자른다(시안 C)', () => {
    renderChoice()
    const box = styleOf(group())
    expect(box.minHeight).toBe('var(--size-field)')
    expect(box.borderRadius).toBe('var(--radius-full)')
    expect(box.backgroundColor).toBe('var(--color-surface)')
    expect(box.overflow).toBe('hidden')
    expect(readCssRule(CSS, '.box')).toContain('border: 1px solid var(--color-border-strong)')
  })

  it.each([
    ['두', two],
    ['세', three],
  ])('%s 칸의 폭이 같다', (_, options) => {
    renderChoice(options)
    expect(styleOf(group()).display).toBe('grid')
    expect(styleOf(group()).gridAutoFlow).toBe('column')
    expect(styleOf(group()).gridAutoColumns).toBe('minmax(0, 1fr)')
  })

  it('칸 글자는 낱말 단위로만 줄을 바꾼다. "지출"이 "지/출"로 끊기지 않는다(#500)', () => {
    renderChoice()
    const option = readCssRule(CSS, '.option')
    expect(option).toContain('word-break: keep-all')
    expect(option).toContain('overflow-wrap: normal')
    expect(option).not.toContain('anywhere')
  })

  it('상자를 감싼 틀의 폭이 18em보다 좁으면 칸을 세로로 쌓는다. 칸은 44px 이상, 상자는 입력칸 둥글기다(#500)', () => {
    renderChoice()
    const frame = group().parentElement!
    expect(frame.className).toMatch(/frame/)
    expect(frame.children).toHaveLength(1)
    expect(readCssRule(CSS, '.frame')).toContain('container: segmented-choice / inline-size')
    expect(readWebFile(CSS)).toMatch(
      /@container segmented-choice \(width < 18em\) \{\s*\.box \{\s*grid-auto-flow: row;\s*(?:\/\*[^*]*\*\/\s*)?grid-auto-rows: minmax\(var\(--size-touch\), 1fr\);\s*border-radius: var\(--radius-12\);\s*\}/,
    )
  })

  it('칸 사이 선은 없고, 칸은 상자 안쪽 4px에 그린 알약이다. 투명 테두리라 누르는 영역은 칸 전체 그대로다(시안 C)', () => {
    renderChoice(three)
    for (const radio of screen.getAllByRole('radio')) {
      expect(styleOf(radio).borderRadius).toBe('var(--radius-full)')
    }
    const option = readCssRule(CSS, '.option')
    expect(option).toContain('border: var(--space-4) solid transparent')
    expect(option).toContain('background-clip: padding-box')
    expect(readWebFile(CSS)).not.toContain('.option + .option')
  })

  it('고른 칸은 강조 글자, 굵은 본문이고 나머지는 보조 글자색, 본문이다. 옅은 강조 바탕은 칸이 아니라 상자의 고른 표시가 칠한다', () => {
    renderChoice()
    const transparent = (color: string) => color.replace('rgba(0, 0, 0, 0)', 'transparent')
    expect(transparent(styleOf(option('지출')).backgroundColor)).toBe('transparent')
    expect(styleOf(option('지출')).color).toBe('var(--color-accent)')
    expect(styleOf(option('지출')).font).toBe('var(--text-body-strong)')
    expect(transparent(styleOf(option('수입')).backgroundColor)).toBe('transparent')
    expect(styleOf(option('수입')).color).toBe('var(--color-text-secondary)')
    expect(styleOf(option('수입')).font).toBe('var(--text-body)')
    expect(readCssRule(CSS, '.box::before')).toContain('background-color: var(--color-accent-weak)')
  })

  it('칸에 키보드 초점이 있으면 상자 바깥에 다른 컴포넌트와 같은 초점 테두리를 그린다', () => {
    const ring = readCssRule(CSS, '.box:has(:focus-visible)')
    expect(ring).toContain('outline: var(--focus-ring-width) solid var(--color-accent)')
    expect(ring).toContain('outline-offset: var(--focus-ring-offset)')
  })

  it('칸 자신의 초점 테두리는 투명하다. 지우지는 않아 고대비 모드에서 남는다', () => {
    const own = readCssRule(CSS, '.option:focus-visible')
    expect(own).toContain('outline-color: transparent')
    expect(own).not.toContain('outline-offset')
  })

  it('고르지 않은 칸은 누르는 동안과 마우스를 올린 동안 color-press 바탕이다. 손가락으로 누른 뒤에는 남지 않는다', () => {
    expect(readCssRule(CSS, ".option[aria-checked='false']:active")).toContain('background-color: var(--color-press)')
    expect(readWebFile(CSS)).toMatch(
      /@media \(hover: hover\) \{\s*\.option\[aria-checked='false'\]:hover \{\s*background-color: var\(--color-press\);\s*\}\s*\}/,
    )
  })

  it('어두운 화면에서는 고른 알약(고른 표시) 둘레에 입력칸 테두리 색 1px 선을 긋는다(plan-b B-6, 시안 C). 밝은 화면은 그대로다', () => {
    const css = readWebFile(CSS)
    expect(css).toContain(
      "@media (prefers-color-scheme: dark) {\n  :root:not([data-theme='light']) .box::before {\n    box-shadow: inset 0 0 0 1px var(--color-border-strong);\n  }\n}",
    )
    expect(css).toContain(":root[data-theme='dark'] .box::before {\n  box-shadow: inset 0 0 0 1px var(--color-border-strong);\n}")
    expect(css.match(/box-shadow/g)).toHaveLength(2)
  })

  it('고른 칸은 누르거나 마우스를 올려도 그대로이고, 칸은 작아지지 않는다. 비활성 모양은 없다', () => {
    const css = readWebFile(CSS)
    expect(css.match(/:(active|hover)/g)).toHaveLength(2)
    expect(css).not.toMatch(/scale|disabled/)
  })
})

/*
 * 고른 표시는 상자의 ::before 하나다. 상자가 고른 칸의 번호와 칸 수를 CSS 변수로 주고, 표시는 칸 폭만큼 transform으로 옮겨 간다.
 * jsdom은 의사 요소와 transition을 그리지 않아 여기서는 변수와 선언을 보고, 브라우저가 실제로 미끄러뜨리는 것은 e2e motion.spec.ts가 본다.
 */
describe('고른 표시가 미끄러져 옮겨 간다(guide 7.3 고르는 칸, 7.6, 7.7)', () => {
  const place = () => ['--segment-index', '--segment-count'].map((name) => group().style.getPropertyValue(name))

  it('상자는 고른 칸의 번호(0부터)와 칸 수를 CSS 변수로 준다', () => {
    renderChoice(three, 'INCOME')
    expect(place()).toEqual(['1', '3'])
    cleanup()
    renderChoice(two, 'EXPENSE')
    expect(place()).toEqual(['0', '2'])
  })

  it('누르거나 화살표로 고르면 번호가 새 칸으로 바뀐다. 칸, 이름, 초점은 그대로 고르기의 것이다', async () => {
    const { user } = renderChoice(three)
    await user.click(option('이체'))
    expect(place()).toEqual(['2', '3'])
    await user.keyboard('{ArrowRight}')
    expect(place()).toEqual(['0', '3'])
    expect(focusedName()).toBe('지출')
    expect(checkedNames()).toEqual(['지출'])
    expect([...group().children]).toEqual(screen.getAllByRole('radio'))
  })

  it('읽기 전용이면 눌러도 번호가 바뀌지 않는다', async () => {
    render(<SegmentedChoice label="구분" options={three} value="INCOME" onChange={() => {}} readOnly />)
    await userEvent.setup().click(option('이체'))
    expect(place()).toEqual(['1', '3'])
  })

  it('표시는 칸 하나의 폭인 알약이고, 상자 안쪽 4px에 그려 칸 글자 아래에 깔린다', () => {
    const box = readCssRule(CSS, '.box')
    expect(box).toContain('position: relative')
    expect(box).toContain('isolation: isolate')
    const mark = readCssRule(CSS, '.box::before')
    for (const declaration of [
      "content: ''",
      'position: absolute',
      'inset-block: 0',
      'inset-inline-start: 0',
      'z-index: -1',
      'width: calc(100% / var(--segment-count))',
      'border: var(--space-4) solid transparent',
      'border-radius: var(--radius-full)',
      'background-clip: padding-box',
      'background-color: var(--color-accent-weak)',
      'transform: translateX(calc(var(--segment-index) * 100%))',
    ]) {
      expect(mark).toContain(declaration)
    }
  })

  it('표시는 --motion-fast 동안 --motion-ease-enter로 옮겨 가고, 글자 색은 같은 시간에 겹쳐 바뀐다. 다른 것은 움직이지 않는다', () => {
    expect(readCssRule(CSS, '.box::before')).toContain('transition: transform var(--motion-fast) var(--motion-ease-enter)')
    expect(readCssRule(CSS, '.option')).toContain('transition: color var(--motion-fast) var(--motion-ease-enter)')
    expect(readWebFile(CSS).match(/transition/g)).toHaveLength(2)
  })

  it('칸이 세로로 쌓이면 표시도 칸 하나의 높이로 세로로 옮겨 간다(#500)', () => {
    expect(readWebFile(CSS)).toMatch(
      /@container segmented-choice \(width < 18em\) \{[^@]*\.box::before \{\s*width: 100%;\s*height: calc\(100% \/ var\(--segment-count\)\);\s*transform: translateY\(calc\(var\(--segment-index\) \* 100%\)\);\s*\}/,
    )
  })

  it('움직임 줄이기에서는 시간 토큰이 0이고 의사 요소의 시간도 0이라 바로 옮겨진다(guide 7.6)', () => {
    const tokens = readWebFile('src/styles/tokens.css')
    expect(tokens).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{[^}]*--motion-scale: 0;/)
    expect(tokens).toContain('--motion-fast: calc(120ms * var(--motion-scale));')
    expect(readWebFile('src/styles/base.css')).toMatch(/::before,\s*::after \{[^}]*transition-duration: 0s !important;/)
  })
})

describe('그리기 전의 자리(SegmentedChoiceSpace)', () => {
  /** 자리의 틀, 상자, 칸 */
  function renderSpace(count: number) {
    const { container } = render(<SegmentedChoiceSpace count={count} />)
    const frame = container.firstElementChild as HTMLElement
    const box = frame.firstElementChild as HTMLElement
    return { frame, box, cells: [...box.children] as HTMLElement[] }
  }

  it('칸 수를 받으면 그 수만큼 칸 자리를 그린다(#531)', () => {
    expect(renderSpace(2).cells).toHaveLength(2)
    cleanup()
    expect(renderSpace(3).cells).toHaveLength(3)
  })

  it('고르기와 같은 틀, 상자, 칸의 CSS를 써서 틀이 18em보다 좁으면 고르기처럼 세로로 쌓인다(#531)', () => {
    renderChoice(three)
    const { frame, box, cells } = renderSpace(3)
    expect(frame.className).toBe(group().parentElement!.className)
    expect(box.className.split(' ')).toContain(group().className)
    expect(cells.map((cell) => cell.className)).toEqual(screen.getAllByRole('radio').map((radio) => radio.className))
  })

  it('보이지 않고 화면 읽기에도 없다. 칸에는 글자도 누를 것도 없다', () => {
    const { frame, box, cells } = renderSpace(2)
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(getComputedStyle(box).visibility).toBe('hidden')
    expect(cells.map((cell) => [cell.tagName, cell.textContent])).toEqual([
      ['SPAN', ''],
      ['SPAN', ''],
    ])
  })
})
