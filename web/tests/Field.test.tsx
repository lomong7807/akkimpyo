import { act, cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AmountField from '../src/components/AmountField'
import DateField from '../src/components/DateField'
import Field from '../src/components/Field'
import FieldRows from '../src/components/FieldRows'
import PickerField from '../src/components/PickerField'
import TextAreaField from '../src/components/TextAreaField'
import { TextField } from '../src/components/TextField'
import { readCssRule } from './support/cssRule'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('칸이 여럿인 묶음', () => {
  function renderGroup(error?: string) {
    render(
      <Field group label="종류" error={error}>
        {(control) => (
          <div role="radiogroup" aria-label="종류" aria-describedby={control['aria-describedby']}>
            칸들
          </div>
        )}
      </Field>,
    )
  }

  it('이름은 같은 모양의 글자이고 label이 아니다. 이을 칸이 하나가 아니다', () => {
    renderGroup()
    const name = screen.getByText('종류')
    expect(name.tagName).toBe('SPAN')
    expect(getComputedStyle(name).font).toBe('var(--text-label)')
    expect(document.querySelector('label')).toBeNull()
  })

  it('오류 문구를 묶음에 잇는다', () => {
    renderGroup('종류를 골라 주세요.')
    const described = document.getElementById(screen.getByRole('radiogroup').getAttribute('aria-describedby')!)
    expect(described!.textContent).toBe('종류를 골라 주세요.')
  })
})

describe('도움말을 화면 읽기에만 두는 칸(helpHidden, 홈 한 줄 입력 guide 10.4)', () => {
  function renderField({ helpHidden = false, error }: { helpHidden?: boolean; error?: string } = {}) {
    render(
      <Field label="한 줄 입력" labelHidden help="예: 점심 12000" helpHidden={helpHidden} error={error} count={{ current: 90, max: 100 }}>
        {(control) => <input {...control} />}
      </Field>,
    )
  }
  const described = () =>
    screen
      .getByRole('textbox')
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)!)

  it('도움말은 보이지 않게 두고 자리를 차지하지 않지만 칸의 설명으로 남는다', () => {
    renderField({ helpHidden: true })
    const help = screen.getByText('예: 점심 12000')
    expect(getComputedStyle(help).position).toBe('absolute')
    expect(getComputedStyle(help).clipPath).toBe('inset(50%)')
    expect(described()[0]).toBe(help)
  })

  it('설명의 순서는 숨기지 않을 때와 같이 도움말, 글자 수, 오류다', () => {
    renderField({ helpHidden: true, error: '금액을 찾지 못했어요.' })
    const hidden = described().map((each) => each.textContent)
    cleanup()
    renderField({ error: '금액을 찾지 못했어요.' })
    expect(described().map((each) => each.textContent)).toEqual(hidden)
    expect(hidden).toEqual(['예: 점심 12000', '90/100', '금액을 찾지 못했어요.'])
  })

  it('보이는 글자 수는 그대로 칸 아래 줄의 오른쪽이다', () => {
    renderField({ helpHidden: true })
    const count = screen.getByText('90/100')
    expect(getComputedStyle(count).position).not.toBe('absolute')
    expect(count.parentElement!.contains(screen.getByText('예: 점심 12000'))).toBe(false)
  })

  it('숨긴 도움말만 있으면 칸 아래 줄(4px 사이)을 두지 않는다', () => {
    render(
      <Field label="한 줄 입력" labelHidden help="예: 점심 12000" helpHidden>
        {(control) => <input {...control} />}
      </Field>,
    )
    const field = screen.getByRole('textbox').closest('div')!.parentElement!
    // 이름 묶음(display: contents)과 화면 읽기에만 있는 것은 자리를 차지하지 않는다. 남는 것은 칸뿐이다
    const shown = [...field.children].filter((child) => !['absolute', 'contents'].some((value) => [getComputedStyle(child).position, getComputedStyle(child).display].includes(value)))
    expect(shown).toEqual([screen.getByRole('textbox').parentElement])
  })
})

