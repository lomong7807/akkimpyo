/*
 * 시트 끌기의 판정(guide 7.3 "시트 끌기", #774). 화면과 떨어진 계산만 둔다. 값은 부르는 쪽이 토큰(motionToken)에서 읽어 넘긴다.
 * 아래가 +인 px, 시간은 ms, 속도는 px/s다.
 */

/** 놓은 속도를 재는 창. 놓기 직전 이만큼 안의 움직임만 본다(Android VelocityTracker와 같다). 재는 방법이라 토큰이 아니다(designer #774) */
const VELOCITY_WINDOW_MS = 100
/** 스프링이 목표와 이만큼 안에 들면 끝낸다. 재는 방법이라 토큰이 아니다(designer #774) */
const REST_PX = 0.5
/** 스프링 반응 시간 하나를 나누는 점 수. 이 점들을 Web Animations 키프레임으로 곧게 잇는다 */
const POINTS_PER_DURATION = 30

/**
 * 손가락이 끈 거리(`distance`)에서 면이 놓일 자리. 아래로는 그대로 따라온다. 위로는 끌수록 덜 따라오며 `upLimit`에 다가가고
 * 넘지 않는다(저항). `upLimit`이 0이면 위로는 움직이지 않는다.
 */
export function dragOffset(distance: number, upLimit: number): number {
  if (distance >= 0) return distance
  if (!(upLimit > 0)) return 0
  return -upLimit * (1 - Math.exp(distance / upLimit))
}

export interface PointerSample {
  /** 이벤트의 timeStamp(ms) */
  time: number
  y: number
}

/** 차례로 받은 포인터 자리에서 마지막 자리의 속도. 마지막 전 창 안에 다른 자리가 없으면(멈췄다 놓음) 0이다. */
export function releaseVelocity(samples: readonly PointerSample[]): number {
  const last = samples.at(-1)
  const first = samples.find(({ time }) => last && last.time - time <= VELOCITY_WINDOW_MS)
  if (!last || !first || last.time <= first.time) return 0
  return ((last.y - first.y) / (last.time - first.time)) * 1000
}

/**
 * 놓았을 때 닫을지. 높이의 `distance` 비율을 넘었거나 아래로 `velocity`보다 빠르면 닫는다. 위로 `velocity`보다 빠르게 튕겼으면
 * 거리를 넘었어도 돌아온다(designer #774, 닫으려다 마음을 바꾼 손짓).
 */
export function shouldClose(
  release: { offset: number; velocity: number; height: number },
  limits: { distance: number; velocity: number },
): boolean {
  if (release.velocity < -limits.velocity) return false
  return release.offset > release.height * limits.distance || release.velocity > limits.velocity
}

/**
 * 제자리로 돌아올 때 스프링이 이어받는 속도. 제자리이거나 그 위(위로 저항 중)에서 놓았으면 위쪽 속도는 버려 놓은 자리보다 위로 가지
 * 않는다(designer #797). 손가락은 저항받는 면보다 빨라 그대로 넘기면 `--motion-shift`를 넘거나 위로 움직이지 않는 화면이 올라간다.
 */
export function returnVelocity(offset: number, velocity: number): number {
  return offset <= 0 ? Math.max(velocity, 0) : velocity
}

export interface SpringPath {
  /** 같은 간격의 시각마다 면의 자리. 처음은 놓은 자리, 끝은 목표다 */
  points: number[]
  /** 처음부터 끝까지 걸리는 시간(ms) */
  duration: number
}

/**
 * 놓은 자리(`from`)에서 놓은 속도로 시작해 목표(`to`)로 가는 스프링(guide 7.7). SwiftUI spring(duration:bounce:)와 같은 정의다:
 * 고유 진동수 2π/duration, 감쇠비 1 − bounce. 목표와 0.5px 안에 들면 끝난다. 튀지 않게 목표를 넘으면 그 자리에서 끝낸다
 * (돌아올 때 제자리 위로 가지 않고, 닫힐 때 화면 밖에서 끝난다, designer #774). duration이 0이면(움직임 줄이기) 바로 목표다.
 */
export function springPath(move: { from: number; to: number; velocity: number; duration: number; bounce: number }): SpringPath {
  const { from, to, velocity, duration } = move
  if (!(duration > 0) || (from === to && velocity === 0)) return { points: [to], duration: 0 }
  const seconds = duration / 1000
  const omega = (2 * Math.PI) / seconds
  const damping = 1 - Math.min(Math.max(move.bounce, 0), 0.99)
  const start = from - to
  const side = Math.sign(start)
  const displacement = springOf(start, velocity, omega, damping)
  const step = seconds / POINTS_PER_DURATION

  const points = [from]
  // 넉넉한 끝(반응 시간의 10배). 0.5px 안에 들거나 목표를 넘으면 그 전에 끝난다
  for (let index = 1; index <= POINTS_PER_DURATION * 10; index++) {
    const { position, envelope, settling } = displacement(index * step)
    if (position * side <= 0 && side !== 0) break
    if (settling && envelope < REST_PX) break
    points.push(to + position)
  }
  points.push(to)
  return { points, duration: (points.length - 1) * step * 1000 }
}

/** 목표에서 떨어진 거리(position), 그 거리가 넘을 수 없는 한계(envelope), 한계가 줄고 있는지(settling). t는 초 */
function springOf(start: number, velocity: number, omega: number, damping: number) {
  if (damping >= 1) {
    const rate = velocity + omega * start
    // 한계 (|start| + |rate|·t)·e^(−ωt)는 이때까지 커지고 그 뒤로 준다
    const peak = rate === 0 ? 0 : 1 / omega - Math.abs(start / rate)
    return (t: number) => {
      const decay = Math.exp(-omega * t)
      return {
        position: (start + rate * t) * decay,
        envelope: (Math.abs(start) + Math.abs(rate) * t) * decay,
        settling: t >= peak,
      }
    }
  }
  const damped = omega * Math.sqrt(1 - damping * damping)
  const sine = (velocity + damping * omega * start) / damped
  const size = Math.hypot(start, sine)
  return (t: number) => {
    const decay = Math.exp(-damping * omega * t)
    return {
      position: decay * (start * Math.cos(damped * t) + sine * Math.sin(damped * t)),
      envelope: decay * size,
      settling: true,
    }
  }
}

/** 움직임이 `elapsed`ms 지났을 때의 자리. 점 사이는 곧게 잇는다(키프레임과 같다). */
export function positionAt(path: SpringPath, elapsed: number): number {
  const { points, duration } = path
  if (points.length === 1 || elapsed <= 0) return points[0]
  if (elapsed >= duration) return points.at(-1)!
  const at = (elapsed / duration) * (points.length - 1)
  const index = Math.floor(at)
  return points[index] + (points[index + 1] - points[index]) * (at - index)
}
