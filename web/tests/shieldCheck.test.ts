import { describe, expect, it, vi } from 'vitest'
import { failOnLeftShields, SHIELD } from './support/shieldCheck'
import { readWebFile } from './support/webFile'

/*
 * 파일 끝 덮개 검사(tests/support/shieldCheck.ts, 8절 4, #276). 이 파일은 공용 시계를 켜지 않는다. 덮개는 pressGuard가 두는 것과
 * 같은 꼴(body 바로 아래, CSS 모듈이 바꾼 shield 클래스)로 직접 둔다.
 */

function leaveShield() {
  const shield = document.createElement('div')
  shield.className = '_shield_a1b2c'
  document.body.append(shield)
  return shield
}

describe('파일 끝 덮개 검사', () => {
  it('남은 덮개를 치우고, 파일과 남긴 테스트의 이름으로 실패한다', () => {
    leaveShield()
    expect(() => failOnLeftShields()).toThrow(
      /^덮개가 남았다\(.*tests\/shieldCheck\.test\.ts\): 파일 끝 덮개 검사 > 남은 덮개를 치우고, 파일과 남긴 테스트의 이름으로 실패한다$/,
    )
    expect(document.querySelector(SHIELD)).toBeNull()
  })

  it('남은 덮개가 없으면 실패하지 않는다', () => {
    expect(() => failOnLeftShields()).not.toThrow()
  })

  it('가짜 시계면 누름을 막는 시간을 보내 걷히는 덮개는 걷고 실패하지 않는다', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    try {
      const shield = leaveShield()
      setTimeout(() => shield.remove(), 300)
      expect(() => failOnLeftShields()).not.toThrow()
      expect(document.querySelector(SHIELD)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('모든 테스트 파일의 setup이 덮개를 지켜보고 파일 끝에 이 검사를 건다', () => {
    const setup = readWebFile('tests/support/setup.ts')
    expect(setup).toMatch(/^\s*watchShields\(\)$/m)
    expect(setup).toMatch(/^\s*afterAll\(failOnLeftShields\)$/m)
    expect(readWebFile('vite.config.ts')).toMatch(/setupFiles:.*tests\/support\/setup\.ts/)
  })
})
