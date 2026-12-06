import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/apiError'
import {
  copiedValues,
  eventDateRange,
  eventDays,
  eventValuesOf,
  followedEnd,
  isOverlap,
  newEventValues,
  overlappingEvents,
  periodMinutes,
  rejectedEventFields,
  startDateChanged,
  toEventRequest,
  validateEvent,
  type EventValues,
} from '../src/features/events/eventForm'
import { eventOf } from './support/events'

/** 서울 2026-12-02(수) */
const TODAY = '2026-12-02'

const valid: EventValues = {
  name: '제주 여행',
  startDate: '2026-12-10',
  startTime: '10:00',
  endDate: '2026-12-15',
  endTime: '16:00',
  excludeRecurring: true,
}

const rejected = (...fieldErrors: [field: string, code: string][]) =>
  ApiError.response(400, { code: 'VALIDATION_FAILED', fieldErrors: fieldErrors.map(([field, code]) => ({ field, code })) })

describe('이벤트 만들기의 처음 값(F-02)', () => {
  it('시작은 장부 시간대의 오늘과 지금 시각, 종료는 비어 있고 반복 거래 제외는 켜져 있다', () => {
    expect(newEventValues({ date: TODAY, time: '09:41' })).toEqual({
      name: '',
      startDate: TODAY,
      startTime: '09:41',
      endDate: '',
      endTime: '',
      excludeRecurring: true,
    })
  })

  it('시작 날짜를 고를 때 종료 날짜가 비어 있으면 같은 날짜를 채우고 시각은 비운다', () => {
    expect(startDateChanged({ ...valid, endDate: '', endTime: '' }, '2026-12-20')).toEqual({
      startDate: '2026-12-20',
      endDate: '2026-12-20',
    })
    expect(startDateChanged(valid, '2026-12-20')).toEqual({ startDate: '2026-12-20' })
  })
})

describe('입력값 검사(P-402)', () => {
  it('맞는 값이면 오류가 없다', () => {
    expect(validateEvent(valid)).toEqual({})
  })

  it.each([
    ['', '이름을 입력해 주세요'],
    ['   ', '이름을 입력해 주세요'],
    ['가'.repeat(31), '이름은 30자까지 쓸 수 있어요'],
    ['제주\u0000여행', '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.'],
  ])('이름 "%s"는 "%s"', (name, message) => {
    expect(validateEvent({ ...valid, name })).toEqual({ name: message })
  })

  it('앞뒤 공백을 지운 30자는 맞다', () => {
    expect(validateEvent({ ...valid, name: ` ${'가'.repeat(30)} ` })).toEqual({})
  })

  it('날짜나 시각이 비었거나 시각이 틀리면 그 일시를 입력하라고 한다', () => {
    expect(validateEvent({ ...valid, startDate: '', endTime: '' })).toEqual({
      startDate: '시작 일시를 입력해 주세요',
      endTime: '종료 일시를 입력해 주세요',
    })
    expect(validateEvent({ ...valid, startTime: '24:00', endDate: '' })).toEqual({
      startTime: '시작 일시를 입력해 주세요',
      endDate: '종료 일시를 입력해 주세요',
    })
  })

  it.each([
    ['2026-12-10', '10:00', '종료는 시작보다 뒤여야 해요'],
    ['2026-12-10', '09:59', '종료는 시작보다 뒤여야 해요'],
    ['2026-12-09', '23:59', '종료는 시작보다 뒤여야 해요'],
  ])('종료 %s %s는 시작(12-10 10:00)과 같거나 앞이라 "%s"', (endDate, endTime, message) => {
    expect(validateEvent({ ...valid, endDate, endTime })).toEqual({ endDate: message })
  })

  it('종료가 시작보다 1분 뒤면 맞다', () => {
    expect(validateEvent({ ...valid, endDate: '2026-12-10', endTime: '10:01' })).toEqual({})
  })
})

