import { ApiError, type FieldError } from '../../api/apiError'
import type { FieldErrors } from '../../components/useFormFields'
import { addDays, formatDate, isDate, selectableRange, type DateRange } from '../../lib/calendarDate'
import type { WallTime } from '../../lib/clock'
import { isValidTime } from '../../lib/timeText'
import { hasUnusableCharacter, lengthOf, normalizeName } from '../../lib/visibleText'
import { dayCount, endOf, startOf, type Period } from './eventPeriod'
import type { EventRequest, LedgerEvent } from './events'

/* 이벤트 만들기·고치기(F-02)의 칸과 검사(P-402). 거부된 칸의 code(계약 3절, 서버 #656)도 이 파일에만 있다. */

export interface EventValues extends Period {
  name: string
  excludeRecurring: boolean
}

export type EventField = keyof EventValues

/** 검사하는 칸. 오류가 있으면 이 순서로 첫 칸에 초점이 간다. */
export const eventFields: EventField[] = ['name', 'startDate', 'startTime', 'endDate', 'endTime']

/** 이름의 최대 글자 수(서버와 같이 앞뒤 공백을 지우고 코드포인트로 센다) */
export const EVENT_NAME_MAX = 30

export const eventMessages = {
  nameRequired: '이름을 입력해 주세요',
  nameTooLong: `이름은 ${EVENT_NAME_MAX}자까지 쓸 수 있어요`,
  /** 계좌 이름과 같은 문구다. 서버는 name의 INVALID_FORMAT으로 거부한다(architect #674) */
  nameUnusable: '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.',
  startRequired: '시작 일시를 입력해 주세요',
  endRequired: '종료 일시를 입력해 주세요',
  endNotAfter: '종료는 시작보다 뒤여야 해요',
}

/** 만들기의 처음 값. 시작은 장부 시간대로 본 지금(분까지)이고 종료는 비어 있다. */
export function newEventValues(now: WallTime): EventValues {
  return { name: '', startDate: now.date, startTime: now.time, endDate: '', endTime: '', excludeRecurring: true }
}

/** 복제(F-412)의 처음 값. 이름과 반복 거래 제외만 원본을 따르고 시작·종료는 비어 있다(F-02 (3)). */
export function copiedValues({ name, excludeRecurring }: LedgerEvent): EventValues {
  return { name, startDate: '', startTime: '', endDate: '', endTime: '', excludeRecurring }
}

/** 기간의 길이(분). 장부 시간대(Asia/Seoul)는 서머타임이 없어 벽시계의 차이가 곧 길이다. */
export function periodMinutes(period: Period): number {
  return wallMinutes(period.endDate, period.endTime) - wallMinutes(period.startDate, period.startTime)
}

/** 복제에서 시작 일시가 모두 맞으면 종료를 원본 길이(`minutes`)만큼 뒤로 채운다(F-02 (4)). 아니면 종료를 건드리지 않는다. */
export function followedEnd(values: EventValues, minutes: number): Partial<EventValues> {
  if (!isDate(values.startDate) || !isValidTime(values.startTime)) return {}
  const end = new Date((wallMinutes(values.startDate, values.startTime) + minutes) * MINUTE).toISOString()
  return { endDate: end.slice(0, 10), endTime: end.slice(11, 16) }
}

const MINUTE = 60_000

