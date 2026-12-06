import { useState } from 'react'
import { ConfirmQuestion } from '../../components/ConfirmDialog'
import DialogFrame from '../../components/DialogFrame'
import OptionList, { type PickerSection } from '../../components/OptionList'
import StatusChip from '../../components/StatusChip'
import { towardParticle } from '../../lib/particle'
import { useConnection } from '../connection/useConnection'
import { groupEvents, ledgerNow, periodText } from './eventPeriod'
import type { LedgerEvent } from './events'
import type { EventTransaction } from './eventTransactions'
import styles from './EventDetail.module.css'

interface EventPickerProps {
  open: boolean
  item: EventTransaction
  events: LedgerEvent[]
  onClose: () => void
  /** 고른 이벤트. 다른 이벤트에서 옮기는 것이면 확인한 뒤다 */
  onPick: (event: LedgerEvent) => void
}

const GROUPS = [
  ['ongoing', '진행 중'],
  ['upcoming', '예정'],
  ['past', '지난 것'],
] as const

/**
 * 이벤트 고르기 판(D-06 (13), 0.8, 00-common 5.4). 진행 중·예정·지난 것 묶음이고 줄마다 이름과 기간, 지금 속한 이벤트에 "지금"이다.
 * 하나를 누르면 직접 포함이다. 지금 다른 이벤트에 속해 있으면 같은 틀 안에서 옮기기를 묻는다(F-408).
 * 열린 채 연결이 끊기면 줄을 고를 수 없고 목록 위에 까닭을 쓴다(D-06 네트워크 오류).
 */
export default function EventPicker({ open, item, events, onClose, onPick }: EventPickerProps) {
  const online = useConnection() === 'online'
  const [moving, setMoving] = useState<LedgerEvent>()
  const now = ledgerNow()
  const groups = groupEvents(events, `${now.date}T${now.time}`)
  const sections: PickerSection[] = GROUPS.filter(([key]) => groups[key].length > 0).map(([key, heading]) => ({
    heading,
    options: groups[key].map((event) => ({
      value: event.id,
      label: event.name,
      description: periodText(event, now.date),
      badge: event.id === item.event?.id ? <StatusChip>지금</StatusChip> : undefined,
    })),
  }))
  const from = item.event

  function choose(id: string) {
    const event = events.find((each) => each.id === id)
    if (!event || !online) return
    if (from && from.id !== event.id) setMoving(event)
    else if (item.eventMode === 'INCLUDED' && from?.id === event.id) onClose()
    else onPick(event)
  }

  function close() {
    setMoving(undefined)
    onClose()
  }

  return (
    <DialogFrame
      open={open}
      title={moving ? '다른 이벤트로 옮길까요?' : '이벤트 고르기'}
      closeButton={!moving}
      onClose={moving ? () => setMoving(undefined) : close}
    >
      {moving && from ? (
        <ConfirmQuestion
          description={`${from.name}에서 빠지고 ${moving.name}${towardParticle(moving.name)} 옮겨져요.`}
          closeLabel="닫기"
          actionLabel="옮기기"
          actionKind="primary"
          busy={false}
          actionDisabled={!online}
          reason={online ? undefined : '연결되면 옮길 수 있어요'}
          onClose={() => setMoving(undefined)}
          onAction={() => {
            setMoving(undefined)
            onPick(moving)
          }}
        />
      ) : (
        <div className={styles.picker}>
          {!online && (
            <p role="status" className={styles.pickerOffline}>
              연결되면 고를 수 있어요
            </p>
          )}
          <OptionList
            label="이벤트"
            searchable={false}
            sections={sections}
            value={from?.id ?? ''}
            focusVisible={false}
            disabled={!online}
            onSelect={choose}
          />
        </div>
      )}
    </DialogFrame>
  )
}
