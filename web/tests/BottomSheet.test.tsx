import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BottomSheet from '../src/components/BottomSheet'
import { readCssRule } from './support/cssRule'
import { untilOpened } from './support/dialog'
import { installAnimate, MOVING, REDUCED, type Started } from './support/motion'
import { holdClock, passTime, setupUser } from './support/testClock'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

const tokens = vi.hoisted(() => ({}) as Record<string, number | string>)
vi.mock(import('../src/components/motionToken'), () => ({ motionToken: ((name: string) => tokens[name]) as never }))
beforeEach(() => {
  Object.assign(tokens, MOVING)
})

const overlayRule = (selector: string) => readCssRule('src/components/Overlay.module.css', selector)
const rule = (selector: string) => readCssRule('src/components/BottomSheet.module.css', selector)

function Sample({ size }: { size?: 'fit' | 'full' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      <BottomSheet title="기준일" open={open} size={size} onClose={() => setOpen(false)}>
        <p>시트의 내용</p>
        <button type="button" onClick={() => setOpen(false)}>
          고르기
        </button>
      </BottomSheet>
    </>
  )
}

const dialog = () => screen.queryByRole<HTMLDialogElement>('dialog')
const opener = () => screen.getByText('열기')

async function openSheet(size?: 'fit' | 'full') {
  const user = setupUser()
  render(<Sample size={size} />)
  await user.click(opener())
  return user
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('여는 것', () => {
  it('열기 전에는 아무것도 그리지 않는다', () => {
    render(<Sample />)
    expect(document.querySelector('dialog')).toBeNull()
    expect(screen.queryByText('시트의 내용')).toBeNull()
  })

  it('제목이 이름인 모달 대화 상자로 연다', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    await openSheet()
    const opened = screen.getByRole('dialog', { name: '기준일' })
    expect(opened.getAttribute('aria-modal')).toBe('true')
    expect(showModal.mock.contexts).toEqual([opened])
    expect(screen.getByRole('heading', { name: '기준일' })).toBeTruthy()
    expect(screen.getByText('시트의 내용')).toBeTruthy()
  })

  it('두 번 그리는 개발 모드에서도 열린 채로 있다', async () => {
    const user = setupUser()
    render(
      <StrictMode>
        <Sample />
      </StrictMode>,
    )
    await user.click(opener())
    await act(async () => {})
    expect(dialog()?.open).toBe(true)
  })
})

describe('닫는 것', () => {
  it.each([
    ['X', async (user) => user.click(screen.getByRole('button', { name: '닫기' }))],
    ['가림막', async (user) => user.click(dialog()!)],
    ['Esc', async (user) => user.keyboard('{Escape}')],
    ['안의 동작', async (user) => user.click(screen.getByRole('button', { name: '고르기' }))],
    // 브라우저가 cancel을 막지 못하게 하고 닫는 경우(사용자 동작 없이 Esc를 두 번 누른 때)
    ['브라우저', async () => act(async () => dialog()!.close())],
  ] as [string, (user: ReturnType<typeof setupUser>) => Promise<unknown>][])(
    '%s로 닫으면 사라지고 초점이 연 버튼으로 돌아간다',
    async (_, close) => {
      const user = await openSheet()
      await untilOpened()
      await close(user)
      await act(async () => {})
      expect(document.querySelector('dialog')).toBeNull()
      expect(document.activeElement).toBe(opener())
    },
  )

  it('닫은 뒤 다시 열 수 있다', async () => {
    const user = await openSheet()
    await user.keyboard('{Escape}')
    await user.click(opener())
    expect(dialog()?.open).toBe(true)
  })

  it('시트 안을 눌러서는 닫히지 않는다', async () => {
    const user = await openSheet()
    await untilOpened()
    await user.click(screen.getByText('시트의 내용'))
    await user.click(screen.getByRole('heading', { name: '기준일' }))
    expect(dialog()?.open).toBe(true)
  })

  it('안에서 눌러 밖에서 떼거나 밖에서 눌러 안에서 떼면 닫히지 않는다', async () => {
    await openSheet()
    await untilOpened()
    const inside = screen.getByText('시트의 내용')
    fireEvent.pointerDown(inside)
    fireEvent.click(dialog()!)
    await act(async () => {})
    expect(dialog()?.open).toBe(true)
    fireEvent.pointerDown(dialog()!)
    fireEvent.click(inside)
    await act(async () => {})
    expect(dialog()?.open).toBe(true)
  })

  it('열린 채 화면에서 빠져도 초점이 연 버튼으로 돌아간다', async () => {
    const user = setupUser()
    function Leaving() {
      const [left, setLeft] = useState(false)
      return (
        <>
          <button type="button">밖의 버튼</button>
          {!left && (
            <BottomSheet title="기준일" open onClose={() => {}}>
              <button type="button" onClick={() => setLeft(true)}>
                떠나기
              </button>
            </BottomSheet>
          )}
        </>
      )
    }
    const { rerender } = render(<button type="button">밖의 버튼</button>)
    await user.click(screen.getByText('밖의 버튼'))
    rerender(<Leaving />)
    await untilOpened()
    await user.click(screen.getByRole('button', { name: '떠나기' }))
    expect(document.querySelector('dialog')).toBeNull()
  })
})

