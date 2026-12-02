import styles from './SegmentedChoice.module.css'

/**
 * 유형 고르기를 그리기 전의 자리(#251). 같은 높이를 보이지 않게 비워 두어 고르기가 나타날 때 아래 내용이 밀리지 않는다.
 * 고르기와 같은 틀·상자·칸의 CSS로 칸 수만큼 빈 칸을 두어, 글자를 키워 틀이 18em보다 좁으면 고르기처럼 세로로 쌓인다(#531).
 * 칸에는 글자가 없으므로 칸 글자가 두 줄로 내려가는 고르기에는 쓰지 않는다.
 * 따로 싣는 화면의 틀이 쓰므로 첫 화면 JS에 든다. 고르기(SegmentedChoice)는 화면 조각에 남게 파일을 나눈다(#355).
 */
export function SegmentedChoiceSpace({ count }: { /** 고르기의 칸 수 */ count: number }) {
  return (
    <div aria-hidden="true" className={styles.frame}>
      <div className={`${styles.box} ${styles.space}`}>
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={styles.option} />
        ))}
      </div>
    </div>
  )
}
