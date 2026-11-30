import choice from './SegmentedChoice.module.css'
import styles from './SegmentedLinks.module.css'

/**
 * 전환(SegmentedLinks)을 그리기 전의 자리(#251). 같은 글자의 칸을 보이지 않게 두어 전환이 나타날 때 옆의 달 이름이 밀리지 않는다.
 * 따로 싣는 화면의 틀이 쓰므로 첫 화면 JS에 든다. 전환은 화면 조각에 남게 파일을 나눈다(#355).
 */
export function SegmentedLinksSpace({ labels, current }: { labels: readonly string[]; current: string }) {
  return (
    <div aria-hidden="true" className={`${choice.box} ${choice.space}`}>
      {labels.map((label) => (
        <span
          key={label}
          aria-current={label === current ? 'page' : undefined}
          className={`${choice.option} ${styles.item}`}
        >
          {label}
        </span>
      ))}
    </div>
  )
}