describe('밑줄 칸(guide 10.4, 00-common 5.2)', () => {
  /** 칸이 놓인 줄: 칸과 그 이름을 함께 담은 가장 가까운 조상 */
  function rowOf(control: HTMLElement) {
    const label = document.getElementById(control.getAttribute('aria-labelledby')?.split(' ')[0] ?? '') ?? control.labels![0]
    let node = control.parentElement!
    while (!node.contains(label)) node = node.parentElement!
    return node
  }

  function underline(row: HTMLElement) {
    const style = getComputedStyle(row)
    return [style.getPropertyValue('--underline-width'), style.getPropertyValue('--underline-color')]
  }

  function renderRows(props: { optional?: boolean; help?: string; error?: string } = {}) {
    render(
      <FieldRows>
        <TextField label="가맹점/내용" {...props} />
        <AmountField label="금액" size="large" value={undefined} onChange={() => {}} />
        <PickerField label="계좌" valueText="토스뱅크 통장">
          {() => null}
        </PickerField>
        <DateField label="날짜" value="2026-12-03" onChange={() => {}} />
      </FieldRows>,
    )
    // getByRole은 계산된 모양을 읽어 jsdom이 담아 두므로, 초점을 옮긴 뒤 모양을 읽는 테스트를 위해 이름표로 찾는다
    return screen.getByLabelText(props.optional ? '가맹점/내용 (선택)' : '가맹점/내용') as HTMLInputElement
  }

  it('줄 묶음 안의 칸은 이름 열(가장 긴 이름 폭)과 값 열이 한 줄이고, 이름과 값 사이는 16px이다', () => {
    const control = renderRows()
    const row = rowOf(control)
    const rows = row.parentElement!
    expect(getComputedStyle(rows).gridTemplateColumns).toBe('max-content minmax(0, 1fr)')
    expect(getComputedStyle(rows).columnGap).toBe('var(--space-16)')
    // 줄마다 묶음의 두 열을 이어 써서 모든 줄의 값이 같은 선에서 시작한다
    for (const each of [control, screen.getByRole('textbox', { name: /^금액/ }), screen.getByRole('button', { name: /^계좌/ }), screen.getByRole('button', { name: /^날짜/ })]) {
      expect(getComputedStyle(rowOf(each)).gridTemplateColumns).toBe('subgrid')
    }
    const name = screen.getByText('가맹점/내용')
    expect(getComputedStyle(name.parentElement!).gridColumn).toBe('1')
    expect(getComputedStyle(name.parentElement!).alignSelf).toBe('center')
    expect(getComputedStyle(name).color).toBe('var(--field-label-color, inherit)')
    expect(getComputedStyle(row).getPropertyValue('--field-label-color')).toBe('var(--color-text-secondary)')
    expect(getComputedStyle(control.parentElement!).gridColumn).toBe('2')
  })

  it('칸은 테두리, 모서리, 바탕, 왼쪽 안쪽 여백이 없고 높이는 48px 그대로다', () => {
    renderRows()
    for (const control of [screen.getByRole('textbox', { name: '가맹점/내용' }), screen.getByRole('button', { name: /^계좌/ })]) {
      const style = getComputedStyle(control)
      expect([
        style.borderTopWidth,
        style.borderTopStyle,
        style.borderRadius,
        style.backgroundColor,
        style.getPropertyValue('padding-inline-start'),
      ]).toEqual(['0px', 'none', '0px', 'rgba(0, 0, 0, 0)', '0'])
    }
    expect(getComputedStyle(screen.getByRole('textbox', { name: '가맹점/내용' })).height).toBe('var(--size-field)')
    expect(getComputedStyle(screen.getByRole('button', { name: /^계좌/ })).minHeight).toBe('var(--size-field)')
  })

  it.each([
    ['평소', false, undefined, ['1px', 'var(--color-border-strong)']],
    ['초점', true, undefined, ['var(--border-width-strong)', 'var(--color-accent)']],
    ['오류', false, '오류 문장', ['var(--border-width-strong)', 'var(--color-danger)']],
    ['오류 칸의 초점', true, '오류 문장', ['var(--border-width-strong)', 'var(--color-accent)']],
  ])('%s일 때 줄 전체 폭의 밑줄이 설계서의 굵기와 색이다', (_, focused, error, expected) => {
    const control = renderRows({ error })
    if (focused) control.focus()
    expect(underline(rowOf(control))).toEqual(expected)
  })

  it('밑줄은 이름 열까지 걸친 줄의 아래 테두리이고, 굵어져도 줄 높이가 그대로다', () => {
    const rule = readCssRule('src/components/Field.module.css', '.row')
    expect(rule).toContain('border-bottom: var(--underline-width) solid var(--underline-color)')
    expect(rule).toContain('padding-block: var(--space-4) calc(var(--space-4) + 1px - var(--underline-width))')
  })

  it('도움말과 오류 문구는 밑줄 위 줄 안, 값 열의 칸 아래에 있고 그 아래 8px을 둔다', () => {
    const control = renderRows({ help: '도움말 문장', error: '오류 문장' })
    const row = rowOf(control)
    const [help, error] = control.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!)
    expect(help.textContent).toBe('도움말 문장')
    expect(error.textContent).toBe('오류 문장')
    for (const message of [help.parentElement!, error]) {
      expect(row.contains(message)).toBe(true)
      expect(getComputedStyle(message).gridColumn).toBe('2')
    }
    expect(getComputedStyle(error).marginBottom).toBe('var(--space-8)')
  })

  it('선택 칸은 이름 아래에 작은 "선택"을 보이고, 화면 읽기 이름은 상자 칸과 같은 "{이름} (선택)"이다', () => {
    renderRows({ optional: true })
    const control = screen.getByRole('textbox', { name: '가맹점/내용 (선택)' })
    const mark = screen.getByText('선택')
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(getComputedStyle(mark).font).toBe('var(--text-caption)')
    expect(getComputedStyle(mark).color).toBe('var(--color-text-secondary)')
    // 이름과 같은 이름 칸 안, 이름 아래다
    const label = control.labels![0]
    expect(mark.parentElement).toBe(label.parentElement)
    expect(label.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(getComputedStyle(mark.parentElement!).flexDirection).toBe('column')
    // 괄호 "(선택)"은 보이지 않는다
    expect(getComputedStyle(screen.getByText('(선택)')).clipPath).toBe('inset(50%)')
  })

  it('고르는 칸의 이름도 "{이름} (선택) {값}"이다', () => {
    render(
      <FieldRows>
        <PickerField label="카테고리" optional valueText="식비">
          {() => null}
        </PickerField>
      </FieldRows>,
    )
    expect(screen.getByRole('button', { name: '카테고리 (선택) 식비' })).toBeTruthy()
  })

  it('금액 줄은 위아래 8px이고 "원"은 줄 오른쪽 끝, 숫자는 그 앞 8px까지다', () => {
    renderRows()
    const amount = screen.getByRole('textbox', { name: /^금액/ })
    expect(getComputedStyle(amount).getPropertyValue('padding-inline-end')).toBe('calc(0.875 * var(--space-16) + var(--space-8))')
    expect(getComputedStyle(amount).font).toBe('var(--text-amount-input)')
    expect(getComputedStyle(screen.getByText('원')).getPropertyValue('inset-inline-end')).toBe('0px')
    // 줄의 위아래 4px에 칸 둘레 4px을 더한다
    expect(getComputedStyle(amount.parentElement!.parentElement!).getPropertyValue('margin-block')).toBe('var(--space-4)')
  })

  it('큰 금액이 칸에 다 들어가지 않으면 금액 글자만 한 단계 작은 text-title로 줄여 말줄임하지 않는다(designer #800)', () => {
    const observers: ResizeObserverCallback[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observers.push(callback)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    // jsdom은 글자 폭을 재지 않으므로 글자 수와 글자 크기로 폭을 정한다. 칸의 폭은 200px이다
    let fieldWidth = 200
    vi.spyOn(HTMLInputElement.prototype, 'clientWidth', 'get').mockImplementation(() => fieldWidth)
    vi.spyOn(HTMLInputElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLInputElement) {
      const large = getComputedStyle(this).font === 'var(--text-amount-input)'
      return Math.max(fieldWidth, this.value.length * (large ? 20 : 12))
    })
    let setValue: (value: number) => void = () => {}
    function Amount() {
      const [value, set] = useState<number | undefined>(12_000)
      setValue = set
      return (
        <FieldRows>
          <AmountField label="금액" size="large" value={value} onChange={set} />
        </FieldRows>
      )
    }
    render(<Amount />)
    const amount = screen.getByLabelText(/^금액/) as HTMLInputElement
    const font = () => getComputedStyle(amount).font
    expect(font()).toBe('var(--text-amount-input)')
    // 10자리 금액은 큰 글자로는 260px이라 넘친다
    act(() => setValue(9_999_999_999))
    expect(font()).toBe('var(--text-title)')
    // 다시 들어가면 큰 글자로 돌아온다
    act(() => setValue(48_000))
    expect(font()).toBe('var(--text-amount-input)')
    // 글자를 키워(200%) 칸이 좁아져도 같다
    fieldWidth = 100
    act(() => observers.forEach((callback) => callback([], {} as ResizeObserver)))
    expect(font()).toBe('var(--text-title)')
    fieldWidth = 200
    act(() => observers.forEach((callback) => callback([], {} as ResizeObserver)))
    expect(font()).toBe('var(--text-amount-input)')
  })

  it('값 열이 모자라는 폭(16.25em 미만, 글자 200% 등)에서는 모든 줄을 이름 위, 값 아래로 쌓는다', () => {
    // jsdom은 컨테이너 질의를 풀지 않으므로 규칙을 읽는다
    expect(readCssRule('src/components/Field.module.css', '.rows')).toContain('container: field-rows / inline-size')
    const narrow = readCssRule('src/components/Field.module.css', '@container field-rows (width < 16.25em)')
    expect(narrow).toContain('.row { grid-template-columns: minmax(0, 1fr);')
  })

  it('묶음 안에서도 상자로 정한 칸은 상자 칸이고 이름 뒤에 "(선택)"이다', () => {
    render(
      <FieldRows>
        <TextAreaField label="메모" optional look="box" value="" onChange={() => {}} />
      </FieldRows>,
    )
    const memo = screen.getByRole('textbox', { name: '메모 (선택)' })
    expect(screen.getByText('메모 (선택)').tagName).toBe('LABEL')
    expect(screen.queryByText('선택')).toBeNull()
    expect(getComputedStyle(memo).borderRadius).toBe('var(--radius-12)')
    expect(getComputedStyle(memo).getPropertyValue('--border-width')).toBe('1px')
  })

  it('묶음 밖의 칸은 상자 칸 그대로다', () => {
    render(<TextField label="메모" optional />)
    const control = screen.getByRole('textbox', { name: '메모 (선택)' })
    expect(screen.getByText('메모 (선택)').tagName).toBe('LABEL')
    expect(getComputedStyle(control).borderRadius).toBe('var(--radius-12)')
    expect(getComputedStyle(control).backgroundColor).toBe('var(--color-surface)')
  })
})
