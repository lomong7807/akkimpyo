import { globSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findUnshownReads, waitHelpersOf } from './support/shownRules'
import { readWebFile, webPath } from './support/webFile'

/** 테스트 하나의 몸통. 2번 줄부터 `lines`가 온다 */
const test = (...lines: string[]) => ["it('a', async () => {", ...lines.map((line) => `  ${line}`), '})'].join('\n')

const ADDRESS_HELPER = 'const addressOf = ({ router }: Opened) => router.state.location.pathname'

describe('옮긴 뒤 화면 읽기 검사기(8절 8, #347)', () => {
  it.each([
    ['주소 도우미', "await waitFor(() => expect(addressOf(opened)).toBe('/home'))"],
    ['router.state', "await vi.waitFor(() => expect(router.state.location.pathname).toBe('/home'))"],
    ['토스트', "await waitFor(() => expect(toastText()).toBe('저장했어요'))"],
    ['저장을 알리는 글', `await waitFor(() => expect(screen.getByText("'급여통장' 계좌를 추가했어요")).toBeTruthy())`],
  ])('%s를 기다린 뒤 새 화면을 기다리기 전에 화면을 읽는 줄을 찾는다', (_, wait) => {
    const source = `${ADDRESS_HELPER}\n${test(
      'await user.click(save)',
      wait,
      "expect(router.state.historyAction).toBe('REPLACE')",
      'await untilUnshielded()',
      "await user.click(screen.getByRole('link', { name: '추가' }))",
    )}`
    expect(findUnshownReads(source)).toEqual([
      { line: 7, text: "await user.click(screen.getByRole('link', { name: '추가' }))", after: 4 },
    ])
  })

  it('여러 줄의 waitFor와, 화면을 읽는 이 파일의 도우미도 본다', () => {
    const source = `const heading = () => screen.getByRole('heading', { level: 1 })\n${test(
      'fireEvent.click(link)',
      'await waitFor(() => {',
      "  expect(router.state.location.pathname).toBe('/home')",
      '})',
      'expect(heading().textContent).toBe(\'홈\')',
    )}`
    expect(findUnshownReads(source)).toEqual([{ line: 7, text: "expect(heading().textContent).toBe('홈')", after: 4 }])
  })

  it.each([
    ['findBy…', "expect(await screen.findByRole('heading', { name: '홈' })).toBeTruthy()"],
    ['untilShown', 'await untilShown(opened.router)'],
    ['화면을 읽는 waitFor', "await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy())"],
    ['tests/support의 기다리기 도우미', 'await untilDetail()'],
  ])('%s로 새 화면을 기다린 뒤에는 읽어도 된다', (_, wait) => {
    const source = test(
      'await user.click(save)',
      "await waitFor(() => expect(router.state.location.pathname).toBe('/home'))",
      wait,
      "expect(screen.getByRole('heading').textContent).toBe('홈')",
    )
    expect(findUnshownReads(source, new Set(['untilDetail']))).toEqual([])
  })

  it.each([
    ['토스트 영역', "expect(within(toastRegion()).getByRole('button', { name: '되돌리기' })).toBeTruthy()"],
    ['토스트의 글', "expect(toastText()).toBe('저장했어요')"],
    ['판이 닫혔는지', "expect(screen.queryByRole('dialog', { name: '결과' })).toBeNull()"],
    ['판을 읽는 도우미', 'expect(board()).toBeNull()'],
    ['문서의 판', "expect(document.querySelector('dialog')).toBeNull()"],
  ])('같은 화면에 남는 %s를 읽는 것은 걸리지 않는다', (_, read) => {
    const source = `const board = () => screen.queryByRole('dialog', { name: '판' })\n${test(
      'await user.click(save)',
      "await waitFor(() => expect(router.state.location.pathname).toBe('/home'))",
      read,
    )}`
    expect(findUnshownReads(source)).toEqual([])
  })

  it('같은 화면 주석을 단 토스트 기다림과 도우미는 걸리지 않는다. 주소에는 주석이 듣지 않는다', () => {
    const note = '// 같은 화면: 홈에서 저장해 옮기지 않는다'
    const read = "expect(screen.getByRole('region', { name: '최근 거래' })).toBeTruthy()"
    const source = [
      note,
      'async function untilSaved() {',
      "  await waitFor(() => expect(toastText()).toBe('저장했어요'))",
      '}',
      test('await user.click(save)', note, "await waitFor(() => expect(toastText()).toBe('저장했어요'))", read),
      test('await user.click(save)', 'await untilSaved()', read),
      test('await user.click(save)', note, "await waitFor(() => expect(router.state.location.pathname).toBe('/home'))", read),
    ].join('\n')
    expect(findUnshownReads(source).map(({ line }) => line)).toEqual([20])
  })

  it('바로 앞에서 새 화면을 이미 기다렸으면 주소·토스트 기다림 뒤에 읽어도 된다', () => {
    const source = `${ADDRESS_HELPER}\n${test(
      'await user.click(save)',
      'await untilDetail()',
      "expect(addressOf(opened)).toBe('/transactions/1')",
      "await waitFor(() => expect(toastText()).toBe('저장했어요'))",
      "expect(screen.getByRole('main').textContent).toContain('30,000원')",
    )}`
    expect(findUnshownReads(source, new Set(['untilDetail']))).toEqual([])
  })

  it('테스트가 끝나면 다음 테스트로 이어 보지 않는다', () => {
    const source = [
      test('await user.click(save)', "await waitFor(() => expect(router.state.location.pathname).toBe('/home'))"),
      test("expect(screen.getByRole('heading')).toBeTruthy()"),
    ].join('\n')
    expect(findUnshownReads(source)).toEqual([])
  })

  it('tests/support에서 화면을 기다리는 도우미를 찾는다. 덮개를 걷는 도우미는 화면을 기다리지 않는다', () => {
    const support = [
      'export async function untilDetail() {',
      "  await waitFor(() => expect(screen.getByRole('heading', { name: '거래 상세' })).toBeTruthy())",
      '}',
      'export async function untilUnshielded() {',
      '  if (shield()) await passPressGuard()',
      '}',
    ].join('\n')
    expect([...waitHelpersOf([support])]).toEqual(['untilDetail'])
  })
})

