import { act, cleanup, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FoldingItems from '../src/components/FoldingItems'
import { readCssRule } from './support/cssRule'
import { installAnimate, MOVING, REDUCED, type Started } from './support/motion'

/*
 * 목록 항목이 들어오고 빠지는 움직임(guide 7.3 "저장 뒤 새 줄"·"줄 삭제", 7.6, 7.7, #773). 내역의 날짜 카드와 거래 줄이 쓴다.
 */

const tokens = vi.hoisted(() => ({}) as Record<string, number | string>)
vi.mock(import('../src/components/motionToken'), () => ({ motionToken: ((name: string) => tokens[name]) as never }))

const CSS = 'src/components/FoldingItems.module.css'
let started: Started[]

beforeEach(() => {
  Object.assign(tokens, MOVING)
  started = installAnimate()
})

afterEach(() => {
  cleanup()
})

function Rows({ names, still }: { names: string[]; still?: boolean }) {
  return (
    <StrictMode>
      <ul role="list" aria-label="줄">
        <FoldingItems items={names} keyOf={(name) => name} as="li" still={still}>
          {(name) => <a href={`/${name}`}>{name}</a>}
        </FoldingItems>
      </ul>
    </StrictMode>
  )
}

/** 처음 그리고, 그린 뒤 받는 움직임 조각(foldMotion)이 올 때까지 기다린다 */
async function renderRows(names: string[]) {
  const view = render(<Rows names={names} />)
  await act(() => vi.dynamicImportSettled())
  return view
}

const links = () => within(screen.getByRole('list', { name: '줄' })).queryAllByRole('link').map((link) => link.textContent)
const itemOf = (name: string) => screen.getByText(name).closest('li')!
const OPEN = { gridTemplateRows: '1fr', opacity: 1 }
const CLOSED = { gridTemplateRows: '0fr', opacity: 0 }

describe('들어오고 빠지는 항목(guide 7.3)', () => {
  it('처음 받은 항목은 움직이지 않는다(차례로 나타나지 않는다, 7.5)', async () => {
    await renderRows(['가', '나', '다'])
    expect(links()).toEqual(['가', '나', '다'])
    expect(started).toHaveLength(0)
  })

  it('새 항목은 제자리에 높이 0에서 펴지며 들어온다(slow, enter). 아래 항목은 그만큼 밀린다', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가', '새', '나']} />)
    expect(links()).toEqual(['가', '새', '나'])
    expect(started).toHaveLength(1)
    const [motion] = started
    expect(motion.element).toBe(itemOf('새'))
    expect(motion.keyframes).toEqual([CLOSED, OPEN])
    expect(motion.options).toMatchObject({ duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
    // 움직이는 동안만 넘친 것을 자른다
    expect(itemOf('새').hasAttribute('data-folding')).toBe(true)
    await motion.finish()
    expect(itemOf('새').hasAttribute('data-folding')).toBe(false)
    expect(motion.playState).toBe('idle')
  })

  it('빠진 항목은 흐려지며 접히고(slow, exit) 끝나면 없어진다. 접히는 동안 제자리에 남되 누를 수 없고 화면 읽기에 없다', async () => {
    const { rerender } = await renderRows(['가', '나', '다'])
    rerender(<Rows names={['가', '다']} />)
    expect(links()).toEqual(['가', '다'])
    const leaving = itemOf('나')
    expect(leaving.previousElementSibling).toBe(itemOf('가'))
    expect(leaving.hasAttribute('inert')).toBe(true)
    expect(leaving.getAttribute('aria-hidden')).toBe('true')
    const [motion] = started
    expect(motion.element).toBe(leaving)
    expect(motion.keyframes).toEqual([OPEN, CLOSED])
    expect(motion.options).toMatchObject({ duration: 280, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'both' })
    await motion.finish()
    expect(screen.queryByText('나')).toBeNull()
  })

  it('접히는 동안 다시 들어오면(되돌리기) 그 자리에서 되돌아 펴진다(7.2)', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가']} />)
    rerender(<Rows names={['가', '나']} />)
    expect(links()).toEqual(['가', '나'])
    expect(started).toHaveLength(1)
    expect(started[0].reversed).toBe(true)
    await started[0].finish()
    expect(links()).toEqual(['가', '나'])
    expect(itemOf('나').hasAttribute('data-folding')).toBe(false)
  })

  it('다 접힌 뒤 다시 들어오면 새 항목처럼 펴진다', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가']} />)
    await started[0].finish()
    rerender(<Rows names={['가', '나']} />)
    expect(links()).toEqual(['가', '나'])
    expect(started.at(-1)!.keyframes).toEqual([CLOSED, OPEN])
  })

  it('다 접힌 바로 그 렌더에 다시 들어오면 끝난 접힘(0fr을 붙든 움직임)을 떼고 새로 펴진다. 높이 0으로 남지 않는다', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가']} />)
    const [collapse] = started
    // 접힘이 끝나 빼려는 것과 같은 렌더에 같은 항목이 돌아온다(보낸 줄의 서버 줄이 그때 온 경우)
    await collapse.finish(() => rerender(<Rows names={['가', '나']} />))
    expect(links()).toEqual(['가', '나'])
    expect(started).toHaveLength(2)
    expect(started[1].element).toBe(collapse.element)
    expect(started[1].keyframes).toEqual([CLOSED, OPEN])
    expect(collapse.playState).toBe('idle')
  })

  it('쓰는 쪽이 still을 켠 렌더에서 새로 온 항목은 펴지지 않고 바로 놓이고 빠진 항목은 바로 없어진다(다음 쪽 받기, 7.5, #793)', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가', '나', '다', '라']} still />)
    expect(links()).toEqual(['가', '나', '다', '라'])
    expect(itemOf('다').hasAttribute('data-folding')).toBe(false)
    rerender(<Rows names={['가', '다', '라']} still />)
    expect(screen.queryByText('나')).toBeNull()
    expect(started).toHaveLength(0)
    // 켠 렌더에만 그렇다. 끈 다음 렌더에 새로 온 항목은 다시 펴진다
    rerender(<Rows names={['가', '다', '라', '마']} />)
    expect(started.map(({ element }) => element)).toEqual([itemOf('마')])
  })

  it('still을 켠 렌더에도 이미 펴지거나 접히던 항목은 하던 것을 이어 간다', async () => {
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가', '새']} />)
    const [leaving, entering] = started
    expect([leaving.element, entering.element]).toEqual([itemOf('나'), itemOf('새')])
    rerender(<Rows names={['가', '새', '다']} still />)
    expect(started).toHaveLength(2)
    expect(itemOf('나').hasAttribute('inert')).toBe(true)
    expect(itemOf('새').hasAttribute('data-folding')).toBe(true)
    await leaving.finish()
    await entering.finish()
    expect(links()).toEqual(['가', '새', '다'])
    expect(screen.queryByText('나')).toBeNull()
    expect(itemOf('새').hasAttribute('data-folding')).toBe(false)
  })

  it('움직임 줄이기(시간 토큰 0)면 바로 들어오고 바로 없어진다(7.6)', async () => {
    Object.assign(tokens, REDUCED)
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가', '새', '나']} />)
    expect(links()).toEqual(['가', '새', '나'])
    rerender(<Rows names={['가', '새']} />)
    expect(screen.queryByText('나')).toBeNull()
    expect(started).toHaveLength(0)
    expect(itemOf('새').hasAttribute('data-folding')).toBe(false)
  })

  it('브라우저가 Web Animations를 모르거나 토큰을 읽지 못하면 움직이지 않고 바로 바뀐다', async () => {
    delete (Element.prototype as Partial<Element>).animate
    const { rerender } = await renderRows(['가', '나'])
    rerender(<Rows names={['가']} />)
    expect(screen.queryByText('나')).toBeNull()
    started = installAnimate()
    delete tokens['--motion-slow']
    rerender(<Rows names={['가', '새']} />)
    expect(links()).toEqual(['가', '새'])
    expect(started).toHaveLength(0)
  })

  it('움직이는 조각(foldMotion)은 첫 화면 JS 밖이라 처음 그린 뒤 받는다. 오기 전에 바뀐 항목은 바로 바뀐다', async () => {
    vi.resetModules()
    const { default: Fresh } = await import('../src/components/FoldingItems')
    const list = (names: string[]) => (
      <ul role="list" aria-label="줄">
        <Fresh items={names} keyOf={(name) => name} as="li">
          {(name) => <a href={`/${name}`}>{name}</a>}
        </Fresh>
      </ul>
    )
    const { rerender } = render(list(['가', '나']))
    rerender(list(['가', '새']))
    expect(links()).toEqual(['가', '새'])
    expect(started).toHaveLength(0)
    await act(() => vi.dynamicImportSettled())
    rerender(list(['가']))
    expect(started).toHaveLength(1)
  })

  it('높이는 grid-template-rows로 펴고 접는다(7.7). 멈춰 있을 때는 자르지 않아 초점 테두리와 그림자가 그대로다', () => {
    expect(readCssRule(CSS, '.fold')).toContain('grid-template-rows: 1fr')
    expect(readCssRule(CSS, '.content')).toContain('min-height: 0')
    expect(readCssRule(CSS, '.fold')).not.toContain('overflow')
    expect(readCssRule(CSS, '.fold[data-folding]')).toContain('overflow: clip')
  })
})
