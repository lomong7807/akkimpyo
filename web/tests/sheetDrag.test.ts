import { describe, expect, it } from 'vitest'
import { dragOffset, positionAt, releaseVelocity, returnVelocity, shouldClose, springPath } from '../src/components/sheetDrag'

/*
 * 시트 끌기의 판정(guide 7.3 "시트 끌기", 7.6, #774). 값은 토큰 값(7.1)을 넣어 본다: 닫히는 거리 0.3, 닫히는 속도 500px/s,
 * 스프링 반응 시간 200ms(--motion-sheet-duration), bounce 0, 위로 끌 때의 상한 24px(--motion-shift).
 */

const LIMITS = { distance: 0.3, velocity: 500 }
const SPRING = { duration: 200, bounce: 0 }

describe('끄는 동안 면의 자리', () => {
  it('아래로는 손가락을 그대로 따라온다', () => {
    expect(dragOffset(0, 24)).toBe(0)
    expect(dragOffset(60, 24)).toBe(60)
    expect(dragOffset(500, 0)).toBe(500)
  })

  it('위로는 저항이 생긴다. 끌수록 덜 따라오고 상한(--motion-shift)을 넘지 않는다', () => {
    const offsets = [-6, -24, -48, -200, -10000].map((distance) => dragOffset(distance, 24))
    expect(offsets[0]).toBeLessThan(0)
    expect(offsets[0]).toBeGreaterThan(-6)
    for (let i = 1; i < offsets.length; i++) expect(offsets[i]).toBeLessThan(offsets[i - 1])
    for (const offset of offsets) expect(offset).toBeGreaterThanOrEqual(-24)
  })

  it('상한이 0이면 위로는 움직이지 않는다(전체 화면 입력)', () => {
    expect(dragOffset(-100, 0)).toBe(0)
  })
})

describe('놓은 속도', () => {
  it('놓기 직전 100ms 안의 움직임으로 잰다(px/s, 아래가 +)', () => {
    expect(releaseVelocity([{ time: 0, y: 100 }, { time: 50, y: 120 }, { time: 100, y: 150 }])).toBe(500)
    const older = [{ time: 0, y: 0 }, { time: 150, y: 100 }]
    expect(releaseVelocity([...older, { time: 200, y: 100 }, { time: 250, y: 150 }, { time: 300, y: 200 }])).toBe(1000)
  })

  it('위로 움직이면 -다', () => {
    expect(releaseVelocity([{ time: 0, y: 300 }, { time: 50, y: 250 }])).toBe(-1000)
  })

  it('멈췄다가 놓으면 0이다', () => {
    expect(releaseVelocity([{ time: 0, y: 0 }, { time: 50, y: 100 }, { time: 300, y: 100 }])).toBe(0)
  })

  it('잴 것이 없으면 0이다', () => {
    expect(releaseVelocity([])).toBe(0)
    expect(releaseVelocity([{ time: 10, y: 100 }])).toBe(0)
    expect(releaseVelocity([{ time: 10, y: 100 }, { time: 10, y: 140 }])).toBe(0)
  })
})

describe('놓았을 때 닫을지(--motion-sheet-dismiss-distance, --motion-sheet-dismiss-velocity)', () => {
  const close = (offset: number, velocity: number) => shouldClose({ offset, velocity, height: 400 }, LIMITS)

  it('높이의 0.3을 넘겨 놓으면 닫힌다. 0.3까지는 돌아온다', () => {
    expect(close(121, 0)).toBe(true)
    expect(close(120, 0)).toBe(false)
  })

  it('짧게 끌어도 아래로 500px/s보다 빠르면 닫힌다', () => {
    expect(close(10, 501)).toBe(true)
    expect(close(10, 500)).toBe(false)
  })

  it('거리를 넘겼어도 위로 500px/s보다 빠르게 튕기면 돌아온다', () => {
    expect(close(300, -501)).toBe(false)
    expect(close(300, -500)).toBe(true)
  })
})

