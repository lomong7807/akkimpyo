import { useId, type ReactNode } from 'react'
import DateField from '../../components/DateField'
import { TextField } from '../../components/TextField'
import TimeField from '../../components/TimeField'
import Toggle from '../../components/Toggle'
import { eventDateRange, eventDays, startDateChanged } from './eventForm'
import { ledgerNow } from './eventPeriod'
import type { EventForm } from './useEventForm'
import styles from './EventFields.module.css'

/** 달력이 여는 순간의 장부 시간대 오늘로 범위를 정한다. 서버가 거부한 문구의 오늘과 같다(qa·architect #674) */
const range = () => eventDateRange(ledgerNow().date)

/** F-02 (2)~(5) 이름, 시작 일시, 종료 일시와 일수, 반복 거래 제외 */
export default function EventFields({ form, readOnly }: { form: EventForm; readOnly: boolean }) {
  const { values, change, control, fieldProps, check } = form
  const days = eventDays(values)
  return (
    <>
      <TextField
        {...fieldProps('name')}
        readOnly={readOnly}
        label="이름"
        placeholder="예: 제주 여행"
        autoFocus
        autoComplete="off"
        spellCheck={false}
      />
      <DateTime label="시작 일시">
        <DateField
          {...control('startDate')}
          label="시작 날짜"
          labelHidden
          readOnly={readOnly}
          range={range}
          onChange={(startDate) => change(startDateChanged(values, startDate))}
        />
        <TimeField
          {...control('startTime')}
          label="시작 시각"
          labelHidden
          readOnly={readOnly}
          onChange={(startTime) => change({ startTime })}
          onBlur={() => check('startTime')}
        />
      </DateTime>
      <DateTime label="종료 일시" days={days}>
        <DateField
          {...control('endDate')}
          label="종료 날짜"
          labelHidden
          readOnly={readOnly}
          range={range}
          onChange={(endDate) => change({ endDate })}
        />
        <TimeField
          {...control('endTime')}
          label="종료 시각"
          labelHidden
          readOnly={readOnly}
          onChange={(endTime) => change({ endTime })}
          onBlur={() => check('endTime')}
        />
      </DateTime>
      <Toggle
        label="반복 거래 제외"
        help="켜 두면 월세나 구독료 같은 반복 거래는 이 이벤트에 자동으로 묶이지 않아요"
        checked={values.excludeRecurring}
        disabled={readOnly}
        onChange={(event) => change({ excludeRecurring: event.target.checked })}
      />
    </>
  )
}

/** 이름 하나 아래 날짜와 시각을 3:2로 나란히 둔다(거래 한 줄 입력의 "날짜·시각"과 같다). 일수는 칸 아래에 둔다 */
function DateTime({ label, days, children: [date, time] }: { label: string; days?: number; children: [ReactNode, ReactNode] }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className={styles.dateTime}>
      <span id={id} className={styles.groupLabel}>
        {label}
      </span>
      <div className={styles.pair}>
        <div className={styles.date}>{date}</div>
        <div className={styles.time}>{time}</div>
      </div>
      {days !== undefined && <p className={styles.days}>{days}일</p>}
    </div>
  )
}