describe('닫히는 움직임', () => {
  /** 움직임이 끝나기를 기다리는 동안을 만든다. */
  function holdAnimation() {
    const finished = Promise.withResolvers<void>()
    vi.spyOn(Element.prototype, 'getAnimations').mockReturnValue([{ finished: finished.promise } as unknown as Animation])
    return async () => {
      await act(async () => finished.resolve())
    }
  }

  it('내려가는 동안 남아 있다가 끝나면 사라진다', async () => {
    const user = await openSheet()
    const finish = holdAnimation()
    await user.keyboard('{Escape}')
    expect(screen.getByText('시트의 내용')).toBeTruthy()
    await finish()
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener())
  })

  it('내려가는 동안 가림막이 걷히고 시트를 누를 수 없다', async () => {
    const user = await openSheet()
    expect(getComputedStyle(dialog()!).backgroundColor).toBe('var(--color-scrim)')
    const sheet = screen.getByText('시트의 내용').closest('dialog')!.firstElementChild!
    const finish = holdAnimation()
    await user.keyboard('{Escape}')
    expect(getComputedStyle(dialog()!).backgroundColor).not.toBe('var(--color-scrim)')
    expect(getComputedStyle(sheet).pointerEvents).toBe('none')
    expect(getComputedStyle(sheet).translate).toBe('0 100%')
    await finish()
  })

  it('움직임이 끊겨도 사라진다', async () => {
    const user = await openSheet()
    vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(() => [
      { finished: Promise.reject(new DOMException('끊김', 'AbortError')) } as unknown as Animation,
    ])
    await user.keyboard('{Escape}')
    await act(async () => {})
    expect(document.querySelector('dialog')).toBeNull()
  })

  it('내려가는 동안 다시 열면 열린 채로 남는다', async () => {
    const finish = holdAnimation()
    const { rerender } = render(
      <BottomSheet title="기준일" open onClose={() => {}}>
        내용
      </BottomSheet>,
    )
    const opened = dialog()
    rerender(
      <BottomSheet title="기준일" open={false} onClose={() => {}}>
        내용
      </BottomSheet>,
    )
    rerender(
      <BottomSheet title="기준일" open onClose={() => {}}>
        내용
      </BottomSheet>,
    )
    await finish()
    expect(dialog()).toBe(opened)
    expect(dialog()?.open).toBe(true)
  })
})

it('다시 열었다 닫으면 앞의 움직임이 아니라 새 움직임이 끝날 때 사라진다', async () => {
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  const motion = vi.spyOn(Element.prototype, 'getAnimations')
  for (const { promise } of [first, second]) {
    motion.mockReturnValueOnce([{ finished: promise } as unknown as Animation])
  }
  const sheet = (open: boolean) => (
    <BottomSheet title="기준일" open={open} onClose={() => {}}>
      내용
    </BottomSheet>
  )
  const { rerender } = render(sheet(true))
  rerender(sheet(false))
  rerender(sheet(true))
  rerender(sheet(false))
  await act(async () => first.resolve())
  expect(dialog()).toBeTruthy()
  await act(async () => second.resolve())
  expect(document.querySelector('dialog')).toBeNull()
})