/** 날짜와 시각을 UTC로 읽은 분. 두 벽시계 값의 차이를 셀 때만 쓴다 */
function wallMinutes(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00Z`) / MINUTE
}

/** 이 기기에 남긴 쓰던 값(00-common 4.1). 기기 저장소의 값은 믿지 않고 모양을 다시 본다. 글자는 채운 뒤 검사가 본다. */
export function eventValuesOf(saved: unknown): EventValues | undefined {
  if (typeof saved !== 'object' || saved === null) return undefined
  const { name, startDate, startTime, endDate, endTime, excludeRecurring } = saved as Record<keyof EventValues, unknown>
  const texts = [name, startDate, startTime, endDate, endTime]
  if (texts.some((text) => typeof text !== 'string') || typeof excludeRecurring !== 'boolean') return undefined
  return { name, startDate, startTime, endDate, endTime, excludeRecurring } as EventValues
}

/** 시작 날짜를 고르면 바뀌는 값. 종료 날짜가 비어 있으면 같은 날짜로 채운다. */
export function startDateChanged(values: EventValues, startDate: string): Partial<EventValues> {
  return values.endDate === '' ? { startDate, endDate: startDate } : { startDate }
}

export function validateEvent(values: EventValues): FieldErrors<EventField> {
  const errors: FieldErrors<EventField> = {}
  const name = normalizeName(values.name)
  if (name === '') errors.name = eventMessages.nameRequired
  else if (hasUnusableCharacter(name)) errors.name = eventMessages.nameUnusable
  else if (lengthOf(name) > EVENT_NAME_MAX) errors.name = eventMessages.nameTooLong
  if (!isDate(values.startDate)) errors.startDate = eventMessages.startRequired
  if (!isValidTime(values.startTime)) errors.startTime = eventMessages.startRequired
  if (!isDate(values.endDate)) errors.endDate = eventMessages.endRequired
  if (!isValidTime(values.endTime)) errors.endTime = eventMessages.endRequired
  const periodReady = !errors.startDate && !errors.startTime && !errors.endDate && !errors.endTime
  if (periodReady && endOf(values) <= startOf(values)) errors.endDate = eventMessages.endNotAfter
  return errors
}

/** 시작과 종료가 모두 맞다: 날짜와 시각이 다 있고 종료가 시작보다 뒤다(P-402). */
export function isPeriodReady(period: Period): boolean {
  const { startDate, startTime, endDate, endTime } = period
  const filled = isDate(startDate) && isValidTime(startTime) && isDate(endDate) && isValidTime(endTime)
  return filled && startOf(period) < endOf(period)
}

/** 걸친 날 수. 시작과 종료가 모두 맞을 때만 있다. */
export function eventDays(values: EventValues): number | undefined {
  return isPeriodReady(values) ? dayCount(values) : undefined
}

export function toEventRequest(values: EventValues): EventRequest {
  const { startDate, startTime, endDate, endTime, excludeRecurring } = values
  return { name: normalizeName(values.name), startDate, startTime, endDate, endTime, excludeRecurring }
}

/**
 * 시작·종료 날짜 달력에서 고를 수 있는 날(planner #629). 마지막 날은 오늘+1년-1일이다. 서버는 장부의 시간대로 오늘+1년까지 받지만,
 * 종료가 그날을 넣지 않으므로 시작을 오늘+1년으로 고르면 저장할 수 없어 두 달력 모두 하루 앞에서 막는다.
 * `today`는 장부 시간대(Asia/Seoul)의 오늘이다(architect #674).
 */
export function eventDateRange(today: string): DateRange {
  const { first, last } = selectableRange(today)
  return { first, last: addDays(last, -1) }
}

/** 서버가 거부한 칸의 문구. 아는 칸과 code가 하나도 없으면(겹침뿐이어도) 없다. `today`는 장부 시간대의 오늘이다. */
export function rejectedEventFields(error: Error, today: string): FieldErrors<EventField> | undefined {
  if (!isValidationFailure(error)) return undefined
  const rejected: FieldErrors<EventField> = Object.assign({}, ...error.fieldErrors.map((fieldError) => messageOf(fieldError, today)))
  return Object.keys(rejected).length > 0 ? rejected : undefined
}

/** 기간이 겹치는 이벤트가 있어 거부됐다(F-404). */
export function isOverlap(error: Error): boolean {
  if (!isValidationFailure(error)) return false
  return error.fieldErrors.some(({ field, code }) => field === 'startDate' && code === 'OVERLAP')
}

/**
 * 기간이 겹치는 이벤트, 시작이 빠른 순(F-404). 시작과 종료가 모두 맞을 때만 견준다. 시작은 넣고 종료는 넣지 않으므로(P-401)
 * 끝과 시작이 맞닿기만 하면 겹치지 않는다. 서버의 판정(EventRepository.existsOverlap: 다른 시작 < 새 종료 and 다른 종료 > 새 시작)과 같다.
 * 고치는 중이면 그 이벤트 자신(`selfId`)은 뺀다(F-403).
 */
export function overlappingEvents(events: LedgerEvent[], period: Period, selfId?: string): LedgerEvent[] {
  if (!isPeriodReady(period)) return []
  return events
    .filter((event) => event.id !== selfId && startOf(event) < endOf(period) && startOf(period) < endOf(event))
    .sort((a, b) => (startOf(a) < startOf(b) ? -1 : startOf(a) > startOf(b) ? 1 : 0))
}

function isValidationFailure(error: Error): error is ApiError {
  return error instanceof ApiError && error.code === 'VALIDATION_FAILED'
}

function messageOf({ field, code }: FieldError, today: string): FieldErrors<EventField> {
  const message = messageFor(field, code, today)
  return message === undefined ? {} : { [field]: message }
}

function messageFor(field: string, code: string, today: string): string | undefined {
  switch (field) {
    case 'name':
      if (code === 'REQUIRED') return eventMessages.nameRequired
      if (code === 'TOO_LONG') return eventMessages.nameTooLong
      if (code === 'INVALID_FORMAT') return eventMessages.nameUnusable
      return undefined
    case 'startDate':
    case 'startTime':
      return periodMessage(code, eventMessages.startRequired, today)
    case 'endDate':
    case 'endTime':
      if (code === 'NOT_ALLOWED') return eventMessages.endNotAfter
      return periodMessage(code, eventMessages.endRequired, today)
  }
}

function periodMessage(code: string, required: string, today: string): string | undefined {
  const range = eventDateRange(today)
  switch (code) {
    case 'REQUIRED':
    case 'INVALID_FORMAT':
      return required
    case 'OUT_OF_RANGE':
      // 달력이 막으므로 서버가 거부한 때에만 나온다. 서버는 장부의 시간대로 판정한다
      return `${formatDate(range.first, today)}부터 ${formatDate(range.last, today)}까지 고를 수 있어요`
  }
}
