import styles from './AppMark.module.css'

/**
 * 앱 표식(guide 10.2, 시안 E E-7): 앱 아이콘과 "아낌표". 휴대폰 홈 상단 바 왼쪽과 넓은 화면 사이드바 맨 위에 둔다.
 * 누를 수 없다. 아이콘은 장식이라 빈 대체 글이고 화면 읽기는 글자를 읽는다. 크기 속성으로 받기 전에도 자리를 잡는다.
 */
export default function AppMark({ className }: { className: string }) {
  return (
    <div className={`${styles.mark} ${className}`}>
      <img className={styles.icon} src="/icons/icon-192.png" alt="" width="28" height="28" />
      아낌표
    </div>
  )
}