describe('아래로 끌기', () => {
  const HEIGHT = 400
  const head = () => screen.getByRole('heading', { name: '기준일' }).closest('[class*="head"]')!
  const sheet = () => dialog()!.firstElementChild as HTMLElement
  const dragged = () => sheet().style.getPropertyValue('--drag')
  const at = (keyframe: Keyframe | undefined) => keyframe?.translate
  const pointer = { pointerId: 1, isPrimary: true, button: 0 }
  let started: Started[]

  beforeEach(() => {
    started = installAnimate()
  })

  /** 시트를 열고 시계를 멈춘다. 놓은 속도는 끄는 사이에 passTime으로 흘린 시간으로 정한다 */
  async function openTallSheet() {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(HEIGHT)
    await openSheet()
    holdClock()
  }

  /** 100에서 잡고 `every`ms마다 `path`의 거리로 옮긴다 */
  async function drag(from: Element, path: number[], { every = 20, ...init }: PointerEventInit & { every?: number } = {}) {
    fireEvent.pointerDown(from, { ...pointer, ...init, clientY: 100 })
    for (const distance of path) {
      await passTime(every)
      fireEvent.pointerMove(from, { ...pointer, ...init, clientY: 100 + distance })
    }
  }

  /** `after`ms 뒤 `distance`에서 놓는다. 기본은 멈췄다가 놓기(속도 0)다 */
  async function release(from: Element, distance: number, { after = 200, ...init }: PointerEventInit & { after?: number } = {}) {
    await passTime(after)
    await act(async () => {
      fireEvent.pointerUp(from, { ...pointer, ...init, clientY: 100 + distance })
    })
  }

  it('손가락을 따라 내려온다. 위로 끌면 저항이 생겨 --motion-shift(24px)보다 덜 올라가고 아래 틈은 바탕이 메운다', async () => {
    await openTallSheet()
    await drag(head(), [60])
    expect(dragged()).toBe('60px')
    fireEvent.pointerMove(head(), { ...pointer, clientY: 100 - 500 })
    expect(parseFloat(dragged())).toBeLessThan(0)
    expect(parseFloat(dragged())).toBeGreaterThan(-24)
    // 위로 튕기며 놓아도 놓은 자리보다 위로 가지 않고 곧장 돌아온다(#797)
    await release(head(), -500, { after: 0 })
    const ys = started[0].keyframes.map((keyframe) => parseFloat(String(at(keyframe)).split(' ')[1]))
    expect(Math.min(...ys)).toBe(ys[0])
    expect(rule('.sheet::after')).toContain('bottom: calc(-1 * var(--motion-shift))')
    expect(rule('.sheet::after')).toContain('background-color: inherit')
    // 내용을 가리지 않게 면의 내용 밑에 깐다
    expect(rule('.sheet::after')).toContain('z-index: -1')
  })

  it('높이의 0.3(--motion-sheet-dismiss-distance)을 넘겨 놓으면 놓은 자리에서 이어 내려가 닫힌다', async () => {
    await openTallSheet()
    await drag(head(), [60, 121])
    await release(head(), 121)
    expect(started).toHaveLength(1)
    const [motion] = started
    expect(motion.element).toBe(sheet())
    expect(at(motion.keyframes[0])).toBe('0 121px')
    expect(at(motion.keyframes.at(-1))).toBe(`0 ${HEIGHT}px`)
    expect(motion.options.duration).toBeGreaterThan(250)
    // 다 내려갈 때까지 남아 있다
    expect(dialog()!.hasAttribute('data-closing')).toBe(true)
    await motion.finish()
    await act(async () => {})
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener())
  })

  it('0.3까지 끌고 놓으면 제자리로 돌아온다. 돌아오는 동안은 CSS 움직임이 끼지 않는다', async () => {
    await openTallSheet()
    await drag(head(), [HEIGHT * 0.3])
    await release(head(), HEIGHT * 0.3)
    expect(dialog()?.open).toBe(true)
    expect(dialog()!.hasAttribute('data-closing')).toBe(false)
    const [motion] = started
    expect(at(motion.keyframes[0])).toBe('0 120px')
    expect(at(motion.keyframes.at(-1))).toBe('0 0px')
    expect(sheet().hasAttribute('data-dragging')).toBe(true)
    expect(rule('.sheet[data-dragging]')).toContain('transition: none')
    await motion.finish()
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
    expect(dragged()).toBe('0px')
    // 놓은 뒤의 움직임은 끌기가 아니다
    fireEvent.pointerMove(head(), { pointerId: 1, isPrimary: true, clientY: 400 })
    expect(dragged()).toBe('0px')
  })

  it('짧게 끌어도 아래로 --motion-sheet-dismiss-velocity(500px/s)보다 빠르게 놓으면 닫힌다', async () => {
    await openTallSheet()
    // 40ms에 40px, 1000px/s
    await drag(head(), [20, 40])
    await release(head(), 40, { after: 0 })
    expect(dialog()!.hasAttribute('data-closing')).toBe(true)
    expect(at(started[0].keyframes.at(-1))).toBe(`0 ${HEIGHT}px`)
  })

  it('천천히 짧게 끌고 놓으면 돌아온다', async () => {
    await openTallSheet()
    // 400ms에 40px, 100px/s
    await drag(head(), [10, 20, 30, 40], { every: 100 })
    await release(head(), 40, { after: 0 })
    expect(dialog()!.hasAttribute('data-closing')).toBe(false)
    expect(at(started[0].keyframes.at(-1))).toBe('0 0px')
  })

  it('거리를 넘겨 끌었어도 위로 빠르게 튕기며 놓으면 돌아온다', async () => {
    await openTallSheet()
    await drag(head(), [250])
    await passTime(200)
    fireEvent.pointerMove(head(), { ...pointer, clientY: 100 + 230 })
    await passTime(20)
    fireEvent.pointerMove(head(), { ...pointer, clientY: 100 + 200 })
    await release(head(), 200, { after: 0 })
    expect(dialog()!.hasAttribute('data-closing')).toBe(false)
    expect(at(started.at(-1)!.keyframes.at(-1))).toBe('0 0px')
  })

  it('움직임 줄이기에서도 손가락을 따라오고, 놓으면 바로 제자리에 오거나 닫힌다(7.6)', async () => {
    Object.assign(tokens, REDUCED)
    await openTallSheet()
    await drag(head(), [60])
    expect(dragged()).toBe('60px')
    await release(head(), 60)
    expect(started).toHaveLength(0)
    expect(dragged()).toBe('0px')
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
    await drag(head(), [200])
    await release(head(), 200)
    expect(started).toHaveLength(0)
    await act(async () => {})
    expect(document.querySelector('dialog')).toBeNull()
  })

  it('돌아오는 중에 다시 잡으면 그 자리에서 멈추고 이어 끈다(7.2)', async () => {
    await openTallSheet()
    await drag(head(), [100])
    await release(head(), 100)
    const [motion] = started
    const middle = Math.floor((motion.keyframes.length - 1) / 2)
    motion.currentTime = ((motion.options.duration as number) * middle) / (motion.keyframes.length - 1)
    // 키프레임은 '0 Ypx'다
    const there = parseFloat(String(at(motion.keyframes[middle])).split(' ')[1])
    expect(there).toBeGreaterThan(0)
    expect(there).toBeLessThan(100)
    fireEvent.pointerDown(head(), { ...pointer, clientY: 300 })
    expect(motion.playState).toBe('idle')
    expect(sheet().hasAttribute('data-dragging')).toBe(true)
    expect(parseFloat(dragged())).toBeCloseTo(there)
    fireEvent.pointerMove(head(), { ...pointer, clientY: 320 })
    expect(parseFloat(dragged())).toBeCloseTo(there + 20)
  })

  it('끌다가 끊기면 제자리로 돌아온다', async () => {
    await openTallSheet()
    await drag(head(), [300])
    fireEvent.pointerCancel(head(), { pointerId: 1, isPrimary: true })
    expect(dialog()?.open).toBe(true)
    expect(at(started[0].keyframes.at(-1))).toBe('0 0px')
    await started[0].finish()
    expect(dragged()).toBe('0px')
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
  })

  it('닫기를 받는 쪽이 막으면(처리 중) 닫히지 않고 제자리로 돌아온다', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(HEIGHT)
    render(
      <BottomSheet title="기준일" open closeDisabled onClose={() => {}}>
        <p>시트의 내용</p>
      </BottomSheet>,
    )
    holdClock()
    await drag(head(), [300])
    await release(head(), 300)
    expect(dialog()!.hasAttribute('data-closing')).toBe(false)
    expect(at(started.at(-1)!.keyframes.at(-1))).toBe('0 0px')
    expect(started.filter((motion) => motion.playState === 'running')).toHaveLength(1)
  })

  it('손가락이 머리 밖으로 나가도 이어지게 포인터를 붙든다', async () => {
    const capture = vi.spyOn(Element.prototype, 'setPointerCapture')
    await openTallSheet()
    await drag(head(), [10])
    expect(capture.mock.contexts).toEqual([head()])
    expect(capture.mock.calls).toEqual([[1]])
  })

  it('끄는 동안 닿은 두 번째 손가락은 보지 않는다', async () => {
    await openTallSheet()
    await drag(head(), [60])
    const second = { pointerId: 2, isPrimary: false, button: 0, clientY: 400 }
    fireEvent.pointerDown(head(), second)
    fireEvent.pointerMove(head(), second)
    fireEvent.pointerUp(head(), second)
    expect(dragged()).toBe('60px')
    fireEvent.pointerMove(head(), { pointerId: 1, isPrimary: true, clientY: 170 })
    expect(dragged()).toBe('70px')
    expect(sheet().hasAttribute('data-dragging')).toBe(true)
  })

  it.each([
    ['두 번째 손가락', { isPrimary: false }],
    ['마우스 오른쪽 버튼', { button: 2 }],
  ])('%s으로는 끌지 않는다', async (_, init) => {
    await openTallSheet()
    await drag(head(), [300], init)
    expect(dragged()).toBe('')
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
  })

  it('닫기 버튼에서 시작한 끌기는 받지 않는다', async () => {
    await openTallSheet()
    await drag(screen.getByRole('button', { name: '닫기' }), [300])
    expect(dragged()).toBe('')
  })

  it('머리에서는 브라우저의 스크롤과 글자 선택이 시작되지 않는다', () => {
    expect(rule('.head')).toContain('touch-action: none')
    expect(rule('.head')).toContain('user-select: none')
  })

  describe('내용에서 끌기(내용이 맨 위일 때만)', () => {
    const touch = { pointerType: 'touch' }

    /** 브라우저가 스크롤을 시작할지 묻는 touchmove. 막았는지 돌려준다 */
    function touchMove(y: number) {
      const event = new Event('touchmove', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: [{ clientY: y }] })
      screen.getByText('시트의 내용').dispatchEvent(event)
      return event.defaultPrevented
    }

    it('내용이 맨 위일 때 손가락으로 아래로 끌면 시트가 끌리고 스크롤을 막는다. 잡힌 자리부터 따라온다', async () => {
      await openTallSheet()
      await drag(screen.getByText('시트의 내용'), [10, 70], touch)
      expect(dragged()).toBe('60px')
      expect(touchMove(180)).toBe(true)
      await release(screen.getByText('시트의 내용'), 200, touch)
      expect(dialog()!.hasAttribute('data-closing')).toBe(true)
    })

    it('touchmove가 먼저 와도 아래로면 시트가 잡는다', async () => {
      await openTallSheet()
      fireEvent.pointerDown(screen.getByText('시트의 내용'), { ...pointer, ...touch, clientY: 100 })
      expect(touchMove(112)).toBe(true)
      expect(dragged()).toBe('0px')
      fireEvent.pointerMove(screen.getByText('시트의 내용'), { ...pointer, ...touch, clientY: 150 })
      expect(dragged()).toBe('38px')
    })

    it('위로 끌면 내용이 스크롤되고, 이어서 아래로 끌어도 시트는 끌리지 않는다', async () => {
      await openTallSheet()
      await drag(screen.getByText('시트의 내용'), [-10, 50], touch)
      expect(dragged()).toBe('')
      expect(touchMove(150)).toBe(false)
    })

    it('내용이 스크롤돼 있으면 아래로 끌어도 내용이 스크롤된다', async () => {
      await openTallSheet()
      Object.defineProperty(screen.getByText('시트의 내용').parentElement!, 'scrollTop', { value: 40, configurable: true })
      await drag(screen.getByText('시트의 내용'), [10, 60], touch)
      expect(dragged()).toBe('')
      expect(touchMove(170)).toBe(false)
    })

    it('마우스로는 내용을 끌지 않는다(머리만)', async () => {
      await openTallSheet()
      await drag(screen.getByText('시트의 내용'), [10, 300], { pointerType: 'mouse' })
      expect(dragged()).toBe('')
      await release(screen.getByText('시트의 내용'), 300, { pointerType: 'mouse' })
      expect(dialog()?.open).toBe(true)
    })
  })
})

