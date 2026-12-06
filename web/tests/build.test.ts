// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readWebFile, webPath } from './support/webFile'

// 주소가 깊은 화면에서도 같은 파일을 가리키는지 보려고 깊은 주소를 기준으로 삼는다.
const page = 'https://akkimpyo.test/transactions/1/edit'
let outDir = ''

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'akkimpyo-web-build-'))
  // public/의 파일은 실제로 쓸 때만 빌드 결과에 들어간다.
  await build({ root: webPath('.'), logLevel: 'silent', build: { outDir, emptyOutDir: true } })
})

afterAll(() => rmSync(outDir, { recursive: true, force: true }))

/** 화면에서 이 주소로 받게 될 빌드 결과 파일. */
function builtFile(address: string, base: string = page): Buffer {
  return readFileSync(join(outDir, new URL(address, base).pathname))
}

/** 빌드된 index.html의 `<link>` 가운데 rel이 같은 것의 속성. */
function links(rel: string): Record<string, string>[] {
  const html = builtFile('/index.html').toString()
  return [...html.matchAll(/<link\b([^>]*)>/g)]
    .map(([, attributes]) => [...attributes.matchAll(/([\w-]+)="([^"]*)"/g)])
    .map((attributes) => Object.fromEntries(attributes.map(([, name, value]) => [name, value])))
    .filter((link) => link.rel === rel)
}

/** PNG 머리에 적힌 "가로x세로". PNG가 아니면 실패한다. */
function pngSize(file: Buffer): string {
  expect(file.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`
}

describe('배포 빌드', () => {
  it('미리 받는 글꼴과 @font-face가 쓰는 글꼴이 해시가 붙은 같은 파일이다', () => {
    const css = links('stylesheet')
      .map((link) => builtFile(link.href).toString())
      .join('')
    const preloaded = links('preload').find((link) => link.as === 'font')?.href ?? ''
    const fontFace = /@font-face\s*{[^}]*url\("?([^")]+)"?\)/.exec(css)?.[1]

    expect(preloaded).toMatch(/^\/assets\/PretendardVariable-[\w-]+\.woff2$/)
    expect(fontFace).toBe(preloaded)
    expect(builtFile(preloaded).subarray(0, 4).toString()).toBe('wOF2')
  })
})

describe('첫 화면 JS의 여유 (#692)', () => {
  /** index.html이 처음 싣는 JS. 첫 묶음은 한 파일이다(#268) */
  function initialScript(): string {
    const html = builtFile('/index.html').toString()
    const sources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(([, src]) => src)
    expect(sources).toHaveLength(1)
    return builtFile(sources[0]).toString()
  }

  it('대기열 읽기(B-04의 건수)는 첫 화면 JS에 있고, 대기열을 바꾸는 쓰기는 따로 싣는 조각에 있다', () => {
    // 실패할 때 첫 화면 JS 전체를 찍지 않게 찾은 글자만 견준다
    const initial = initialScript()
    expect(/\[["'`]queue["'`]\],\s*["'`]readonly["'`]/.exec(initial)?.[0]).toBeDefined()
    expect(/\[["'`]queue["'`]\],\s*["'`]readwrite["'`]/.exec(initial)?.[0]).toBeUndefined()
  })

  it('연결이 없을 때 쌓는 저장의 문구와 마지막으로 쓴 계좌는 첫 화면 JS에 없다', () => {
    const initial = initialScript()
    for (const text of ['기기에 저장했어요', 'akkimpyo-last-account']) expect(initial.includes(text), text).toBe(false)
  })

  // 화면 전환(app/ScreenMotion)은 첫 그림 뒤에 받는다(#806). 그 코드만 쓰는 이름(밀어서 뒤로 가기의 표시)으로 찾는다
  it('화면 전환 코드는 첫 화면 JS에 없고 따로 싣는 조각에 있다', () => {
    const marker = 'hasUAVisualTransition'
    expect(initialScript().includes(marker)).toBe(false)
    const chunks = readdirSync(join(outDir, 'assets')).filter((file) => file.endsWith('.js'))
    const holding = chunks.filter((file) => readFileSync(join(outDir, 'assets', file), 'utf8').includes(marker))
    expect(holding).toHaveLength(1)
  })

  it('첫 화면 파일은 index-해시이고, 따로 싣는 JS·CSS 조각의 이름은 내용 해시뿐이다', () => {
    const html = builtFile('/index.html').toString()
    const initial = [...html.matchAll(/\/assets\/([^"]+\.(?:js|css))"/g)].map(([, file]) => file)
    expect(initial.map((file) => file.replace(/-[\w-]{8}\./, '-해시.')).sort()).toEqual(['index-해시.css', 'index-해시.js'])
    const others = readdirSync(join(outDir, 'assets')).filter(
      (file) => /\.(?:js|css)$/.test(file) && !initial.includes(file),
    )
    expect(others).not.toHaveLength(0)
    for (const file of others) expect(file).toMatch(/^[\w-]{8}\.(?:js|css)$/)
  })

  it('CSS 모듈 클래스 이름은 "_이름_해시5자"이고 줄 번호를 붙이지 않는다', () => {
    const css = readdirSync(join(outDir, 'assets'))
      .filter((file) => file.endsWith('.css'))
      .map((file) => builtFile(`/assets/${file}`).toString())
      .join('')
    const names = [...new Set([...css.matchAll(/\.(_[A-Za-z][\w-]*)/g)].map(([, name]) => name))]
    expect(names.length).toBeGreaterThan(100)
    for (const name of names) expect(name).toMatch(/^_[A-Za-z][\w-]*_[0-9a-z]{5}$/)
  })
})

describe('홈 화면 설치 (F-120)', () => {
  type Icon = { src: string; sizes: string; type: string; purpose: string }

  function manifestAddress(): string {
    const found = links('manifest')
    expect(found).toHaveLength(1)
    return new URL(found[0].href, page).href
  }

  function manifest() {
    return JSON.parse(builtFile(manifestAddress()).toString()) as Record<string, unknown> & { icons: Icon[] }
  }

  it('매니페스트의 이름은 "아낌표"이고 /home에서 독립 창으로 연다', () => {
    expect(manifest()).toMatchObject({
      name: '아낌표',
      short_name: '아낌표',
      lang: 'ko',
      // 시작 주소가 바뀌어도 이미 설치한 앱과 같은 앱으로 이어지게 하는 값이라 바꾸지 않는다.
      id: '/home',
      start_url: '/home',
      scope: '/',
      display: 'standalone',
    })
  })

  it('매니페스트의 배경색과 테마 색은 color-bg의 밝은 값이다', () => {
    const colorBg = /^:root\s*{[^}]*--color-bg:\s*([^;]+);/m.exec(readWebFile('src/styles/tokens.css'))?.[1]
    expect(colorBg).toMatch(/^#[0-9A-F]{6}$/)
    expect(manifest()).toMatchObject({ background_color: colorBg, theme_color: colorBg })
  })

  it('매니페스트의 192와 512 아이콘은 같은 파일을 any와 maskable 두 용도로 쓴다', () => {
    const { icons } = manifest()
    const purposes = ['any', 'maskable']
    expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`).sort()).toEqual(
      ['192x192', '512x512'].flatMap((size) => purposes.map((purpose) => `${size} ${purpose}`)),
    )
    expect(new Set(icons.map((icon) => icon.src)).size).toBe(2)
  })

  it('매니페스트의 아이콘 주소는 빌드 결과의 PNG를 가리키고 크기가 적힌 값과 같다', () => {
    const { icons } = manifest()
    expect(icons).not.toHaveLength(0)
    for (const icon of icons) {
      expect(icon.type).toBe('image/png')
      expect(pngSize(builtFile(icon.src, manifestAddress())), icon.src).toBe(icon.sizes)
    }
  })

  it('iPhone 홈 화면 아이콘은 180x180 PNG다', () => {
    const [icon, ...others] = links('apple-touch-icon')
    expect(others).toEqual([])
    expect(icon?.sizes).toBe('180x180')
    expect(pngSize(builtFile(icon.href))).toBe('180x180')
  })

  it('파비콘은 32x32와 16x16 PNG다', () => {
    const icons = links('icon')
    expect(icons.map((icon) => icon.sizes)).toEqual(['32x32', '16x16'])
    for (const icon of icons) {
      expect(icon.type).toBe('image/png')
      expect(pngSize(builtFile(icon.href)), icon.href).toBe(icon.sizes)
    }
  })
})

describe('테스트용 도구', () => {
  it('가짜 응답(msw)과 그 service worker가 빌드 결과에 들어가지 않는다', () => {
    const files = readdirSync(outDir, { recursive: true, encoding: 'utf8' })
    expect(files.filter((file) => file.includes('mockServiceWorker'))).toEqual([])
    const scripts = files.filter((file) => file.endsWith('.js'))
    expect(scripts).not.toHaveLength(0)
    for (const script of scripts) expect(builtFile(`/${script}`).toString()).not.toMatch(/mockServiceWorker|\[MSW\]/)
  })
})
