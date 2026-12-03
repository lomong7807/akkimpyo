import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('src/api/sessionMarks.ts', () => {
  it('다른 모듈을 불러오지 않는다', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/api/sessionMarks.ts'), 'utf8')
    const imports = source.split('\n').filter((line) => /^\s*(import\b|export\b[^=]*\bfrom\b)/.test(line) || /\bimport\s*\(/.test(line) || /\brequire\s*\(/.test(line))
    expect(
      imports,
      'src/api/sessionMarks.ts에 import가 생겼다. tests/support/sessionTab.ts의 otherTabMarks가 ?tab=n 주소로 이 모듈만 따로 실어 다른 탭을 흉내 내므로, 상태를 가진 모듈을 불러오면 두 탭이 그 상태를 나눠 쓰고 테스트가 조용히 통과한다. 불러오는 모듈이 필요하면 otherTabMarks의 방식을 먼저 고친다.',
    ).toEqual([])
  })
})
