import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MonthNavigation from '../src/components/MonthNavigation'

afterEach(cleanup)

const button = (name: '이전 달' | '다음 달') => screen.getByRole('button', { name })

describe('빠르게 여러 번 누르면(#772, guide 7.2)', () => {
  // 화면 전환이 앞 달을 찍는 동안에는 화면이 아직 앞 달이다. 그 사이의 누름도 버리지 않고 누른 달에서 옮긴다
  it('화면이 아직 옛 달이어도 누른 달에서 옮겨 마지막에 누른 달로 간다', () => {
    const onMove = vi.fn()
    render(<MonthNavigation month="2026-12" label="12월" first="2026-01" last="2027-06" onMove={onMove} />)

    fireEvent.click(button('다음 달'))
    fireEvent.click(button('다음 달'))
    fireEvent.click(button('이전 달'))

    expect(onMove.mock.calls).toEqual([
      ['2027-01', 1],
      ['2027-02', 1],
      ['2027-01', -1],
    ])
  })

  it('범위를 넘는 누름은 버리고, 화면이 새 달을 보이면 그 달에서 다시 센다', () => {
    const onMove = vi.fn()
    const { rerender } = render(<MonthNavigation month="2027-04" label="4월" first="2026-01" last="2027-05" onMove={onMove} />)

    fireEvent.click(button('다음 달'))
    fireEvent.click(button('다음 달'))
    rerender(<MonthNavigation month="2027-05" label="5월" first="2026-01" last="2027-05" onMove={onMove} />)
    fireEvent.click(button('이전 달'))

    expect(onMove.mock.calls).toEqual([
      ['2027-05', 1],
      ['2027-04', -1],
    ])
  })
})