describe('일수와 보내는 값', () => {
  it('시작과 종료가 모두 맞을 때만 일수가 있다', () => {
    expect(eventDays(valid)).toBe(6)
    expect(eventDays({ ...valid, endTime: '' })).toBeUndefined()
    expect(eventDays({ ...valid, endDate: '2026-12-10', endTime: '10:00' })).toBeUndefined()
  })

  it('이름의 앞뒤 공백을 지워 보낸다', () => {
    expect(toEventRequest({ ...valid, name: '  제주 여행 ', excludeRecurring: false })).toEqual({
      ...valid,
      excludeRecurring: false,
    })
  })
})

describe('복제(F-412)', () => {
  const trip = eventOf('제주 여행', '2026-12-14 10:00', '2026-12-19 16:00', { excludeRecurring: false })

  it('이름과 반복 거래 제외만 채우고 시작·종료는 비운다', () => {
    expect(copiedValues(trip)).toEqual({ name: '제주 여행', startDate: '', startTime: '', endDate: '', endTime: '', excludeRecurring: false })
  })

  it('원본 길이는 분으로 센다', () => {
    expect(periodMinutes(trip)).toBe(5 * 24 * 60 + 6 * 60)
    expect(periodMinutes(eventOf('등산', '2026-12-05 07:00', '2026-12-05 15:30'))).toBe(8 * 60 + 30)
  })

  it('시작 일시가 모두 맞으면 종료를 원본 길이만큼 뒤로 채운다(달·해·윤일·자정 경계)', () => {
    const start = (startDate: string, startTime: string) => ({ ...copiedValues(trip), startDate, startTime })
    const length = periodMinutes(trip)
    expect(followedEnd(start('2026-12-28', '10:00'), length)).toEqual({ endDate: '2027-01-02', endTime: '16:00' })
    expect(followedEnd(start('2026-11-28', '20:00'), length)).toEqual({ endDate: '2026-12-04', endTime: '02:00' })
    expect(followedEnd(start('2028-02-25', '10:00'), length)).toEqual({ endDate: '2028-03-01', endTime: '16:00' })
    expect(followedEnd(start('2027-02-25', '10:00'), length)).toEqual({ endDate: '2027-03-02', endTime: '16:00' })
    expect(followedEnd(start('2026-12-31', '23:00'), 60)).toEqual({ endDate: '2027-01-01', endTime: '00:00' })
  })

  it('시작 날짜나 시각이 비었거나 틀리면 종료를 건드리지 않는다', () => {
    expect(followedEnd({ ...copiedValues(trip), startDate: '2026-12-28' }, 60)).toEqual({})
    expect(followedEnd({ ...copiedValues(trip), startDate: '2026-12-28', startTime: '25:00' }, 60)).toEqual({})
    expect(followedEnd({ ...copiedValues(trip), startTime: '10:00' }, 60)).toEqual({})
  })
})

describe('시작·종료 날짜 달력(planner #629)', () => {
  it('고를 수 있는 마지막 날은 둘 다 오늘+1년-1일이다(종료는 그날을 넣지 않는다)', () => {
    expect(eventDateRange(TODAY)).toEqual({ first: '2000-01-01', last: '2027-12-01' })
    expect(eventDateRange('2026-01-01')).toEqual({ first: '2000-01-01', last: '2026-12-31' })
  })
})

describe('기기에 남긴 쓰던 값(00-common 4.1)', () => {
  it('모양이 맞으면 그대로 쓰고, 칸이 빠졌거나 글자가 아니면 버린다', () => {
    const values = { ...newEventValues({ date: TODAY, time: '09:41' }), name: '제주 여행' }
    expect(eventValuesOf(values)).toEqual(values)
    expect(eventValuesOf({ ...values, endDate: 3 })).toBeUndefined()
    expect(eventValuesOf({ ...values, excludeRecurring: 'true' })).toBeUndefined()
    expect(eventValuesOf(null)).toBeUndefined()
  })
})

