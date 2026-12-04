import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Running } from './foldMotion'
import styles from './FoldingItems.module.css'

/*
 * 목록 항목이 들어오고 빠지는 움직임(guide 7.3 "저장 뒤 새 줄"·"줄 삭제", 7.7의 공통 컴포넌트, #773). 내역(D-01)의 날짜 카드와
 * 거래 줄이 쓴다.
 * - 처음 받은 항목은 그대로 둔다. 화면에 들어올 때 차례로 나타나지 않는다(7.5).
 * - 그 뒤 새로 온 항목은 제자리에서 높이 0부터 펴지며 들어오고 아래 항목이 밀린다(slow, enter).
 * - 빠진 항목은 그 자리에 남아 흐려지며 접히고 아래 항목이 올라온 뒤 없어진다(slow, exit). 접히는 동안은 누를 수 없고(inert)
 *   화면 읽기에 없다.
 * - 접히는 중에 다시 들어오면(되돌리기) 그 자리에서 되돌아 펴진다(7.2). 다 접힌 뒤 돌아오면 새 항목처럼 펴진다.
 * - 쓰는 쪽이 still을 켠 렌더에서 새로 온 항목은 그대로 놓이고 빠진 항목은 바로 없어진다. 사용자가 한 조작의 결과가 아닌
 *   바뀜이다(목록 끝에서 다음 쪽을 받은 때, 7.5, #793).
 * 높이는 grid-template-rows 0fr↔1fr을 Web Animations로 바꾸고 끝은 Animation.finished에 건다. 시간과 곡선은 토큰을 읽는다.
 * 움직임 줄이기(시간 토큰 0, 7.6), Web Animations가 없는 브라우저, 토큰을 읽지 못한 때는 바로 바뀐다.
 * 움직이는 코드(foldMotion)는 첫 화면 JS 밖의 조각이다. 목록을 처음 그린 뒤 받고, 받기 전에 바뀐 항목은 바로 바뀐다.
 */

let foldMotion: typeof import('./foldMotion') | undefined
let loading: Promise<void> | undefined

/** 움직이는 조각을 한 번 받아 둔다. 받지 못하면 남기지 않고 다음에 그릴 때 다시 받는다 */
function loadFoldMotion() {
  loading ??= import('./foldMotion').then(
    (chunk) => void (foldMotion = chunk),
    () => void (loading = undefined),
  )
}

type Motion = 'still' | 'enter' | 'leave'

interface Entry<T> {
  key: string
  /** 빠지는 항목은 빠지기 전 마지막 값이다 */
  item: T
  motion: Motion
}

interface FoldingItemsProps<T> {
  /** 새 배열이 오면 항목을 다시 맞춘다. 쓰는 쪽은 useMemo 등으로 바뀔 때만 새 배열을 넘긴다 */
  items: readonly T[]
  /** 항목마다 다른 값. 같은 값이면 같은 항목으로 보고 움직이지 않는다 */
  keyOf: (item: T) => string
  /** 감쌀 요소. 목록(ul) 안이면 li다 */
  as?: 'li' | 'div'
  /**
   * 켜진 렌더에서 바뀐 것은 움직이지 않는다. 새로 온 항목은 바로 놓이고 빠진 항목은 바로 없어진다. 이미 펴지거나 접히던 항목은
   * 하던 것을 이어 간다. 쓰는 쪽은 바뀐 항목을 넘기는 그 렌더에만 켠다(목록 끝에서 다음 쪽을 받은 때, guide 7.5)
   */
  still?: boolean
  children: (item: T) => ReactNode
}

export default function FoldingItems<T>({ items, keyOf, as = 'div', still = false, children }: FoldingItemsProps<T>) {
  const [entries, left] = useEntries(items, keyOf, still)
  // 처음 그린 항목은 움직이지 않으므로 그린 뒤에 받는다
  useEffect(loadFoldMotion, [])
  return entries.map(({ key, item, motion }) => (
    <Fold key={key} as={as} motion={motion} onLeft={() => left(key)}>
      {children(item)}
    </Fold>
  ))
}

