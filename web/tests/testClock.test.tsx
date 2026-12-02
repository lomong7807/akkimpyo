import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, onTestFailed, vi } from 'vitest'
import { usePressShield } from '../src/components/pressGuard'
// dialog 도우미를 불러오면 공용 시계가 켜진다(8절 1의 대상)
import './support/dialog'
import { SHIELD } from './support/shieldCheck'
import { setupUser } from './support/testClock'

/*
 * 공용 시계(tests/support/testClock.ts)의 정리. 한 테스트가 실패해도 그 뒷일이 다음 테스트로 번지지 않는다(8절 4, #273, #274).
 * 묶음마다 첫 테스트는 일부러 실패하고(it.fails), 둘째 테스트가 그 뒤를 본다. 그래서 묶음 안의 순서를 섞지 않는다.
 */

afterEach(cleanup)

function Layer({ open }: { open: boolean }) {
  usePressShield(open)
  return null
}

/** 열린 것을 닫아 덮개를 남긴다. 덮개는 누름을 막는 시간(공용 시계)이 지나면 걷힌다 */
function leaveShield() {
  render(<Layer open />).unmount()
  expect(document.querySelector(SHIELD)).not.toBeNull()
}

/** it.fails로 둔 테스트가 낸 오류. 바라던 까닭으로 실패했는지 다음 테스트가 본다 */
let errors: string[] = []

function keepErrors() {
  errors = []
  onTestFailed(({ task }) => {
    errors = (task.result?.errors ?? []).map(({ message }) => message)
  })
}

describe('테스트의 afterEach가 실패해도 공용 시계를 정리한다(#274)', { shuffle: false }, () => {
  let failAfter = false
  afterEach(() => {
    if (!failAfter) return
    failAfter = false
    throw new Error('일부러 실패한 afterEach')
  })

  it.fails('덮개를 남기고 afterEach가 실패한다', () => {
    keepErrors()
    leaveShield()
    failAfter = true
  })

  it('정리가 돌아 덮개가 걷혔고, 다음 테스트는 그 덮개 없이 시작한다', () => {
    expect(errors).toEqual(['일부러 실패한 afterEach'])
    expect(document.querySelector(SHIELD)).toBeNull()
  })
})

describe('걷히지 않는 덮개는 남긴 테스트만 실패시킨다(#273)', { shuffle: false }, () => {
  it.fails('덮개를 걷을 시계를 버린다', () => {
    keepErrors()
    leaveShield()
    vi.clearAllTimers()
  })

  it('남긴 테스트의 이름으로 실패했고, 덮개는 치워져 이 테스트로 번지지 않는다', () => {
    expect(errors).toEqual([
      '덮개가 걷히지 않았다: 걷히지 않는 덮개는 남긴 테스트만 실패시킨다(#273) > 덮개를 걷을 시계를 버린다.',
    ])
    expect(document.querySelector(SHIELD)).toBeNull()
  })
})

describe('setupUser는 누르기 사이의 기다림을 공용 시계로 보낸다(8절 1, #276)', () => {
  it('누르는 동안 공용 시계를 보낸다. 잇지 않으면 진짜 시간을 기다리거나 펌프에 맡긴다', async () => {
    const advance = vi.spyOn(vi, 'advanceTimersByTimeAsync')
    try {
      render(<button type="button">누르기</button>)
      await setupUser().click(screen.getByRole('button', { name: '누르기' }))
      expect(advance).toHaveBeenCalled()
    } finally {
      advance.mockRestore()
    }
  })
})