describe('놓은 뒤의 움직임(스프링, 시작 속도는 놓은 속도)', () => {
  const path = (from: number, to: number, velocity: number, spring = SPRING) => springPath({ from, to, velocity, ...spring })

  it('놓은 자리에서 시작해 목표에서 끝난다', () => {
    for (const [from, to] of [[100, 0], [228, 760]]) {
      const { points } = path(from, to, 0)
      expect(points[0]).toBe(from)
      expect(points.at(-1)).toBe(to)
    }
  })

  it('튀지 않는다. 위로 빠르게 놓아도 제자리를 넘지 않고, 닫힐 때는 목표를 넘지 않는다', () => {
    const back = path(10, 0, -1000)
    expect(Math.min(...back.points)).toBe(0)
    const away = path(300, 400, 5000)
    expect(Math.max(...away.points)).toBe(400)
    // bounce를 상한(0.15)까지 올려도 목표를 넘지 않는다
    expect(Math.min(...path(100, 0, -800, { duration: 200, bounce: 0.15 }).points)).toBe(0)
  })

  it('놓은 속도를 이어받는다: 아래로 놓고 돌아오면 조금 더 내려갔다가 오고, 빠르게 놓을수록 빨리 닫힌다', () => {
    expect(Math.max(...path(50, 0, 400).points)).toBeGreaterThan(50)
    expect(path(100, 0, -800).points[1]).toBeLessThan(path(100, 0, 0).points[1])
    expect(positionAt(path(50, 760, 3000), 50)).toBeGreaterThan(positionAt(path(50, 760, 0), 50))
  })

  it('돌아오기는 300ms 안, 닫힘은 남은 거리가 길어도 300ms 근처에서 끝난다(designer #774: 1~2px 꼬리는 받아들임)', () => {
    const back = path(100, 0, 0)
    expect(back.duration).toBeGreaterThan(200)
    expect(back.duration).toBeLessThan(300)
    const away = path(228, 760, 0)
    expect(away.duration).toBeGreaterThan(250)
    expect(away.duration).toBeLessThan(330)
    // 끝나기 50ms 전에는 이미 목표와 2px 안이다
    const nearEnd = positionAt(away, away.duration - 50)
    expect(760 - nearEnd).toBeLessThan(2)
  })

  it('이미 목표에 멈춰 있으면 움직이지 않는다', () => {
    expect(path(0, 0, 0)).toEqual({ points: [0], duration: 0 })
  })

  it('반응 시간이 0이면(움직임 줄이기, 배율 0) 바로 목표에 놓는다', () => {
    expect(path(100, 0, -800, { duration: 0, bounce: 0 })).toEqual({ points: [0], duration: 0 })
    expect(path(228, 760, 3000, { duration: 0, bounce: 0 })).toEqual({ points: [760], duration: 0 })
  })
})

describe('돌아올 때 이어받는 속도(designer #797)', () => {
  it('제자리이거나 그 위에서 놓으면 위쪽 속도는 버린다. 아래쪽 속도와 제자리 아래에서 놓은 위쪽 속도는 그대로다', () => {
    expect(returnVelocity(-23, -3000)).toBe(0)
    expect(returnVelocity(0, -2000)).toBe(0)
    expect(returnVelocity(-23, 400)).toBe(400)
    expect(returnVelocity(0, 400)).toBe(400)
    expect(returnVelocity(80, -800)).toBe(-800)
  })

  it('그래서 놓은 자리보다 위로 가지 않는다(전체 화면 입력은 0에서 놓으면 움직이지 않는다)', () => {
    for (const [from, velocity] of [[-23, -3000], [-5, -2000], [0, -2000]]) {
      const { points } = springPath({ from, to: 0, velocity: returnVelocity(from, velocity), ...SPRING })
      expect(Math.min(...points)).toBe(from)
    }
    expect(springPath({ from: 0, to: 0, velocity: returnVelocity(0, -2000), ...SPRING })).toEqual({ points: [0], duration: 0 })
  })
})

describe('움직이는 중의 자리', () => {
  it('점 사이는 곧게 잇고, 앞뒤 밖은 처음과 끝이다', () => {
    const path = { points: [0, 10, 40], duration: 100 }
    expect(positionAt(path, -5)).toBe(0)
    expect(positionAt(path, 25)).toBe(5)
    expect(positionAt(path, 75)).toBe(25)
    expect(positionAt(path, 200)).toBe(40)
    expect(positionAt({ points: [7], duration: 0 }, 0)).toBe(7)
  })
})
