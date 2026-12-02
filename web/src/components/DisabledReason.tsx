import styles from './DisabledReason.module.css'

/**
 * 버튼을 누를 수 없는 까닭 한 줄(00-common 4.3·4.4, 5.1). 그 버튼 바로 위에 둔다. 생기고 바뀔 때 화면 읽기에 알린다.
 * 매초 바뀌는 줄(남은 초)은 `announce={false}`로 두고 화면이 처음과 끝만 따로 알린다(designer #508).
 * `text-caption`, `color-text-secondary`.
 */
export default function DisabledReason({ children, announce = true }: { children: string; announce?: boolean }) {
  return (
    <p role={announce ? 'status' : undefined} className={styles.reason}>
      {children}
    </p>
  )
}
