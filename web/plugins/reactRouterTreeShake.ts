import type { Plugin } from 'vite'

/*
 * react-router에서 앱이 쓰지 않는 부품이 첫 화면 JS에 남지 않게 하는 빌드 플러그인(#355, architect 조건 A).
 * react-router 8.5.2의 dist/production/lib/dom/lib.js(NODE_ENV가 production이 아닌 빌드는 dist/development의 같은 파일)는
 * 파일 맨 위에서 `const Link = React$1.forwardRef(...)`로 부품을 만들고 `Link.displayName = "Link";`를 적는다. forwardRef 호출에는 PURE 표시가 없고 displayName 대입은 속성 쓰기라, 번들러는
 * 앱이 쓰지 않는 부품(Form, react-router의 Link·NavLink와 Link가 끌어오는 prefetch 부품)도 지우지 못한다.
 * 이 플러그인은 그 파일 하나에서만 (1) 맨 위 forwardRef 호출 앞에 PURE 표시를 붙이고 (2) 맨 위 displayName 대입을 주석으로 만든다.
 * 쓰는 부품은 그대로 남아 동작이 같다. displayName은 개발 도구와 오류 글에 보이는 이름일 뿐이다.
 * 고친 곳의 이름이 아래 목록과 다르거나 그 파일을 보지 못하면 빌드를 멈춘다. 일부만 맞아 줄인 양이 조용히 사라지지 않게 한다.
 * react-router를 올리는 PR은 이 목록을 다시 맞춘다(useGoBack의 메모). 개발 서버와 vitest는 이 플러그인 없이 돈다(apply: 'build').
 * 되돌리기: vite.config.ts의 plugins에서 reactRouterTreeShake()를 지운다.
 *
 * 같은 플러그인이 router/instrumentation.js를 작은 모듈로 바꿔 끼운다(#805, architect 조건 B1). 앱은 createBrowserRouter에
 * instrumentations를 주지 않아 router.js가 늘 부르는 consume…은 늘 undefined다(받는 쪽을 넣는 곳이 instrumentClientSideRouter
 * 안뿐이다). 바꾼 모듈의 consume…은 undefined를, 나머지 이름(instrumentations가 있을 때와 묶음에 들지 않는 서버 쪽만 씀)은 오류를
 * 던진다. 나중에 instrumentations를 주면 조용히 무시되지 않고 빌드한 앱이 바로 깨진다. 두 파일의 모양(export 목록, router.js가
 * 가져오는 이름과 부르는 곳의 수)이 다르거나, 두 파일을 보지 못하거나, 다른 모듈이 instrumentation.js를 묶음에 넣으면 멈춘다.
 */

/** 대상 파일. 빌드 조건에 따라 production이나 development 가운데 하나를 묶는다. 두 판의 모양은 같다 */
export const TARGETS = [
  '/node_modules/react-router/dist/production/lib/dom/lib.js',
  '/node_modules/react-router/dist/development/lib/dom/lib.js',
]

/** PURE 표시를 붙이는 맨 위 `const 이름 = React$1.forwardRef(`의 이름, 파일의 순서대로 */
export const FORWARD_REFS = ['Link', 'NavLink', 'Form']

/** 주석으로 만드는 맨 위 `이름.displayName = "…";` 줄의 이름, 파일의 순서대로. 함수 안의 대입(fetcher.Form)은 두지 않는다 */
export const DISPLAY_NAMES = ['HistoryRouter', 'Link', 'NavLink', 'Form', 'ScrollRestoration']

const FORWARD_REF = /^const (\w+) = (React\$1\.forwardRef\()/gm
const DISPLAY_NAME = /^(\w+)\.displayName = "[^"\n]*";$/gm

function assertSame(kind: string, found: string[], expected: string[]) {
  if (found.join() === expected.join()) return
  throw new Error(
    `react-router의 dist/*/lib/dom/lib.js에서 맨 위 ${kind}의 모양이 바뀌었다. 찾은 것 [${found.join(', ')}], ` +
      `기대한 것 [${expected.join(', ')}]. plugins/reactRouterTreeShake.ts의 목록을 새 판에 맞춰 다시 본다(#355).`,
  )
}

/** 대상 파일의 코드를 고친다. 줄 수는 그대로다. 모양이 목록과 다르면 던진다. */
export function markUnusedRouterParts(code: string): string {
  const forwardRefs: string[] = []
  const displayNames: string[] = []
  const marked = code
    .replace(FORWARD_REF, (_match, name: string, call: string) => {
      forwardRefs.push(name)
      return `const ${name} = /* @__PURE__ */ ${call}`
    })
    .replace(DISPLAY_NAME, (line, name: string) => {
      displayNames.push(name)
      return `/* ${line} */`
    })
  assertSame('forwardRef', forwardRefs, FORWARD_REFS)
  assertSame('displayName', displayNames, DISPLAY_NAMES)
  return marked
}

/** 바꿔 끼우는 instrumentation.js와 그것을 가져오는 router.js. TARGETS처럼 둘 가운데 하나를 묶는다 */
export const INSTRUMENTATION_TARGETS = TARGETS.map((target) => target.replace('/dom/lib.js', '/router/instrumentation.js'))
export const ROUTER_TARGETS = TARGETS.map((target) => target.replace('/dom/lib.js', '/router/router.js'))

/** instrumentation.js의 export, 파일의 순서대로(8.5.3) */
export const INSTRUMENTATION_EXPORTS = [
  'consumeInstrumentationClientResultMetaReceiver',
  'getRouteInstrumentationUpdates',
  'instrumentClientSideRouter',
  'instrumentHandler',
  'instrumentationResultMetaContext',
]

