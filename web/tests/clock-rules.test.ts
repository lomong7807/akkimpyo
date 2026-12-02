import { globSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clockModules, findClockViolations, findRealClockUses, usesClockHelpers, type Module } from './support/clockRules'
import { readWebFile, webPath } from './support/webFile'

const moduleOf = (path: string): Module => ({
  name: path.replace(/^tests\//, ''),
  source: readWebFile(path),
})

describe('시계 규칙 검사기', () => {
  const support: Module[] = [
    { name: 'support/testClock.ts', source: 'export function enableTestClock() {}' },
    { name: 'support/dialog.ts', source: "import { enableTestClock } from './testClock'\n\nenableTestClock()\n" },
    { name: 'support/screen.tsx', source: "import { untilOpened } from './dialog'\n" },
    { name: 'support/backend.ts', source: "import { problem } from './problem'\n" },
  ]
  const clocked = clockModules(support)

  it('enableTestClock()을 부르는 도우미와 그것을 불러오는 도우미를 찾는다', () => {
    expect([...clocked].sort()).toEqual(['support/dialog.ts', 'support/screen.tsx'])
  })

  it.each([
    ['dialog 도우미', "import { untilOpened } from './support/dialog'"],
    ['그것을 거치는 도우미', "import { pick } from './support/screen'"],
    ['import()로 부르는 도우미(#276)', "const { untilOpened } = await import('./support/dialog')"],
  ])('%s를 불러오는 파일이 대상이다', (_, source) => {
    expect(usesClockHelpers({ name: 'A.test.tsx', source }, clocked)).toBe(true)
  })

  it('공용 시계를 켜는 도우미를 불러오지 않는 파일은 대상이 아니다', () => {
    const source = "import { startBackend } from './support/backend'\nvi.useRealTimers()"
    expect(usesClockHelpers({ name: 'http.test.ts', source }, clocked)).toBe(false)
  })

  it.each([
    ['진짜 시계로 바꾸기', '  vi.useRealTimers()'],
    ['시계를 다시 걸기', "  vi.useFakeTimers({ toFake: ['setTimeout'] })"],
    ['가짜 Date의 시각 바꾸기', '  vi.setSystemTime(Date.now() + 31_000)'],
    ['시계에 잇지 않은 userEvent', '  const user = userEvent.setup()'],
    ['바로 부르는 userEvent(#276)', "  await userEvent.click(screen.getByRole('button'))"],
    ['덮개를 기다리는 waitFor(#276)', '  await waitFor(() => expect(document.querySelector(SHIELD)).toBeNull())'],
    ['덮개가 빠지기를 기다리기(#276)', '  await waitForElementToBeRemoved(shield())'],
  ])('%s를 줄 번호와 함께 찾는다', (_, line) => {
    expect(findClockViolations(`it('a', () => {\n${line}\n})`)).toEqual([
      expect.objectContaining({ line: 2, text: line.trim() }),
    ])
  })

  it.each([
    ['실제 시계의 지금', '    savedAt: Date.now() - 31 * DAY,'],
    ['인자 없는 Date', "  now: () => new Date().toISOString(),"],
  ])('테스트 데이터를 %s로 만드는 줄을 찾는다(#281)', (_, line) => {
    expect(findRealClockUses(`const a = {\n${line}\n}`)).toEqual([expect.objectContaining({ line: 2, text: line.trim() })])
  })

  it('기기 시계와 정한 시각은 허용한다', () => {
    const source = "savedAt: nowOnDevice() - DAY\nconst at = new Date(Date.parse('2026-11-26T03:15:00Z'))\nnew Date(0)"
    expect(findRealClockUses(source)).toEqual([])
  })

  it('여러 줄의 waitFor로 덮개를 기다리는 것도 그 waitFor의 줄로 찾는다(#276)', () => {
    const source = "it('a', async () => {\n  await vi.waitFor(() => {\n    expect(shield()).toBeNull()\n  })\n})"
    expect(findClockViolations(source)).toEqual([expect.objectContaining({ line: 2, text: 'await vi.waitFor(() => {' })])
  })

  it('공용 시계의 도우미는 허용한다', () => {
    const source =
      'holdClock()\nawait passTime(300)\nreleaseClock()\nconst user = setupUser()\nawait user.click(button)\nawait untilUnshielded()\n// vi.useRealTimers를 쓰지 않는다'
    expect(findClockViolations(source)).toEqual([])
  })
})

describe('web/tests', () => {
  const support = globSync('tests/support/*.{ts,tsx}', { cwd: webPath('.') }).sort().map(moduleOf)
  // 이 파일은 검사기의 예시 글(import('./support/dialog'), Date.now 등)을 담아 뺀다
  const tests = globSync('tests/**/*.test.{ts,tsx}', { cwd: webPath('.') })
    .sort()
    .map(moduleOf)
    .filter(({ name }) => name !== 'clock-rules.test.ts')
  const clocked = clockModules(support)
  const targets = tests.filter((test) => usesClockHelpers(test, clocked))

  it('공용 시계를 켜는 도우미를 찾고, 그것을 쓰는 파일을 실제로 검사한다', () => {
    expect([...clocked]).toEqual(
      expect.arrayContaining(['support/dialog.ts', 'support/openApp.tsx', 'support/renderRoutes.tsx', 'support/transactionScreen.tsx']),
    )
    // 위반은 확장자까지 붙은 경로로 알린다(tests/DateField.test.tsx:422, #276)
    expect(targets.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['WelcomeEntry.test.tsx', 'DateField.test.tsx', 'TransactionEditPage.test.tsx', 'RouteError.test.tsx', 'authParts.test.tsx']),
    )
  })

  it('공용 시계를 쓰는 파일은 시계를 따로 다루지 않는다', () => {
    const violations = targets.flatMap(({ name, source }) =>
      findClockViolations(source).map(({ line, text, rule }) => `tests/${name}:${line} ${text} — ${rule}`),
    )
    expect(violations).toEqual([])
  })

  it('테스트 파일과 tests/support는 실제 시계로 시각을 만들지 않는다(#281)', () => {
    const checked = [...support, ...tests]
    expect(checked.map(({ name }) => name)).toEqual(expect.arrayContaining(['Drafts.test.tsx', 'support/device.ts']))
    const violations = checked.flatMap(({ name, source }) =>
      findRealClockUses(source).map(({ line, text, rule }) => `tests/${name}:${line} ${text} — ${rule}`),
    )
    expect(violations).toEqual([])
  })
})
