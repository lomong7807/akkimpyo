// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  checkRouterInstrumentation,
  DISPLAY_NAMES,
  FORWARD_REFS,
  INSTRUMENTATION_EXPORTS,
  INSTRUMENTATION_TARGETS,
  markUnusedRouterParts,
  reactRouterTreeShake,
  ROUTER_TARGETS,
  TARGETS,
  withoutInstrumentations,
} from '../plugins/reactRouterTreeShake'

/*
 * react-router에서 앱이 쓰지 않는 부품을 번들러가 지울 수 있게 표시하는 빌드 플러그인(#355). 설치한 react-router의 그 파일에
 * 목록의 모양이 그대로 있어야 한다. react-router를 올려 모양이 바뀌면 이 테스트와 빌드가 함께 실패한다.
 */

const read = (target: string) => readFileSync(fileURLToPath(new URL(`..${target}`, import.meta.url)), 'utf8')
const installed = read(TARGETS[0])

describe('react-router 쓰지 않는 부품 표시', () => {
  it('설치한 판의 맨 위 forwardRef 셋에 PURE 표시를 붙이고 displayName 다섯 줄을 주석으로 만든다', () => {
    const marked = markUnusedRouterParts(installed)

    for (const name of FORWARD_REFS) expect(marked).toContain(`const ${name} = /* @__PURE__ */ React$1.forwardRef(`)
    for (const name of DISPLAY_NAMES) expect(marked).toMatch(new RegExp(`^/\\* ${name}\\.displayName = "[^"]*"; \\*/$`, 'm'))
    expect(marked).not.toMatch(/^\w+\.displayName = /m)
    // 함수 안에서 만드는 fetcher.Form의 이름은 그대로다
    expect(marked).toMatch(/^\t+FetcherForm\.displayName = "fetcher\.Form";$/m)
    expect(marked.split('\n')).toHaveLength(installed.split('\n').length)
  })

  it('development 판(NODE_ENV가 production이 아닌 빌드)도 같은 모양이다', () => {
    const marked = markUnusedRouterParts(read(TARGETS[1]))

    for (const name of FORWARD_REFS) expect(marked).toContain(`const ${name} = /* @__PURE__ */ React$1.forwardRef(`)
    expect(marked).not.toMatch(/^\w+\.displayName = /m)
  })

  it('목록에 없는 forwardRef가 생기면 던진다', () => {
    const changed = `${installed}\nconst Extra = React$1.forwardRef(() => null);\n`

    expect(() => markUnusedRouterParts(changed)).toThrow(/forwardRef.*Link, NavLink, Form, Extra.*Link, NavLink, Form/)
  })

  it('displayName 줄이 하나라도 없어지면 던진다', () => {
    const changed = installed.replace(/^ScrollRestoration\.displayName = "[^"]*";$/m, '')

    expect(() => markUnusedRouterParts(changed)).toThrow(/displayName.*HistoryRouter, Link, NavLink, Form\].*ScrollRestoration/)
  })
})

// 앱은 instrumentations를 주지 않는다. 빌드는 router/instrumentation.js를 바꿔 끼운다(#805, architect 조건 B1)
describe('react-router instrumentation 빼기', () => {
  const instrumentation = read(INSTRUMENTATION_TARGETS[0])
  const router = read(ROUTER_TARGETS[0])
  const run = (code: string) =>
    new Function(code.replace(/^export \{ ([^}]*) \};$/m, 'return { $1 };'))() as Record<string, (...args: unknown[]) => unknown>

  it('바꿔 끼운 모듈에서 consume…은 undefined를 돌려주고 나머지는 #805 오류를 던진다', () => {
    const replaced = run(withoutInstrumentations(instrumentation))
    expect(Object.keys(replaced)).toEqual(INSTRUMENTATION_EXPORTS)
    expect(replaced.consumeInstrumentationClientResultMetaReceiver({})).toBeUndefined()
    for (const name of INSTRUMENTATION_EXPORTS.slice(1)) expect(() => replaced[name]({}, [])).toThrow(/instrumentations.*#805/)
  })

  it('설치한 판(production, development)의 두 파일이 기대한 모양이다', () => {
    for (const index of [0, 1]) {
      expect(() => withoutInstrumentations(read(INSTRUMENTATION_TARGETS[index]))).not.toThrow()
      expect(() => checkRouterInstrumentation(read(ROUTER_TARGETS[index]))).not.toThrow()
    }
  })

  it('instrumentation.js의 export 목록이나 받는 쪽을 넣는 곳이 다르면 던진다', () => {
    const exported = instrumentation.replace(/^export \{ /m, 'export { instrumentRouter, ')
    const receiver = `${instrumentation}\nsetInstrumentationClientResultMetaReceiver(router, () => {});\n`
    expect(() => withoutInstrumentations(exported)).toThrow(/export.*instrumentRouter/)
    expect(() => withoutInstrumentations(receiver)).toThrow(/setInstrumentationClientResultMetaReceiver/)
  })

  it('router.js가 가져오는 이름이나 부르는 곳의 수가 다르면 던진다', () => {
    const imported = router.replace(/^import \{ consumeInstrumentationClientResultMetaReceiver, /m, 'import { ')
    const called = `${router}\nconsumeInstrumentationClientResultMetaReceiver(router);\n`
    expect(() => checkRouterInstrumentation(imported)).toThrow(/import/)
    expect(() => checkRouterInstrumentation(called)).toThrow(/consumeInstrumentationClientResultMetaReceiver.*3.*2/)
  })

  it('router.js 말고 instrumentation.js를 가져오는 모듈이 묶음에 들면 빌드를 멈춘다', () => {
    const plugin = reactRouterTreeShake()
    const id = `/app${INSTRUMENTATION_TARGETS[0]}`
    const server = '/app/node_modules/react-router/dist/production/lib/server-runtime/server.js'
    const context = {
      error(message: string) {
        throw new Error(message)
      },
      getModuleInfo: (moduleId: string) =>
        moduleId === id ? { importers: [`/app${ROUTER_TARGETS[0]}`, server], dynamicImporters: [] } : null,
    }
    const call = (hook: unknown, ...args: unknown[]) => (hook as (...args: unknown[]) => unknown).apply(context, args)
    call(plugin.transform, read(TARGETS[0]), `/app${TARGETS[0]}`)
    call(plugin.transform, router, `/app${ROUTER_TARGETS[0]}`)
    call(plugin.transform, instrumentation, id)
    call(plugin.buildEnd)
    const bundle = (renderedLength: number) => ({ 'index.js': { type: 'chunk', modules: { [server]: { renderedLength } } } })
    // 모듈 그래프에만 있고 묶음에서 빠진 서버 쪽은 괜찮다
    expect(() => call(plugin.generateBundle, {}, bundle(0))).not.toThrow()
    expect(() => call(plugin.generateBundle, {}, bundle(120))).toThrow(/server-runtime\/server\.js/)
  })
})