describe('모양', () => {
  it('고대비 모드에서도 경계가 보이게 투명한 테두리를 둔다', () => {
    expect(rule('.sheet')).toContain('outline: 1px solid transparent')
  })

  it('아래에 붙은 면이고 위쪽 두 모서리만 12px이며 높이는 화면의 90%까지다', async () => {
    await openSheet()
    const style = getComputedStyle(dialog()!.firstElementChild!)
    expect(style.position).toBe('absolute')
    expect(style.bottom).toBe('0px')
    expect(style.maxHeight).toBe('90%')
    expect(style.backgroundColor).toBe('var(--color-surface)')
    expect(style.borderRadius).toBe('var(--radius-12) var(--radius-12) 0 0')
    expect(style.boxShadow).toBe('var(--shadow-sheet)')
  })

  it('맨 위 가운데에 36x4px 손잡이, 머리의 왼쪽에 제목, 오른쪽에 닫기가 있다', async () => {
    await openSheet()
    const handle = getComputedStyle(dialog()!.querySelector('[class*="handle"]')!)
    expect(handle.width).toBe('var(--size-sheet-handle)')
    expect(handle.height).toBe('var(--space-4)')
    expect(handle.borderRadius).toBe('var(--radius-full)')
    expect(handle.backgroundColor).toBe('var(--color-border-strong)')
    expect(dialog()!.querySelector('[class*="handle"]')!.getAttribute('aria-hidden')).toBe('true')
    const title = screen.getByRole('heading', { name: '기준일' })
    expect(getComputedStyle(title).font).toBe('var(--text-title)')
    expect(title.compareDocumentPosition(screen.getByRole('button', { name: '닫기' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('제목은 16px 선에서 시작하고 닫기 버튼은 오른쪽 4px에 있다', () => {
    expect(rule('.titleRow')).toContain('padding: var(--space-4) var(--space-4) 0 var(--space-16)')
  })

  it('내용이 넘치면 시트 안에서 스크롤하고 아래 안전 영역을 띄운다', async () => {
    await openSheet()
    const content = getComputedStyle(screen.getByText('시트의 내용').parentElement!)
    expect(content.overflowY).toBe('auto')
    expect(content.overscrollBehavior).toBe('contain')
    expect(rule('.content')).toContain('env(safe-area-inset-bottom)')
  })

  it('가림막이 화면을 덮고 뒤 화면은 스크롤되지 않는다', async () => {
    await openSheet()
    expect(overlayRule('.overlay')).toContain('inset: 0')
    expect(overlayRule('.scrim:not([data-closing])')).toContain('background-color: var(--color-scrim)')
    expect(overlayRule(':root:has(.overlay[open])')).toContain('overflow: hidden')
  })

  it('스크롤 막대가 자리를 차지하던 화면이면 그 자리를 남긴다', async () => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(window.innerWidth - 15)
    const user = await openSheet()
    expect(dialog()!.hasAttribute('data-scrollbar')).toBe(true)
    expect(overlayRule(':root:has(.overlay[data-scrollbar])')).toContain('scrollbar-gutter: stable')
    await user.keyboard('{Escape}')
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(window.innerWidth)
    await user.click(opener())
    expect(dialog()!.hasAttribute('data-scrollbar')).toBe(false)
  })

  it('아래에서 200ms 동안 올라오고 같은 값으로 내려간다', async () => {
    await openSheet()
    expect(rule('.sheet')).toContain('animation: rise var(--motion-sheet-duration) var(--motion-sheet-easing)')
    expect(rule('.sheet')).toContain('transition: translate var(--motion-sheet-duration) var(--motion-sheet-easing)')
    expect(rule('from')).toContain('translate: 0 100%')
  })
})

describe('긴 글을 읽는 시트(size="full", A-03 (6) 보기)', () => {
  const sheet = () => dialog()!.firstElementChild as HTMLElement
  const head = () => screen.getByRole('heading', { name: '기준일' }).closest('[class*="head"]')!

  afterEach(() => {
    resetViewport()
    vi.unstubAllGlobals()
  })

  function dragDown(distance: number) {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400)
    const pointer = { pointerId: 1, isPrimary: true, button: 0 }
    fireEvent.pointerDown(head(), { ...pointer, clientY: 100 })
    fireEvent.pointerMove(head(), { ...pointer, clientY: 100 + distance })
    return act(async () => {
      fireEvent.pointerUp(head(), { ...pointer, clientY: 100 + distance })
    })
  }

  it('휴대폰 배치는 아래에서 올라와 화면 전체를 덮고 모서리가 없으며 위 안전 영역을 띄운다', async () => {
    setViewportWidth(390)
    await openSheet('full')
    const style = getComputedStyle(sheet())
    expect([style.top, style.bottom]).toEqual(['0px', '0px'])
    expect(style.maxHeight).toBe('none')
    expect(style.borderRadius).toBe('0px')
    expect(rule('.full')).toContain('padding-top: env(safe-area-inset-top)')
    expect(getComputedStyle(screen.getByText('시트의 내용').parentElement!).paddingInline).toBe('var(--space-16)')
  })

  it('넓은 화면은 폭 640px·높이 80%의 가운데 창이고 손잡이 없이 나타나고 사라진다', async () => {
    setViewportWidth(1280)
    await openSheet('full')
    const style = getComputedStyle(sheet())
    expect(style.height).toBe('80%')
    expect(style.margin).toBe('auto')
    expect(style.borderRadius).toBe('var(--radius-12)')
    expect(style.boxShadow).toBe('var(--shadow-dialog)')
    expect(style.animationName).toMatch(/appear/)
    expect(rule('.sheet.full')).toContain('width: min(var(--width-content-narrow), 100% - 2 * var(--space-24))')
    expect(rule('dialog[data-closing] > .full')).toContain('opacity: 0')
    // 가운데 창(CenterDialog)과 같이 --motion-press-scale에서 1로 커지며 나타나고 거꾸로 사라진다(#774)
    expect(rule('.sheet.full')).toContain(
      'transition: opacity var(--motion-sheet-duration) var(--motion-sheet-easing), scale var(--motion-sheet-duration) var(--motion-sheet-easing)',
    )
    expect(rule('dialog[data-closing] > .full')).toContain('scale: var(--motion-press-scale)')
    // 끌리지 않으니 아래로 이어 둔 바탕도 없다
    expect(rule('.sheet.full::after')).toContain('display: none')
    expect(getComputedStyle(dialog()!.querySelector('[class*="handle"]')!).display).toBe('none')
    expect(getComputedStyle(screen.getByText('시트의 내용').parentElement!).paddingInline).toBe('var(--space-24)')
  })

  it('휴대폰 배치에서는 끌어내려 닫는다', async () => {
    installMatchMedia(390)
    await openSheet('full')
    await dragDown(300)
    expect(dialog()?.hasAttribute('data-closing') ?? true).toBe(true)
  })

  it('넓은 화면의 가운데 창은 끌어 닫지 않는다', async () => {
    installMatchMedia(1280)
    await openSheet('full')
    await dragDown(300)
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
    expect(dialog()!.hasAttribute('data-closing')).toBe(false)
    const touch = { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch' }
    fireEvent.pointerDown(screen.getByText('시트의 내용'), { ...touch, clientY: 100 })
    fireEvent.pointerMove(screen.getByText('시트의 내용'), { ...touch, clientY: 400 })
    expect(sheet().hasAttribute('data-dragging')).toBe(false)
  })

  it('크기를 주지 않으면 내용만큼이다', async () => {
    await openSheet()
    expect(sheet().className).not.toContain('full')
  })
})
