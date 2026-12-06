import { createHash } from 'node:crypto'

/*
 * 배포 빌드의 이름 규칙(#692). 첫 화면 JS에는 따로 싣는 조각의 미리 받기 목록(조각 파일 이름 약 110개)과 첫 묶음이 쓰는
 * CSS 모듈 클래스 이름(약 320개)이 글자로 들어 있어, 이름을 줄이면 동작은 같고 첫 화면 JS만 준다(architect #102).
 * 첫 화면 파일(index와 첫 묶음 initial), 글꼴, 그림의 이름과 /assets/ 경로, 확장자는 그대로다.
 * 개발 서버도 같은 클래스 이름을 쓴다. vitest는 자기 규칙(css.modules.classNameStrategy 'stable')을 써서 테스트의 선택자와 상관없다.
 */

/** 이름을 남기는 첫 화면 파일. entry(src/main.tsx)는 'index', 첫 묶음은 vite.config.ts의 'initial'이다 */
const FIRST_SCREEN = new Set(['index', 'initial'])

/** 따로 싣는 JS 조각은 내용 해시만 남긴다(기본값 'assets/[name]-[hash].js'). entry는 entryFileNames를 따라 이름이 그대로다 */
export function chunkFileName({ name }: { name: string }): string {
  return FIRST_SCREEN.has(name) ? 'assets/[name]-[hash].js' : 'assets/[hash].js'
}

/** 따로 싣는 조각의 CSS도 내용 해시만 남긴다. 첫 화면 CSS, 글꼴, 그림은 기본값처럼 원래 이름을 남긴다 */
export function assetFileName({ names }: { names: readonly string[] }): string {
  const css = names.some((name) => name.endsWith('.css'))
  const firstScreen = names.some((name) => FIRST_SCREEN.has(name.replace(/\.css$/, '')))
  return css && !firstScreen ? 'assets/[hash][extname]' : 'assets/[name]-[hash][extname]'
}

/**
 * CSS 모듈 클래스 이름 `_이름_해시`. 해시는 그 CSS 파일 내용의 SHA-256을 36진수 5자로 줄인 것이다(postcss-modules 기본값과
 * 같은 모양과 크기). 기본값 끝의 줄 번호만 뺐다. 한 파일 안에서 클래스 이름은 겹치지 않으므로 줄 번호가 없어도 겹치지 않는다.
 * 두 파일의 내용이 같으면 이름도 같지만 규칙도 같아 화면이 달라지지 않는다. 다른 두 파일의 해시가 겹칠 위험은 받아들였다(architect).
 */
export function scopedClassName(name: string, _filename: string, css: string): string {
  const digest = createHash('sha256').update(css).digest()
  return `_${name}_${(digest.readUIntBE(0, 6) % 36 ** 5).toString(36).padStart(5, '0')}`
}