/** 받은 항목에 빠지는 중인 항목을 제자리에 끼운 차례. left(key)는 다 접힌 항목을 뺀다 */
function useEntries<T>(items: readonly T[], keyOf: (item: T) => string, still: boolean) {
  const [state, setState] = useState(() => ({
    items,
    entries: items.map((item): Entry<T> => ({ key: keyOf(item), item, motion: 'still' })),
  }))
  let { entries } = state
  // 받은 항목이 바뀌면 그리는 중에 맞춘다(React의 "props가 바뀔 때 state 맞추기")
  if (state.items !== items) {
    entries = merged(state.entries, items, keyOf, still)
    setState({ items, entries })
  }
  const left = (key: string) =>
    setState((now) => ({ ...now, entries: now.entries.filter((entry) => entry.key !== key || entry.motion !== 'leave') }))
  return [entries, left] as const
}

/**
 * 새 항목과 돌아온 항목은 들어오고, 빠진 항목은 앞에 있던 항목 바로 뒤에 남아 빠진다. 그대로인 항목은 하던 것을 이어 간다.
 * still이면 새 항목은 그대로 놓이고 새로 빠진 항목은 남기지 않는다
 */
function merged<T>(before: Entry<T>[], items: readonly T[], keyOf: (item: T) => string, still: boolean): Entry<T>[] {
  const previous = new Map(before.map((entry) => [entry.key, entry]))
  const arrived: Motion = still ? 'still' : 'enter'
  const next = items.map((item): Entry<T> => {
    const key = keyOf(item)
    const motion = previous.get(key)?.motion
    return { key, item, motion: motion === undefined ? arrived : motion === 'leave' ? 'enter' : motion }
  })
  const present = new Set(next.map(({ key }) => key))
  // 빠진 항목을 앞에 있던(남은) 항목의 key 뒤에 모은다. 맨 앞이면 undefined 뒤다
  const after = new Map<string | undefined, Entry<T>[]>()
  let anchor: string | undefined
  for (const entry of before) {
    if (present.has(entry.key)) {
      anchor = entry.key
      continue
    }
    if (still && entry.motion !== 'leave') continue
    after.set(anchor, [...(after.get(anchor) ?? []), entry.motion === 'leave' ? entry : { ...entry, motion: 'leave' }])
  }
  return [...(after.get(undefined) ?? []), ...next.flatMap((entry) => [entry, ...(after.get(entry.key) ?? [])])]
}

interface FoldProps {
  as: 'li' | 'div'
  motion: Motion
  onLeft: () => void
  children: ReactNode
}

function Fold({ as: Tag, motion, onLeft, children }: FoldProps) {
  const element = useRef<HTMLLIElement & HTMLDivElement>(null)
  const running = useRef<Running>(undefined)
  const left = useEffectEvent(onLeft)
  const leaving = motion === 'leave'

  // 그리기 전에 건다. 들어오는 항목이 펴진 채 한 번 보이지 않고, 바로 빠지는 항목이 남아 보이지 않는다
  useLayoutEffect(() => {
    if (motion === 'still') return
    const target = element.current!
    const leave = motion === 'leave'
    running.current = foldMotion?.move(target, leave, running.current)
    const animation = running.current?.animation
    if (!animation) {
      if (leave) left()
      return
    }
    let current = true
    animation.finished.then(
      () => {
        if (!current) return
        // 다 접혔다. 끝난 접힘(0fr을 붙듦)은 그대로 둔다. 빠지기 전 같은 렌더에 다시 들어오면 move가 그것을 떼고 새로 건다
        if (leave) return left()
        // 다 펴졌다. 움직임이 붙들던 값을 떼고 자르기를 멈춘다
        running.current = undefined
        animation.cancel()
        delete target.dataset.folding
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [motion])

  return (
    <Tag ref={element} className={styles.fold} inert={leaving} aria-hidden={leaving || undefined}>
      <div className={styles.content}>{children}</div>
    </Tag>
  )
}
