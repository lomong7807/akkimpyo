/*
 * 옮긴 뒤 새 화면을 읽는 규칙의 검사(docs/qa/test-strategy.md 8절 8, #347). 테스트 파일의 글을 읽는다.
 * 라우터는 주소(router.state)를 먼저 바꾸고 화면은 나중에 그리며, 저장 뒤 토스트도 새 화면보다 먼저 보인다(#291).
 * 그래서 주소나 토스트를 waitFor로 기다린 뒤에는 새 화면을 기다리기(findBy…, untilShown, 화면을 읽는 waitFor, 그것을 쓰는
 * 도우미) 전에 화면을 읽지(getBy…, queryBy…, querySelector, 그것을 쓰는 이 파일의 도우미) 않는다.
 */

export interface ShownViolation {
  /** 화면을 읽은 줄 */
  line: number
  text: string
  /** 주소나 토스트를 기다린 줄 */
  after: number
}

/** 주소를 읽는 것 */
const ADDRESS = /\.state\.location\b|\blocation\.(?:pathname|search)\b/
/** 토스트를 읽는 것. 토스트 도우미(toastRegion, toastText 등)와 저장을 알리는 글('…했어요') */
const TOAST = /\btoast\w*\s*\(|했어요['"`]/i
const MOVED = new RegExp(`${ADDRESS.source}|${TOAST.source}`, 'i')
/** 화면을 읽는 것 */
const READ = /\b(?:get|query)(?:All)?By[A-Z]\w*\s*\(|\bquerySelector(?:All)?\s*\(/
/** 화면을 기다리는 것 */
const WAIT = /\bfind(?:All)?By[A-Z]\w*\s*\(|\buntilShown\s*\(/

/** 옮긴 화면이 아니라 그대로 남는 것을 읽는 글. 이것만 읽는 줄은 걸리지 않는다 */
export const SAME_SCREEN: { pattern: RegExp; why: string }[] = [
  {
    pattern: /\bwithin\(\s*toast\w*\([^)]*\)[^)]*\)\s*\.\s*(?:get|query)(?:All)?By\w+\s*\(/g,
    why: '토스트 영역은 공통 틀에 있어 화면을 옮겨도 그대로다',
  },
  {
    pattern: /\b(?:get|query)(?:All)?ByRole\(\s*['"]dialog['"]|\bquerySelector(?:All)?\(\s*['"]dialog['"]\s*\)/g,
    why: '판(dialog)은 지금 화면 위에 열고 닫는 층이다. 판이 닫혔는지 보는 것은 옮긴 화면을 읽는 것이 아니다',
  },
]

/**
 * 토스트를 기다린 줄 바로 위의 이 주석은 화면을 옮기지 않는 저장이라는 표시다. 토스트는 옮기지 않아도 뜨므로 글만으로 가릴 수
 * 없다. 주석에 이유를 함께 적는다(예: `// 같은 화면: 홈에서 저장해 옮기지 않는다`). 주소를 기다린 줄에는 쓰지 않는다.
 */
const SAME_SCREEN_NOTE = /^\s*\/\/ 같은 화면: \S/

const indentOf = (text: string) => /^\s*/.exec(text)![0].length
const isComment = (text: string) => /^\s*(?:\/\/|\/\*|\*)/.test(text)
/** 이름을 짓는 줄(`const a = () =>`, `function a(`). 그 줄의 waitFor는 도우미의 정의다 */
const DEFINITION = /^\s*(?:export\s+)?(?:(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>|(?:async\s+)?function\s+(\w+)\s*\()/

/** 정의한 도우미의 이름과 정의. 정의는 그 줄과 더 들여 쓴 다음 줄들, 같은 들여쓰기의 닫는 줄이다 */
function helpersOf(source: string): Map<string, string> {
  const lines = source.split('\n')
  const helpers = new Map<string, string>()
  lines.forEach((text, index) => {
    const [, arrow, named] = DEFINITION.exec(text) ?? []
    if (!arrow && !named) return
    const indent = indentOf(text)
    let end = index + 1
    while (end < lines.length && (lines[end].trim() === '' || indentOf(lines[end]) > indent)) end++
    if (end < lines.length && indentOf(lines[end]) === indent && /^\s*[)}\]]/.test(lines[end])) end++
    helpers.set(arrow ?? named, lines.slice(index, end).join('\n'))
  })
  return helpers
}

const callsOf = (names: Set<string>) => (names.size === 0 ? /$^/ : new RegExp(`\\b(?:${[...names].join('|')})\\s*\\(`))

/** 정의가 `matches`에 맞거나 맞는 다른 도우미를 부르는 도우미의 이름 */
function helpersWhere(helpers: Map<string, string>, matches: (body: string) => boolean): Set<string> {
  const found = new Set<string>()
  for (let grew = true; grew; ) {
    grew = false
    const calls = callsOf(found)
    for (const [name, body] of helpers) {
      if (!found.has(name) && (matches(body) || calls.test(body))) {
        found.add(name)
        grew = true
      }
    }
  }
  return found
}

/** 화면을 기다리는 도우미. 정의가 findBy…·untilShown을 쓰거나, 주소·토스트가 아닌 것을 waitFor로 기다린다 */
const isWaitHelper = (body: string) => WAIT.test(body) || (/\bwaitFor\(/.test(body) && !MOVED.test(body))

/** 이 글들(tests/support 등)에 정의한, 화면을 기다리는 도우미의 이름 */
export function waitHelpersOf(sources: string[]): Set<string> {
  return new Set(sources.flatMap((source) => [...helpersWhere(helpersOf(source), isWaitHelper)]))
}

export interface Span {
  start: number
  end: number
  text: string
}

/** `waitFor(`부터 짝이 맞는 `)`까지. 글자 속의 괄호와 `\(`는 세지 않는다 */
export function waitSpans(source: string): Span[] {
  const lineAt = (index: number) => source.slice(0, index).split('\n').length - 1
  return [...source.matchAll(/\bwaitFor\(/g)].map(({ index }) => {
    let depth = 0
    let quote: string | undefined
    let at = index + 'waitFor'.length
    for (; at < source.length; at++) {
      const char = source[at]
      if (char === '\\') at++
      else if (quote) quote = char === quote ? undefined : quote
      else if (char === "'" || char === '"' || char === '`') quote = char
      else if (char === '(') depth++
      else if (char === ')' && --depth === 0) break
    }
    return { start: lineAt(index), end: lineAt(at), text: source.slice(index, at + 1) }
  })
}

/**
 * 주소나 토스트를 기다린 뒤 새 화면을 기다리기 전에 화면을 읽는 줄. `waits`는 다른 파일(tests/support)에 정의한, 화면을 기다리는
 * 도우미의 이름이다(untilDetail 등).
 */
export function findUnshownReads(source: string, waits: Set<string> = new Set()): ShownViolation[] {
  const lines = source.split('\n')
  const helpers = helpersOf(source)
  /** 주소·토스트를 읽는 도우미. 토스트 도우미는 이름으로도 가린다(toastRegion 등) */
  const moved = helpersWhere(helpers, (body) => MOVED.test(body) || /^\s*(?:export\s+)?(?:const|let|(?:async\s+)?function)\s+toast/i.test(body))
  const address = helpersWhere(helpers, (body) => ADDRESS.test(body))
  const unseen = (text: string) => SAME_SCREEN.reduce((rest, { pattern }) => rest.replace(pattern, ''), text)
  const reads = helpersWhere(new Map([...helpers].filter(([name]) => !moved.has(name))), (body) => READ.test(unseen(body)))
  const screenWaits = new Set([...waits, ...helpersWhere(helpers, isWaitHelper)])
  const noted = new Set(lines.flatMap((text, index) => (SAME_SCREEN_NOTE.test(lines[index - 1] ?? '') ? [DEFINITION.exec(text)?.slice(1).find(Boolean) ?? ''] : [])))
  /** 주소·토스트를 waitFor로 기다리는 도우미. 위에 같은 화면 주석을 단 도우미는 뺀다 */
  const movedWaits = helpersWhere(
    new Map([...helpers].filter(([name]) => !noted.has(name))),
    (body) => /\bwaitFor\(/.test(body) && (MOVED.test(body) || callsOf(moved).test(body)) && !WAIT.test(body),
  )
  const waitCalls = callsOf(screenWaits)
  /** 앞에서 화면을 이미 기다렸다고 보는 도우미. 화면을 기다리는 도우미 가운데 이름이 until로 시작하는 것(untilDetail 등) */
  const untilCalls = callsOf(new Set([...screenWaits].filter((name) => /^until[A-Z]/.test(name))))

  const isMoved = (text: string) => MOVED.test(text) || callsOf(moved).test(text)
  const isAddress = (text: string) => ADDRESS.test(text) || callsOf(address).test(text)
  const isRead = (text: string) => READ.test(unseen(text)) || callsOf(reads).test(text)
  const isWait = (text: string) => WAIT.test(text) || waitCalls.test(text)
  const spans = waitSpans(source).filter(({ start }) => !DEFINITION.test(lines[start]))
  const spanAt = new Map(spans.map((span) => [span.start, span]))
  const spanEndingAt = new Map(spans.map((span) => [span.end, span]))
  const waitsForScreen = ({ text }: Span) => !isMoved(text) && (isRead(text) || isWait(text))

  /** 주소·토스트를 기다리기 바로 앞(같은 블록에서 expect만 하는 줄은 건너뛴다)에 새 화면을 이미 기다렸는지 */
  function shownBefore(start: number, indent: number): boolean {
    for (let index = start - 1; index >= 0; index--) {
      const text = lines[index]
      if (text.trim() === '' || isComment(text) || indentOf(text) > indent) continue
      if (indentOf(text) < indent) return false
      const span = spanEndingAt.get(index)
      if (span) return waitsForScreen(span)
      if (/^\s*expect\(/.test(text)) continue
      return WAIT.test(text) || untilCalls.test(text)
    }
    return false
  }

  const violations: ShownViolation[] = []
  let pending: { line: number; indent: number } | undefined
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index]
    if (text.trim() === '' || isComment(text)) continue
    const indent = indentOf(text)
    if (pending && indent < pending.indent) pending = undefined
    const span = spanAt.get(index)
    const moves = span ? isMoved(span.text) : /\bawait\b/.test(text) && callsOf(movedWaits).test(text) && !isWait(text)
    if (moves) {
      const note = !isAddress(span?.text ?? text) && SAME_SCREEN_NOTE.test(lines[index - 1] ?? '')
      if (!note && !shownBefore(index, indent)) pending = { line: index + 1, indent }
    } else if (span ? waitsForScreen(span) : isWait(text)) {
      pending = undefined
    } else if (pending && isRead(span?.text ?? text)) {
      violations.push({ line: index + 1, text: text.trim(), after: pending.line })
    }
    if (span) index = span.end
  }
  return violations
}