/** PR #336이 고친 곳. [곳, 파일, 고친 글, 고치기 전 글]. 고치기 전 글의 마지막 줄이 걸려야 한다 */
const fixedIn336: [string, string, string, string][] = [
  [
    'SignupPage 환영 제목',
    'tests/SignupPage.test.tsx',
    "await screen.findByRole('heading', { level: 1, name: '환영' })",
    "screen.getByRole('heading', { level: 1, name: '환영' })",
  ],
  [
    'AppLayout 강조',
    'tests/AppLayout.test.tsx',
    "await untilShown(router)\n    expect(currentNames()).toEqual(['홈'])",
    "expect(currentNames()).toEqual(['홈'])",
  ],
  [
    'CalendarPage 달 제목',
    'tests/CalendarPage.test.tsx',
    "await untilShown(opened.router)\n    expect(monthHeading().textContent).toBe('10월')",
    "expect(monthHeading().textContent).toBe('10월')",
  ],
  [
    'TransactionListPage 뒤로 간 목록',
    'tests/TransactionListPage.test.tsx',
    'await untilShown(opened.router)\n    expect(allRows()).toHaveLength(51)',
    'expect(allRows()).toHaveLength(51)',
  ],
  [
    'WelcomePage 없음 확인',
    'tests/WelcomePage.test.tsx',
    'await untilShown(opened.router)\n    expect(screen.queryByRole(',
    'expect(screen.queryByRole(',
  ],
  [
    'AccountAddPage 토스트 뒤 "추가"',
    'tests/AccountAddPage.test.tsx',
    "const add = await screen.findByRole('link', { name: '추가' })\n    await untilUnshielded()\n    await user.click(add)",
    "await untilUnshielded()\n    await user.click(screen.getByRole('link', { name: '추가' }))",
  ],
  [
    'TransactionListPage 더보기의 하단 탭',
    'tests/TransactionListPage.test.tsx',
    "const tabs = await screen.findByRole('navigation', { name: '주 메뉴' })\n    await opened.user.click(within(tabs)",
    "await opened.user.click(within(screen.getByRole('navigation', { name: '주 메뉴' }))",
  ],
  [
    'LoginPage 홈 제목',
    'tests/LoginPage.test.tsx',
    "await screen.findByRole('heading', { level: 1, name: '홈' })",
    "screen.getByRole('heading', { level: 1, name: '홈' })",
  ],
]

describe('web/tests', () => {
  const waits = waitHelpersOf(globSync('tests/support/*.{ts,tsx}', { cwd: webPath('.') }).map(readWebFile))
  // 이 파일은 검사기의 예시 글을 담아 뺀다
  const tests = globSync('tests/**/*.test.{ts,tsx}', { cwd: webPath('.') })
    .sort()
    .filter((path) => path !== 'tests/shown-rules.test.ts')

  it('tests/support의 기다리기 도우미를 찾고, 테스트 파일을 실제로 검사한다', () => {
    expect([...waits]).toEqual(expect.arrayContaining(['untilShown', 'untilOpened', 'untilDetail']))
    expect(waits.has('untilUnshielded')).toBe(false)
    expect(tests).toEqual(expect.arrayContaining(['tests/LoginPage.test.tsx', 'tests/SubScreen.test.tsx']))
  })

  it('주소나 토스트를 기다린 뒤 새 화면을 기다리기 전에 화면을 읽지 않는다(8절 8)', () => {
    const violations = tests.flatMap((path) =>
      findUnshownReads(readWebFile(path), waits).map(
        ({ line, text, after }) => `${path}:${line} ${text} — ${after}번 줄에서 주소나 토스트를 기다린 뒤 새 화면을 기다리지 않았다`,
      ),
    )
    expect(violations).toEqual([])
  })

  it.each(fixedIn336)('PR #336이 고친 곳을 되돌리면 찾는다: %s', (_, path, fixed, before) => {
    const source = readWebFile(path)
    expect(source.split(fixed)).toHaveLength(2)
    const read = before.split('\n').at(-1)!.trim()
    const texts = findUnshownReads(source.replace(fixed, before), waits).map(({ text }) => text)
    expect(texts.filter((text) => text.includes(read))).toHaveLength(1)
  })
})
