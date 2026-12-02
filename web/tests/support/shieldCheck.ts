import { act } from '@testing-library/react'
import { relative } from 'node:path'
import { expect, vi } from 'vitest'

/** 닫은 뒤의 덮개(src/components/pressGuard.ts) */
export const SHIELD = 'body > [class*="shield"]'

/** 덮개를 만든 테스트의 이름 */
const createdBy = new WeakMap<Element, string>()

let watcher: MutationObserver | undefined

function record(records: MutationRecord[]) {
  const name = expect.getState().currentTestName ?? '(테스트 밖)'
  for (const { addedNodes } of records) {
    addedNodes.forEach((node) => {
      if (node instanceof Element && node.matches(SHIELD)) createdBy.set(node, name)
    })
  }
}

/** body에 덮개가 들어오면 그때의 테스트 이름을 적어 둔다. 남은 덮개를 누가 남겼는지 알린다. */
export function watchShields() {
  watcher = new MutationObserver(record)
  watcher.observe(document.body, { childList: true })
}

/**
 * 남은 덮개를 치우고 만든 테스트의 이름을 돌려준다. 남은 것이 없으면 빈 목록이다. 치우지 않으면 다음 테스트가 그 덮개를 보고
 * 남긴 적 없는 덮개로 실패한다(#273).
 */
export function takeLeftShields(): string[] {
  if (watcher) record(watcher.takeRecords())
  const left = [...document.querySelectorAll(SHIELD)]
  left.forEach((shield) => shield.remove())
  return [...new Set(left.map((shield) => createdBy.get(shield) ?? '(알 수 없음)'))]
}

/**
 * 파일을 끝내기 전에 남은 덮개를 확인한다(8절 4). 실제로 기다리지 않는다. 가짜 시계가 켜져 있으면 다음 화면과 누름을 막는 시간만큼
 * 보내 걷고, 그래도 남으면 파일과 남긴 테스트의 이름을 담아 바로 실패한다. 진짜 시계로 남은 덮개는 기다리지 않고 실패한다.
 * 공용 시계를 쓰는 파일은 테스트마다 공용 시계가 확인한다(testClock.ts).
 */
export function failOnLeftShields() {
  if (vi.isFakeTimers() && document.querySelector(SHIELD)) {
    act(() => {
      vi.advanceTimersToNextFrame()
      vi.advanceTimersByTime(300)
    })
  }
  const names = takeLeftShields()
  if (names.length === 0) return
  const file = relative(process.cwd(), expect.getState().testPath ?? '')
  throw new Error(`덮개가 남았다(${file}): ${names.join(', ')}`)
}
