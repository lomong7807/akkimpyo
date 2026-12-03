import type { CSSProperties } from 'react'

/**
 * 고르는 칸 상자(SegmentedChoice.module.css의 .box)에 줄 고른 표시의 자리(guide 7.3 고르는 칸).
 * 표시(.box::before)는 칸 하나의 크기로 그려지고 고른 칸의 번호만큼 transform으로 옮겨 가므로, 칸 위치를 재지 않는다.
 * 고르기(SegmentedChoice)와 전환(SegmentedLinks)이 함께 쓴다. 고른 칸이 없으면(-1) 표시는 상자 밖에 놓여 잘린다.
 */
export function segmentMark(index: number, count: number): CSSProperties {
  return { '--segment-index': index, '--segment-count': count } as CSSProperties
}
