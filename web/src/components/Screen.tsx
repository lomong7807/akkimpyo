import { use, useId, type ReactNode } from 'react'
import AppMark from './AppMark'
import { Button } from './Button'
import layout from './layout.module.css'
import { CaretLeft } from './icons'
import { SCREEN_TITLE_ID } from './screenTitle'
import { ShellContext } from './ShellContext'
import { InPaneContext, SidePaneContext } from './sidePane'
import { useGoBack } from './useGoBack'
import styles from './Screen.module.css'

interface MainScreenProps {
  /**
   * 화면 이름. 탭의 첫 화면이 준다. 상단 바가 아니라 내용 맨 위에 h1, `text-title`로 보인다(00-common 6.1 판단 53, 시안 D D-2).
   * 내리면 내용과 함께 올라간다. 없으면(N 그룹, 예외 화면) 이름을 그리지 않는다.
   */
  title?: string
  /** 어느 폭이든 이름을 화면 읽기에만 둔다(홈, 통계, 이벤트, 더보기. 시안 E E-1). 아니면 휴대폰 배치에서만 보이고 넓은 화면은 화면 읽기에만 둔다 */
  titleHidden?: boolean
  /** 상단 바 왼쪽에 앱 표식을 두고 장부 전환기는 오른쪽 동기화 상태 앞으로 민다(홈 C-01만, 시안 E E-7) */
  mark?: boolean
  children: ReactNode
}

/** 주 화면: 탭의 첫 화면과 N 그룹. 상단 바 왼쪽에 장부 전환기(B-02)를 둔다. */
export function MainScreen({ title, titleHidden, mark, children }: MainScreenProps) {
  const { ledger, band, syncStatus } = use(ShellContext)
  return (
    <>
      <header className={`${layout.contentWidth} ${styles.topBar} ${styles.ledgerBar}`}>
        {mark && <AppMark className={styles.mark} />}
        {ledger}
        {syncStatus && <div className={styles.sync}>{syncStatus}</div>}
      </header>
      {band}
      <Content>
        {title && <h1 className={titleHidden ? `${styles.screenTitle} ${styles.titleHidden}` : styles.screenTitle}>{title}</h1>}
        {children}
      </Content>
    </>
  )
}

/** 탭 첫 화면의 틀을 이름과 함께 만든다. 따로 싣는 화면이 코드를 받는 동안에도 같은 이름을 같은 모양(titleHidden)으로 둔다. */
export function mainScreen(title: string, titleHidden = false) {
  return function MainScreenWithTitle({ children }: { children: ReactNode }) {
    return (
      <MainScreen title={title} titleHidden={titleHidden}>
        {children}
      </MainScreen>
    )
  }
}

interface TitleBarProps {
  title: string
  /** 앞서 본 화면이 없을 때(주소를 바로 연 경우) "뒤로"가 가는 주소 */
  parent: string
  /** 오른쪽 끝에 두는 화면의 글자 버튼 */
  action?: ReactNode
  /** 넓은 화면에서 가운데 720px로 모으지 않고 내용 영역 전체 폭을 쓴다. 두 칸 하위 화면(달력 D-02)만 쓴다(00-common 2.5). */
  fullWidth?: boolean
}

/** 하위 화면: 목록에서 들어간 상세, 설정, 관리 화면. 상단 바에 "뒤로"와 화면 이름을 둔다. */
export function SubScreen({ children, ...titleBarProps }: TitleBarProps & { children: ReactNode }) {
  const inPane = use(InPaneContext)
  const split = use(SidePaneContext) !== undefined
  if (inPane) {
    return (
      <PaneScreen title={titleBarProps.title} action={titleBarProps.action}>
        {children}
      </PaneScreen>
    )
  }
  // 두 칸 하위 화면(G-01)이면 이름 줄과 두 칸이 내용 영역 전체 폭을 쓴다
  return (
    <>
      <TitleBar {...titleBarProps} fullWidth={titleBarProps.fullWidth || split} />
      <Content fullWidth={titleBarProps.fullWidth || split}>{children}</Content>
    </>
  )
}

/**
 * 내용 자리. 넓은 화면의 두 칸 화면(D-01, G-01)이면 목록 칸과 오른쪽 칸으로 나눈다(00-common 2.5, L-10).
 * 내역(D-01, 주 화면)은 본문 폭(60rem) 안에서 나누고(guide 10.10 B-4), 두 칸 하위 화면(G-01)은 내용 영역 전체 폭을 나눈다.
 * 오른쪽 칸은 목록 칸 뒤에 둔다. 초점과 화면 읽기 순서도 목록 다음이다.
 */
function Content({ fullWidth, children }: { fullWidth?: boolean; children: ReactNode }) {
  const pane = use(SidePaneContext)
  if (pane === undefined) return <main className={`${widthOf(fullWidth)} ${styles.content}`}>{children}</main>
  return (
    <main className={`${widthOf(fullWidth)} ${styles.content} ${styles.split}`}>
      <div className={styles.listPane}>{children}</div>
      <div className={styles.sidePane}>{pane}</div>
    </main>
  )
}

/** 오른쪽 칸 안의 하위 화면(D-06 넓은 화면). "뒤로" 없이 화면 이름(h2, 목록의 h1 아래)과 화면별 버튼만 머리에 둔다. */
function PaneScreen({ title, action, children }: Pick<TitleBarProps, 'title' | 'action'> & { children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={styles.paneScreen}>
      <div className={styles.paneHead}>
        <h2 id={titleId} className={`${styles.title} ${styles.paneTitle}`}>
          {title}
        </h2>
        {action && <div className={styles.action}>{action}</div>}
      </div>
      {children}
    </section>
  )
}

function widthOf(fullWidth = false): string {
  return fullWidth ? `${layout.contentWidth} ${layout.fullWidth}` : layout.contentWidth
}

/** 하위 화면의 상단 바. 내용의 배치가 다른 화면은 이것만 쓴다. */
export function TitleBar({ title, parent, action, fullWidth }: TitleBarProps) {
  const goBack = useGoBack(parent)
  const { band, syncStatus } = use(ShellContext)
  return (
    <>
      <header className={`${widthOf(fullWidth)} ${styles.topBar} ${styles.titleBar}`}>
        <div className={styles.back}>
          <Button kind="icon" icon={CaretLeft} aria-label="뒤로" onClick={goBack} />
        </div>
        {/* 화면이 내용을 바꿔 초점이 갈 곳을 잃으면 제목으로 옮긴다(focusScreenTitle). 탭 순서에는 들지 않는다 */}
        <h1 id={SCREEN_TITLE_ID} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        {/* 화면별 버튼의 왼쪽(6.1). 넓은 화면에서는 사이드바에 있다 */}
        {syncStatus && <div className={`${styles.sync} ${styles.subSync}`}>{syncStatus}</div>}
        {action && <div className={styles.action}>{action}</div>}
      </header>
      {band}
    </>
  )
}
