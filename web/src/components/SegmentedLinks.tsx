import type { To } from 'react-router'
import { Link } from './Link'
import { segmentMark } from './segmentMark'
import choice from './SegmentedChoice.module.css'
import styles from './SegmentedLinks.module.css'

interface SegmentedLinksProps {
  /** 칸. 적은 순서대로 같은 폭으로 놓인다. `to`가 없는 칸이 지금 화면이다 */
  items: readonly { label: string; to?: To; state?: unknown }[]
}

/**
 * 화면을 바꾸는 유형 고르기 모양의 전환(내역의 목록 | 달력, guide 9.3·B-6). 고르기(SegmentedChoice)와 모양이 같고, 다른 칸은
 * 그 화면으로 가는 링크, 지금 화면의 칸은 aria-current="page"인 글이다. 고른 표시도 고르기와 같은 것이다(segmentMark).
 * 옮기면 내용이 겹쳐 바뀐다(탭 움직임, guide 7.3 목록 ↔ 달력, #772). 뒤로 오면 같은 움직임이다(app/ScreenMotion).
 */
export default function SegmentedLinks({ items }: SegmentedLinksProps) {
  return (
    <div
      className={choice.box}
      style={segmentMark(
        items.findIndex(({ to }) => to === undefined),
        items.length,
      )}
    >
      {items.map(({ label, to, state }) =>
        to === undefined ? (
          <span key={label} aria-current="page" className={`${choice.option} ${styles.item}`}>
            {label}
          </span>
        ) : (
          <Link key={label} to={to} state={state} motion="tab" className={`${choice.option} ${styles.item} ${styles.link}`}>
            {label}
          </Link>
        ),
      )}
    </div>
  )
}
