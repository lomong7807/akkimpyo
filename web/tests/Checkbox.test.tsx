import { cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import Checkbox from '../src/components/Checkbox'
import { readCssRule } from './support/cssRule'
import { setupUser } from './support/testClock'

const rule = (selector: string) => readCssRule('src/components/Checkbox.module.css', selector)

function Sample({ trailing }: { trailing?: boolean }) {
  const [checked, setChecked] = useState(false)
  return (
    <Checkbox
      label="이용약관 동의 (필수)"
      checked={checked}
      onChange={(event) => setChecked(event.target.checked)}
      trailing={trailing && <button type="button">보기</button>}
    />
  )
}

const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: '이용약관 동의 (필수)' })

afterEach(cleanup)

describe('확인란(A-03 (6))', () => {
  it('네이티브 확인란이고 글자가 이름이다', () => {
    render(<Sample />)
    expect(box().type).toBe('checkbox')
    expect(box().checked).toBe(false)
  })

  it('글자를 눌러도 켜고 끈다', async () => {
    const user = setupUser()
    render(<Sample />)
    await user.click(screen.getByText('이용약관 동의 (필수)'))
    expect(box().checked).toBe(true)
    await user.click(screen.getByText('이용약관 동의 (필수)'))
    expect(box().checked).toBe(false)
  })

  it('스페이스로 켠다', async () => {
    const user = setupUser()
    render(<Sample />)
    await user.tab()
    expect(document.activeElement).toBe(box())
    await user.keyboard(' ')
    expect(box().checked).toBe(true)
  })

  it('줄 오른쪽의 것은 누르는 영역(label) 밖이라 눌러도 확인란이 바뀌지 않는다', async () => {
    const user = setupUser()
    render(<Sample trailing />)
    const view = screen.getByRole('button', { name: '보기' })
    expect(view.closest('label')).toBeNull()
    expect(box().closest('label')!.compareDocumentPosition(view)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await user.click(view)
    expect(box().checked).toBe(false)
  })

  it('여러 줄 글자도 통째로 이름이고, 글자는 남은 폭을 채운다(거래 넣기 판의 거래 줄)', () => {
    render(
      <Checkbox
        label={
          <span>
            <span>카페</span> <span>6,000원</span>
          </span>
        }
        onChange={() => {}}
      />,
    )
    expect(screen.getByRole('checkbox', { name: '카페 6,000원' })).toBeTruthy()
    expect(rule('.label')).toContain('flex: 1')
  })

  it('누르는 줄의 높이는 44px 이상이다', () => {
    render(<Sample />)
    expect(getComputedStyle(box().closest('label')!).minHeight).toBe('var(--size-touch)')
  })

  it('꺼짐은 20px 칸에 1px color-border-strong 테두리이고 켜짐은 color-accent 바탕이다', () => {
    render(<Sample />)
    const style = getComputedStyle(box())
    expect(style.width).toBe('var(--size-icon-20)')
    expect(style.height).toBe('var(--size-icon-20)')
    expect(rule('.input')).toContain('border: 1px solid var(--color-border-strong)')
    expect(rule('.input:checked')).toContain('border-color: var(--color-accent)')
    expect(rule('.input:checked')).toContain('background-color: var(--color-accent)')
  })

  it('켜지면 color-on-accent의 Check 아이콘이 보이고, 아이콘은 읽지 않으며 누름을 가로채지 않는다', async () => {
    const user = setupUser()
    render(<Sample />)
    const check = box().nextElementSibling!
    expect(check.tagName).toBe('svg')
    expect(check.getAttribute('aria-hidden')).toBe('true')
    expect(getComputedStyle(check).visibility).toBe('hidden')
    expect(getComputedStyle(check).pointerEvents).toBe('none')
    expect(getComputedStyle(check).color).toBe('var(--color-on-accent)')
    await user.click(box())
    expect(getComputedStyle(check).visibility).toBe('visible')
  })
})
