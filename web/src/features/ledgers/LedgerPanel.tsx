import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { sessionUserId } from '../../api/session'
import Icon from '../../components/Icon'
import { Check } from '../../components/icons'
import Overlay from '../../components/Overlay'
import Skeleton, { SkeletonBar } from '../../components/Skeleton'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { deviceKey } from '../me/deviceKey'
import type { Ledger, Me } from '../me/me'
import { roleText, useLedgerList } from './ledgers'
import { switchLedger } from './switchLedger'
import styles from './LedgerPanel.module.css'

interface LedgerPanelProps {
  open: boolean
  onClose: () => void
  /** 바꾼 뒤 갈 주소. 장부 단위 화면이면 지금 주소, 항목 화면이면 지금 탭의 첫 화면이다(6.3 판단 59) */
  afterSwitch: string
  /** 볼 수 없게 된 장부(N-02 (1))에서 열었다. 바꾸면 안내를 걷는다 */
  denied: boolean
}

/**
 * B-02의 펼친 판(1-1)과 장부 줄(1-2). 장부 전환기를 처음 누를 때 싣고 그 뒤로는 닫혀도 남는다.
 * 그래서 바꾼 뒤의 알림 자리도 여기 둔다(알림 자리가 글자보다 먼저 있어야 읽힌다).
 */
export default function LedgerPanel({ open, onClose, afterSwitch, denied }: LedgerPanelProps) {
  const [switched, setSwitched] = useState<string>()
  const current = useCurrentLedger()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const user = sessionUserId()
  const me = queryClient.getQueryData<Me>(['me']) ?? queryClient.getQueryData<Me>(deviceKey(user, 'me'))
  // 볼 수 없게 된 지금 장부는 고를 수 없으므로 빼고 보인다(N-02 (1), 판단 65)
  const ledgers = useLedgerList(me?.ledgers ?? [current])?.filter(({ id }) => !denied || id !== current.id)

  function choose(ledger: Ledger) {
    onClose()
    if (ledger.id === current.id || user === undefined) return
    switchLedger(queryClient, user, ledger.id)
    setSwitched(ledger.name)
    if (denied || afterSwitch !== pathname + search) void navigate(afterSwitch, { replace: denied })
  }

  function create() {
    onClose()
    void navigate('/ledgers/new')
  }

  return (
    <>
      <p role="status" className={styles.announcement}>
        {switched && `${switched} 장부로 바꿨어요`}
      </p>
      <Overlay open={open} onClose={onClose} aria-label="장부 바꾸기">
        <div className={styles.panel}>
          {ledgers ? (
            <ul className={styles.list}>
              {ledgers.map((ledger) => (
                <li key={ledger.id}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-current={ledger.id === current.id || undefined}
                    onClick={() => choose(ledger)}
                  >
                    <span className={styles.text}>
                      <span className={styles.name}>{ledger.name}</span>
                      <span className={styles.sub}>
                        {roleText(ledger.role)}
                        {ledger.memberCount !== undefined && ` · ${ledger.memberCount}명`}
                      </span>
                    </span>
                    {ledger.id === current.id && <Icon icon={Check} size={20} />}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Skeleton>
              {[0, 1, 2].map((index) => (
                <span key={index} className={styles.row}>
                  <span className={styles.text}>
                    <SkeletonBar kind="name" text="body" />
                    <SkeletonBar kind="name" text="caption" />
                  </span>
                </span>
              ))}
            </Skeleton>
          )}
          {/* 1-4 장부 만들기(L-02). 화면이 아직 없는 1-3, 1-5 줄은 두지 않는다(designer #623, 00-common 6.3) */}
          <hr className={styles.divider} />
          <button type="button" className={styles.row} onClick={create}>
            <span className={styles.action}>장부 만들기</span>
          </button>
        </div>
        <div className={styles.scrim} aria-hidden="true" />
      </Overlay>
    </>
  )
}
