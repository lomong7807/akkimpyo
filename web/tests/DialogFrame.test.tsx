import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DialogFrame from '../src/components/DialogFrame'
import { readCssRule } from './support/cssRule'
import { untilOpened } from './support/dialog'
import { setupUser } from './support/testClock'
import { installMatchMedia } from './support/viewport'

/* 판의 틀. 넓은 화면 가운데 창에도 머리 오른쪽 X를 켤 수 있다(F-03 (18), designer #630). 바닥 시트에는 늘 있다. */

const CSS = 'src/components/CenterDialog.module.css'

beforeEach(() => {
  installMatchMedia(1280)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function frame(props: Partial<ComponentProps<typeof DialogFrame>> = {}) {
  const onClose = vi.fn()
  render(
    <DialogFrame open title="거래 넣기" onClose={onClose} {...props}>
      <p>내용</p>
    </DialogFrame>,
  )
  await untilOpened()
  return onClose
}

const closeButton = () => screen.queryByRole('button', { name: '닫기' })

describe('넓은 화면 가운데 창의 머리 X', () => {
  it('켜면 제목 오른쪽에 바닥 시트와 같은 X "닫기"가 있고 누르면 닫는다', async () => {
    const onClose = await frame({ closeButton: true })
    const heading = screen.getByRole('heading', { name: '거래 넣기' })
    expect(heading.nextElementSibling).toBe(closeButton())
    await setupUser().click(closeButton()!)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('처리 중이면 X를 누를 수 없다', async () => {
    const onClose = await frame({ closeButton: true, busy: true })
    expect(closeButton()!.getAttribute('aria-disabled')).toBe('true')
    await setupUser().click(closeButton()!)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('켜지 않으면 X가 없다(닫기 버튼이 있는 확인 창)', async () => {
    await frame()
    expect(closeButton()).toBeNull()
  })

  it('X는 누르는 영역과 아이콘의 차이만큼 당겨 아이콘이 창 안쪽 선에 맞고 줄 높이를 늘리지 않는다', () => {
    const pull = 'calc((var(--size-icon-24) - var(--size-touch)) / 2)'
    expect(readCssRule(CSS, '.titleRow > button')).toContain(`margin-inline-end: ${pull}`)
    expect(readCssRule(CSS, '.titleRow > button')).toContain(`margin-block: ${pull}`)
    expect(readCssRule(CSS, '.titleRow > .title')).toContain('margin-bottom: 0')
  })
})
