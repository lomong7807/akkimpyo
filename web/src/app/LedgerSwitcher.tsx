import { lazy, Suspense, useState } from 'react'
import Icon from '../components/Icon'
import { CaretDown } from '../components/icons'
import styles from './LedgerSwitcher.module.css'

/** 펼친 판. 누를 때 싣는다(첫 화면 JS, #669) */
const LedgerPanel = lazy(() => import('../features/ledgers/LedgerPanel'))

interface LedgerSwitcherProps {
  name: string
  /** 장부를 바꾼 뒤 갈 주소(LedgerPanel) */
  afterSwitch: string
  /** 볼 수 없게 된 장부의 N-02(1)를 보이는 중이다. 이름 대신 "장부 고르기"다 */
  denied: boolean
}

/**
 * 장부 전환기(B-02, 00-common 6.3). 휴대폰 배치는 주 화면 상단 바 왼쪽, 넓은 화면은 사이드바 맨 위. 누르면 판이 열린다.
 * 바꾼 뒤에는 토스트 없이 화면 읽기에만 알린다(LedgerPanel).
 */
export default function LedgerSwitcher({ name, afterSwitch, denied }: LedgerSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  return (
    <>
      <button
        type="button"
        className={styles.switcher}
        aria-label={denied ? undefined : `장부 바꾸기, 지금 ${name}`}
        aria-expanded={open}
        onClick={() => {
          setLoaded(true)
          setOpen(!open)
        }}
      >
        <span className={styles.name}>{denied ? '장부 고르기' : name}</span>
        <Icon icon={CaretDown} size={20} />
      </button>
      {loaded && (
        <Suspense>
          <LedgerPanel open={open} onClose={() => setOpen(false)} afterSwitch={afterSwitch} denied={denied} />
        </Suspense>
      )}
    </>
  )
}
