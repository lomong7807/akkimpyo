import { act, cleanup, render, screen, within } from '@testing-library/react'
import { useState, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfirmDialog from '../src/components/ConfirmDialog'
import { readCssRule } from './support/cssRule'
import { untilOpened } from './support/dialog'
import { setupUser } from './support/testClock'
import { installMatchMedia } from './support/viewport'

const CSS = 'src/components/ConfirmDialog.module.css'
const CENTER_CSS = 'src/components/CenterDialog.module.css'

let viewport: ReturnType<typeof installMatchMedia>

beforeEach(() => {
  viewport = installMatchMedia(390)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const onAction = vi.fn()
afterEach(() => onAction.mockClear())

function Sample(props: Partial<ComponentProps<typeof ConfirmDialog>>) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        묻기
      </button>
      <ConfirmDialog
        open={open}
        title="쓰던 내용을 버릴까요?"
        description="저장하지 않은 내용은 사라져요"
        closeLabel="계속 쓰기"
        actionLabel="버리기"
        onClose={() => setOpen(false)}
        onAction={onAction}
        {...props}
      />
    </>
  )
}

const opener = () => screen.getByText('묻기')
const dialog = () => screen.queryByRole<HTMLDialogElement>('dialog')
const keep = () => screen.getByRole('button', { name: '계속 쓰기' })
const discard = () => screen.getByRole('button', { name: '버리기' })
const styleOf = (element: Element) => getComputedStyle(element)

async function ask(width = 390, props: Partial<ComponentProps<typeof ConfirmDialog>> = {}) {
  viewport.resizeTo(width)
  const user = setupUser()
  render(<Sample {...props} />)
  await user.click(opener())
  return user
}

const layouts = [
  ['휴대폰 배치', 390],
  ['넓은 화면', 1280],
] as const

describe.each(layouts)('확인 창: %s', (_, width) => {
  it('묻는 말이 이름인 모달이고 설명과 두 버튼이 있다', async () => {
    await ask(width)
    expect(screen.getByRole('dialog', { name: '쓰던 내용을 버릴까요?' })).toBe(dialog())
    expect(screen.getByRole('heading', { level: 2, name: '쓰던 내용을 버릴까요?' })).toBeTruthy()
    expect(screen.getByText('저장하지 않은 내용은 사라져요')).toBeTruthy()
    expect(keep().compareDocumentPosition(discard())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('첫 초점은 물러나는 버튼이다', async () => {
    await ask(width)
    expect(document.activeElement).toBe(keep())
  })

  it('지우는 동작이 아니면(주 버튼) 첫 초점은 실행 버튼이다(00-common 5.6)', async () => {
    await ask(width, { actionKind: 'primary' })
    expect(document.activeElement).toBe(discard())
  })

  it('실행 버튼을 숨기면 물러나는 버튼만 있고, 실패 문구가 오면 초점이 물러나는 버튼이다', async () => {
    await ask(width, { actionHidden: true, failure: { message: '이미 장부를 나간 구성원이에요', focus: 'action' } })
    expect(screen.queryByRole('button', { name: '버리기' })).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('이미 장부를 나간 구성원이에요')
    expect(document.activeElement).toBe(keep())
  })

  it.each([
    ['물러나는 버튼', (user) => user.click(keep())],
    ['가림막', (user) => user.click(dialog()!)],
    ['Esc', (user) => user.keyboard('{Escape}')],
  ] as [string, (user: ReturnType<typeof setupUser>) => Promise<unknown>][])(
    '%s로 닫으면 실행하지 않고 초점이 연 버튼으로 돌아간다',
    async (_, close) => {
      const user = await ask(width)
      await untilOpened()
      await close(user)
      await act(async () => {})
      expect(document.querySelector('dialog')).toBeNull()
      expect(document.activeElement).toBe(opener())
      expect(onAction).not.toHaveBeenCalled()
    },
  )

  it('실행 버튼을 누르면 한 번 알리고 닫는 것은 화면이 한다', async () => {
    const user = await ask(width)
    await untilOpened()
    await user.click(discard())
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(dialog()?.open).toBe(true)
  })

  it('두 버튼은 같은 폭으로 한 줄이고 높이가 48px이며, 들어가지 않으면 실행 버튼이 위로 쌓인다', async () => {
    await ask(width)
    const [keepSlot, discardSlot] = [keep().parentElement!, discard().parentElement!]
    const row = styleOf(keepSlot.parentElement!)
    expect(row.display).toBe('flex')
    expect(row.flexWrap).toBe('wrap-reverse')
    expect(row.gap).toBe('var(--space-8)')
    expect(row.marginTop).toBe('var(--space-24)')
    for (const slot of [keepSlot, discardSlot]) {
      // 기본 폭은 글자 한 줄이고 반보다 좁으면 반으로 는다. 반보다 넓은 칸이 있으면 쌓인다
      expect(styleOf(slot).flex).toBe('1 1 auto')
      expect(styleOf(slot).width).toBe('max-content')
      expect(styleOf(slot).minWidth).toBe('calc(50% - var(--space-8) / 2)')
      expect(styleOf(slot).minHeight).toBe('var(--size-button)')
      expect(styleOf(slot).display).toBe('grid')
    }
  })

  // 비교 판(ConflictPanel, #398)과 같은 규칙이다. 버튼의 줄바꿈은 공통 Button이 한다(designer #472)
  it('쌓여도 창 폭보다 긴 버튼 글자는 칸을 넘지 않고 버튼 안에서 줄을 바꾼다(글자 200% 등, #472)', async () => {
    await ask(width)
    for (const slot of [keep().parentElement!, discard().parentElement!]) {
      expect(styleOf(slot).maxWidth).toBe('100%')
      expect(styleOf(slot).getPropertyValue('grid-template-columns')).toBe('minmax(0, 1fr)')
    }
    expect(styleOf(discard()).whiteSpace).not.toBe('nowrap')
  })

  it('왼쪽은 보조 버튼, 오른쪽은 위험 버튼이다', async () => {
    await ask(width)
    expect(styleOf(keep()).backgroundColor).toBe('var(--color-surface)')
    expect(styleOf(discard()).backgroundColor).toBe('var(--color-danger)')
  })

  it('설명은 본문 크기의 보조 글자색이다', async () => {
    await ask(width)
    const description = styleOf(screen.getByText('저장하지 않은 내용은 사라져요'))
    expect(description.font).toBe('var(--text-body)')
    expect(description.color).toBe('var(--color-text-secondary)')
    expect(description.margin).toBe('0px')
  })
})

describe('휴대폰 배치의 확인 창', () => {
  it('바닥 시트다. X로 닫아도 물러나는 것과 같다', async () => {
    const user = await ask()
    await untilOpened()
    expect(dialog()!.querySelector('[class*="handle"]')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(document.querySelector('dialog')).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('좌우 16px이고 버튼 아래는 시트의 8px에 4px을 더한 12px과 안전 영역이다', async () => {
    await ask()
    const body = screen.getByText('저장하지 않은 내용은 사라져요').parentElement!
    expect(styleOf(body).getPropertyValue('padding-inline')).toBe('var(--space-16)')
    expect(styleOf(body).paddingBottom).toBe('var(--space-4)')
    expect(readCssRule('src/components/BottomSheet.module.css', '.content')).toContain(
      'calc(var(--space-8) + env(safe-area-inset-bottom))',
    )
  })
})

describe('넓은 화면의 확인 창', () => {
  it('폭 480px의 가운데 창이고 가림막이 있으며 X와 손잡이가 없다', async () => {
    await ask(1280)
    const window = dialog()!.firstElementChild!
    const style = styleOf(window)
    expect(style.position).toBe('absolute')
    expect(style.inset).toBe('0px')
    expect(style.margin).toBe('auto')
    expect(style.height).toBe('fit-content')
    expect(readCssRule(CENTER_CSS, '.window')).toContain(
      'width: min(var(--width-dialog), 100% - 2 * var(--space-24))',
    )
    expect(readCssRule(CENTER_CSS, '.window')).toContain(' padding: var(--space-24)')
    expect(style.borderRadius).toBe('var(--radius-12)')
    expect(style.backgroundColor).toBe('var(--color-surface)')
    expect(style.boxShadow).toBe('var(--shadow-dialog)')
    expect(styleOf(dialog()!).backgroundColor).toBe('var(--color-scrim)')
    expect(within(dialog()!).getAllByRole('button')).toEqual([keep(), discard()])
    expect(dialog()!.querySelector('[class*="handle"]')).toBeNull()
  })

  it('제목은 제목 크기이고 설명과 8px 떨어진다', async () => {
    await ask(1280)
    const title = styleOf(screen.getByRole('heading', { level: 2 }))
    expect(title.font).toBe('var(--text-title)')
    expect(title.marginBottom).toBe('var(--space-8)')
  })

  it('낮은 화면에서는 창 안에서 스크롤한다', async () => {
    await ask(1280)
    expect(readCssRule(CENTER_CSS, '.window')).toContain('max-height: calc(100% - 2 * var(--space-24))')
    expect(styleOf(dialog()!.firstElementChild!).overflowY).toBe('auto')
  })

  it('200ms 동안 투명도와 크기(--motion-press-scale에서 1로)로 나타나고 거꾸로 사라진다. 자리는 움직이지 않는다(guide 7.3, #774)', () => {
    const rule = readCssRule(CENTER_CSS, '.window')
    expect(rule).toContain('animation: appear var(--motion-sheet-duration) var(--motion-sheet-easing)')
    expect(rule).toContain(
      'transition: opacity var(--motion-sheet-duration) var(--motion-sheet-easing), scale var(--motion-sheet-duration) var(--motion-sheet-easing)',
    )
    expect(readCssRule(CENTER_CSS, 'from')).toContain('opacity: 0')
    expect(readCssRule(CENTER_CSS, 'from')).toContain('scale: var(--motion-press-scale)')
    expect(readCssRule(CENTER_CSS, 'dialog[data-closing] > .window')).toContain('opacity: 0')
    expect(readCssRule(CENTER_CSS, 'dialog[data-closing] > .window')).toContain('scale: var(--motion-press-scale)')
    expect(rule).not.toMatch(/translate|transform/)
  })

  it('고대비 모드에서도 경계가 보이게 투명한 테두리를 둔다', () => {
    expect(readCssRule(CENTER_CSS, '.window')).toContain('outline: 1px solid transparent')
  })

  it('시트의 여백은 걸리지 않는다', async () => {
    await ask(1280)
    const body = screen.getByText('저장하지 않은 내용은 사라져요').parentElement!
    expect(styleOf(body).getPropertyValue('padding-inline')).not.toBe('var(--space-16)')
    expect(readCssRule(CSS, '.actions')).not.toContain('border')
  })
})

describe('열린 채로', () => {
  it('화면 폭이 바뀌어도 그대로 묻고 첫 초점을 다시 준다', async () => {
    await ask(390)
    await act(async () => viewport.resizeTo(1280))
    expect(dialog()?.open).toBe(true)
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull()
    expect(document.activeElement).toBe(keep())
    await act(async () => viewport.resizeTo(390))
    expect(screen.getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(document.activeElement).toBe(keep())
  })

  it.each(layouts)('닫히는 중에 다시 열리면 내용이 새로 시작한다: %s', async (_, width) => {
    viewport.resizeTo(width)
    const motion = Promise.withResolvers<void>()
    vi.spyOn(Element.prototype, 'getAnimations').mockReturnValue([{ finished: motion.promise } as unknown as Animation])
    const ask = (open: boolean) => (
      <ConfirmDialog
        open={open}
        title="쓰던 내용을 버릴까요?"
        description="저장하지 않은 내용은 사라져요"
        closeLabel="계속 쓰기"
        actionLabel="버리기"
        onClose={() => {}}
        onAction={onAction}
      />
    )
    const { rerender } = render(ask(true))
    const first = keep()
    act(() => discard().focus())
    rerender(ask(false))
    expect(dialog()?.open).toBe(true)
    rerender(ask(true))
    expect(keep()).not.toBe(first)
    expect(document.activeElement).toBe(keep())
    await act(async () => motion.resolve())
    expect(dialog()?.open).toBe(true)
  })
})

/* 처리 중과 실패(00-common 5.6, 4.3). 실행을 누르면 그 버튼에 처리 중 표시를 두고 닫히지 않는다. 실패하면 창이 남고 버튼
 * 바로 위에 문구를 보이며 실행 버튼 글자를 바꾼다(글자는 화면이 정한다). */
describe.each(layouts)('처리 중과 실패: %s', (_, width) => {
  const onClose = vi.fn()
  afterEach(() => onClose.mockClear())

  type Failure = { message: string; focus: 'action' | 'close' }

  function Working({ busy = false, failure }: { busy?: boolean; failure?: Failure }) {
    return (
      <ConfirmDialog
        open
        title="이 거래를 삭제할까요?"
        description="휴지통으로 옮겨요. 30일 안에 복원할 수 있어요."
        closeLabel="닫기"
        actionLabel={failure ? '다시 시도' : '삭제'}
        busy={busy}
        failure={failure}
        onClose={onClose}
        onAction={onAction}
      />
    )
  }

  function open(props: { busy?: boolean; failure?: Failure } = {}) {
    viewport.resizeTo(width)
    const user = setupUser()
    const rendered = render(<Working {...props} />)
    return { user, rerender: (next: typeof props) => rendered.rerender(<Working {...next} />) }
  }

  const closeButtons = () => within(dialog()!).getAllByRole('button', { name: '닫기' })
  const action = (name = '삭제') => within(dialog()!).getByRole('button', { name })
  const alert = () => within(dialog()!).queryByRole('alert')

  it('처리 중에는 실행 버튼만 도는 표시를 두고, 모든 버튼을 누를 수 없다', async () => {
    const { user } = open({ busy: true })
    await untilOpened()
    expect(action().getAttribute('aria-busy')).toBe('true')
    for (const button of closeButtons()) {
      expect(button.getAttribute('aria-busy')).toBeNull()
      expect(button.getAttribute('aria-disabled')).toBe('true')
      await user.click(button)
    }
    await user.click(action())
    expect(onClose).not.toHaveBeenCalled()
    expect(onAction).not.toHaveBeenCalled()
  })

  it.each([
    ['Esc', (user) => user.keyboard('{Escape}')],
    ['가림막', (user) => user.click(dialog()!)],
  ] as [string, (user: ReturnType<typeof setupUser>) => Promise<unknown>][])(
    '처리 중에는 %s로 닫히지 않는다',
    async (__, close) => {
      const { user } = open({ busy: true })
      await untilOpened()
      await close(user)
      await act(async () => {})
      expect(onClose).not.toHaveBeenCalled()
      expect(dialog()?.open).toBe(true)
    },
  )

  it('브라우저가 강제로 닫아도 처리 중이면 다시 연다', async () => {
    open({ busy: true })
    await untilOpened()
    await act(async () => dialog()!.close())
    expect(onClose).not.toHaveBeenCalled()
    expect(dialog()?.open).toBe(true)
  })

  it('실패하면 버튼 바로 위에 경고 아이콘과 위험색 문구를 보인다', async () => {
    open({ failure: { message: '문제가 생겨 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', focus: 'action' } })
    const message = alert()!
    expect(message.textContent).toBe('문제가 생겨 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
    expect(message.querySelector('svg')).toBeTruthy()
    expect(styleOf(message).color).toBe('var(--color-danger)')
    expect(styleOf(message).font).toBe('var(--text-secondary)')
    const slot = message.parentElement!
    expect(styleOf(slot).marginTop).toBe('var(--space-24)')
    const row = action('다시 시도').parentElement!.parentElement!
    expect(slot.nextElementSibling).toBe(row)
    expect(styleOf(row).marginTop).toBe('var(--space-8)')
    expect(screen.getByText('휴지통으로 옮겨요. 30일 안에 복원할 수 있어요.').nextElementSibling).toBe(slot)
  })

  it('실패가 없으면 문구 자리가 없고 버튼은 설명 아래 24px이다', async () => {
    open()
    expect(alert()).toBeNull()
    expect(styleOf(action().parentElement!.parentElement!).marginTop).toBe('var(--space-24)')
  })

  it('실패의 초점이 실행이면 바뀐 실행 버튼("다시 시도")으로 옮긴다', async () => {
    const { rerender } = open({ busy: true })
    act(() => closeButtons().at(-1)!.focus())
    rerender({ failure: { message: '문제가 생겨 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', focus: 'action' } })
    await act(async () => {})
    expect(document.activeElement).toBe(action('다시 시도'))
  })

  it('실패의 초점이 닫기면 "닫기"로 옮기고, 같은 문구로 또 실패해도 다시 옮긴다', async () => {
    const conflict = () => ({ message: '다른 기기에서 먼저 고쳤어요', focus: 'close' as const })
    const { rerender } = open({ busy: true })
    rerender({ failure: conflict() })
    await act(async () => {})
    const close = closeButtons().at(-1)!
    expect(document.activeElement).toBe(close)
    act(() => action('다시 시도').focus())
    rerender({ busy: true })
    rerender({ failure: conflict() })
    await act(async () => {})
    expect(document.activeElement).toBe(close)
  })

  it('다시 누르면 문구를 둔 채 처리 중이 된다', async () => {
    const failure = { message: '문제가 생겨 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', focus: 'action' as const }
    const { rerender } = open({ failure })
    rerender({ busy: true, failure })
    expect(alert()).toBeTruthy()
    expect(action('다시 시도').getAttribute('aria-busy')).toBe('true')
  })
})