describe('서버가 거부한 칸', () => {
  it.each([
    ['name', 'REQUIRED', { name: '이름을 입력해 주세요' }],
    ['name', 'TOO_LONG', { name: '이름은 30자까지 쓸 수 있어요' }],
    ['name', 'INVALID_FORMAT', { name: '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.' }],
    ['startTime', 'INVALID_FORMAT', { startTime: '시작 일시를 입력해 주세요' }],
    ['endDate', 'NOT_ALLOWED', { endDate: '종료는 시작보다 뒤여야 해요' }],
    ['startDate', 'OUT_OF_RANGE', { startDate: '2000년 1월 1일부터 2027년 12월 1일까지 고를 수 있어요' }],
    ['endDate', 'OUT_OF_RANGE', { endDate: '2000년 1월 1일부터 2027년 12월 1일까지 고를 수 있어요' }],
  ])('%s의 %s', (field, code, messages) => {
    expect(rejectedEventFields(rejected([field, code]), TODAY)).toEqual(messages)
  })

  it('겹침(OVERLAP)은 칸의 문구가 아니라 겹침 안내로 보인다', () => {
    const overlap = rejected(['startDate', 'OVERLAP'])
    expect(isOverlap(overlap)).toBe(true)
    expect(rejectedEventFields(overlap, TODAY)).toBeUndefined()
    expect(isOverlap(rejected(['endDate', 'NOT_ALLOWED']))).toBe(false)
  })
})

describe('겹치는 이벤트(F-404, P-401 시작 포함·종료 제외)', () => {
  const jeju = eventOf('제주 여행', '2026-12-10 10:00', '2026-12-15 16:00')
  const before = eventOf('앞 여행', '2026-12-08 09:00', '2026-12-10 10:00')
  const after = eventOf('뒤 모임', '2026-12-15 15:59', '2026-12-15 20:00')
  const early = eventOf('이른 모임', '2026-12-09 09:00', '2026-12-10 10:01')

  it('시작 포함·종료 제외로 견주고 시작이 빠른 순이다. 끝과 시작이 맞닿기만 하면 겹치지 않는다', () => {
    expect(overlappingEvents([after, jeju, before, early], valid).map((event) => event.name)).toEqual([
      '이른 모임',
      '제주 여행',
      '뒤 모임',
    ])
  })

  it('고치는 이벤트 자신은 뺀다', () => {
    expect(overlappingEvents([jeju], valid, jeju.id)).toEqual([])
  })

  // 서버(EventRepository.existsOverlap)와 같다: starts_at < 새 종료 and ends_at > 새 시작
  it('맞닿은 경계는 양쪽 모두 겹치지 않고 1분이라도 들어오면 겹친다', () => {
    const period = { startDate: '2026-12-10', startTime: '10:00', endDate: '2026-12-10', endTime: '12:00' }
    const ending = eventOf('앞', '2026-12-10 08:00', '2026-12-10 10:00')
    const starting = eventOf('뒤', '2026-12-10 12:00', '2026-12-10 13:00')
    expect(overlappingEvents([ending, starting], period)).toEqual([])
    expect(overlappingEvents([ending, starting], { ...period, startTime: '09:59' }).map((event) => event.name)).toEqual(['앞'])
    expect(overlappingEvents([ending, starting], { ...period, endTime: '12:01' }).map((event) => event.name)).toEqual(['뒤'])
  })

  it('자정을 넘는 이벤트는 다음 날의 몫과도 견준다', () => {
    const night = eventOf('야간 산행', '2026-12-02 22:00', '2026-12-03 02:00')
    const nextDay = { startDate: '2026-12-03', startTime: '01:00', endDate: '2026-12-03', endTime: '05:00' }
    expect(overlappingEvents([night], nextDay)).toEqual([night])
    expect(overlappingEvents([night], { ...nextDay, startTime: '02:00' })).toEqual([])
    expect(overlappingEvents([night], { ...nextDay, startDate: '2026-12-02', startTime: '21:00', endTime: '00:00' })).toEqual([night])
  })

  it('시작과 종료가 모두 맞지 않으면(빈 칸, 쓰는 중인 시각, 종료가 시작보다 앞) 견주지 않는다', () => {
    expect(overlappingEvents([jeju], { ...valid, endTime: '' })).toEqual([])
    expect(overlappingEvents([jeju], { ...valid, endTime: '16' })).toEqual([])
    // 글자로만 견주면 [12-12, 12-11)이 제주 여행과 겹쳐 보인다
    expect(overlappingEvents([jeju], { ...valid, startDate: '2026-12-12', endDate: '2026-12-11' })).toEqual([])
  })
})