/** router.js가 instrumentation.js에서 가져오는 이름(파일의 순서대로)과 부르는 곳의 수 */
export const ROUTER_CALLS: Record<string, number> = {
  consumeInstrumentationClientResultMetaReceiver: 2,
  getRouteInstrumentationUpdates: 2,
  instrumentClientSideRouter: 1,
}

const RECEIVER_SET = /\bsetInstrumentationClientResultMetaReceiver\(/g

const instrumentationChanged = (what: string) =>
  new Error(`react-router의 instrumentation 모양이 바뀌었다. ${what}. 이 파일의 목록을 새 판에 맞추거나 instrumentation 빼기를 지운다(#805).`)

function namesIn(code: string, line: RegExp): string[] | undefined {
  return code.match(line)?.[1].split(', ')
}

/** instrumentation.js 대신 묶는 코드. 모양이 기대와 다르면 던진다 */
export function withoutInstrumentations(code: string): string {
  const exported = namesIn(code, /^export \{ ([^}]*) \};$/m)
  if (exported?.join() !== INSTRUMENTATION_EXPORTS.join()) throw instrumentationChanged(`export [${exported?.join(', ')}]`)
  // 받는 쪽을 넣는 곳(정의 말고 둘)이 모두 instrumentClientSideRouter 안에 있어야 consume…이 늘 undefined다
  const start = code.indexOf('\nfunction instrumentClientSideRouter(')
  const inside = start < 0 ? '' : code.slice(start, code.indexOf('\nfunction ', start + 1))
  const sets = [code.match(RECEIVER_SET)?.length, inside.match(RECEIVER_SET)?.length]
  if (sets.join() !== '3,2') throw instrumentationChanged(`setInstrumentationClientResultMetaReceiver 전체·안 [${sets.join(', ')}]`)
  return [
    'const removed = () => {',
    '\tthrow new Error("이 빌드는 react-router의 instrumentations를 뺐다(#805)");',
    '};',
    'const consumeInstrumentationClientResultMetaReceiver = () => void 0;',
    ...INSTRUMENTATION_EXPORTS.slice(1).map((name) => `const ${name} = removed;`),
    `export { ${INSTRUMENTATION_EXPORTS.join(', ')} };`,
    '',
  ].join('\n')
}

/** router.js가 instrumentation.js에서 가져오는 이름과 부르는 곳의 수를 본다. 다르면 던진다 */
export function checkRouterInstrumentation(code: string): void {
  const imported = namesIn(code, /^import \{ ([^}]*) \} from "\.\/instrumentation\.js";$/m)
  const expected = Object.keys(ROUTER_CALLS)
  if (imported?.join() !== expected.join()) throw instrumentationChanged(`router.js의 import [${imported?.join(', ')}]`)
  for (const name of expected) {
    // 가져오는 줄에는 이름 뒤에 괄호가 없어 세지 않는다
    const calls = code.match(new RegExp(`\\b${name}\\(`, 'g'))?.length ?? 0
    if (calls !== ROUTER_CALLS[name]) throw instrumentationChanged(`router.js에서 ${name}를 부르는 곳 ${calls}, 기대 ${ROUTER_CALLS[name]}`)
  }
}

export function reactRouterTreeShake(): Plugin {
  let seen = false
  let routerSeen = false
  let instrumentation: string | undefined
  /** router.js 말고 instrumentation.js를 가져오는 모듈. 묶음에 들면 멈춘다 */
  let others: string[] = []
  return {
    name: 'akkimpyo-react-router-tree-shake',
    apply: 'build',
    transform(code, id) {
      const file = id.split('?')[0].split('\\').join('/')
      const isOneOf = (targets: string[]) => targets.some((target) => file.endsWith(target))
      try {
        if (isOneOf(ROUTER_TARGETS)) {
          routerSeen = true
          checkRouterInstrumentation(code)
        } else if (isOneOf(INSTRUMENTATION_TARGETS)) {
          instrumentation = id
          return { code: withoutInstrumentations(code), map: { mappings: '' } }
        } else if (isOneOf(TARGETS)) {
          seen = true
          // 줄 수와 다른 줄의 자리는 그대로라 소스 맵은 원래 것을 쓴다(null)
          return { code: markUnusedRouterParts(code), map: null }
        }
      } catch (error) {
        this.error(error instanceof Error ? error.message : String(error))
      }
      return null
    },
    buildEnd(error) {
      if (error) return
      if (!seen) {
        this.error(`react-router의 dist/*/lib/dom/lib.js를 묶지 않았다. 경로가 바뀌었으면 plugins/reactRouterTreeShake.ts를 고친다(#355).`)
      }
      if (!routerSeen || instrumentation === undefined) {
        this.error(`react-router의 dist/*/lib/router의 router.js나 instrumentation.js를 묶지 않았다. plugins/reactRouterTreeShake.ts를 고친다(#805).`)
      }
      const info = this.getModuleInfo(instrumentation)
      if (!info) this.error(`instrumentation.js의 모듈 정보를 읽지 못했다(#805).`)
      others = [...info.importers, ...info.dynamicImporters].filter(
        (importer) => !ROUTER_TARGETS.some((target) => importer.split('\\').join('/').endsWith(target)),
      )
    },
    generateBundle(_options, bundle) {
      const bundled = Object.values(bundle).flatMap((chunk) =>
        chunk.type === 'chunk' ? others.filter((id) => (chunk.modules[id]?.renderedLength ?? 0) > 0) : [],
      )
      if (bundled.length > 0) {
        this.error(`router.js 말고 instrumentation.js를 가져오는 모듈이 묶음에 들었다 [${bundled.join(', ')}]. 뺀 이름을 쓸 수 있다(#805).`)
      }
    },
  }
}
