import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Field from '../src/components/Field'

afterEach(cleanup)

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
    const shown = [...field.children].filter((child) => getComputedStyle(child).position !== 'absolute')
    expect(shown).toHaveLength(1)
  })
})
