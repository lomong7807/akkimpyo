import { describe, expect, it } from 'vitest'
import { dayCount, groupEvents, periodText } from '../src/features/events/eventPeriod'
import type { LedgerEvent } from '../src/features/events/events'
import { eventOf } from './support/events'

const event = (name: string, start: string, end: string) => eventOf(name, start, end) as LedgerEvent
const names = (events: LedgerEvent[]) => events.map(({ name }) => name)

describe('이벤트 묶음(F-401)', () => {
  it('시작 이상 종료 미만이면 진행 중이다. 지금이 시작과 같으면 진행 중, 종료와 같으면 지난 것이다', () => {
    const startsNow = event('지금 시작', '2026-11-26 12:00', '2026-11-26 15:00')
    const endsNow = event('지금 끝', '2026-11-26 09:00', '2026-11-26 12:00')
    const startsLater = event('1분 뒤', '2026-11-26 12:01', '2026-11-26 13:00')
    const groups = groupEvents([startsNow, endsNow, startsLater], '2026-11-26T12:00')
    expect(names(groups.ongoing)).toEqual(['지금 시작'])
    expect(names(groups.upcoming)).toEqual(['1분 뒤'])
    expect(names(groups.past)).toEqual(['지금 끝'])
  })

  it('자정과 달 경계: 11월 30일 23:59에는 12월 1일 00:00에 시작하는 이벤트가 예정이고 12월 1일 00:00에는 진행 중이다', () => {
    const december = event('12월', '2026-12-01 00:00', '2026-12-02 00:00')
    const november = event('11월 마지막 날', '2026-11-30 00:00', '2026-12-01 00:00')
    const before = groupEvents([december, november], '2026-11-30T23:59')
    expect(names(before.upcoming)).toEqual(['12월'])
    expect(names(before.ongoing)).toEqual(['11월 마지막 날'])
    const after = groupEvents([december, november], '2026-12-01T00:00')
    expect(names(after.ongoing)).toEqual(['12월'])
    expect(names(after.past)).toEqual(['11월 마지막 날'])
  })

  it('진행 중과 예정은 시작이 빠른 순, 지난 것은 종료가 늦은 순이다', () => {
    const groups = groupEvents(
      [
        event('예정 늦게', '2026-12-10 09:00', '2026-12-11 09:00'),
        event('예정 일찍', '2026-12-01 09:00', '2026-12-20 09:00'),
        event('진행 늦게', '2026-11-25 09:00', '2026-11-27 09:00'),
        event('진행 일찍', '2026-11-20 09:00', '2026-11-28 09:00'),
        event('지난 일찍 끝', '2026-11-01 09:00', '2026-11-02 09:00'),
        event('지난 늦게 끝', '2026-10-01 09:00', '2026-11-10 09:00'),
      ],
      '2026-11-26T12:00',
    )
    expect(names(groups.ongoing)).toEqual(['진행 일찍', '진행 늦게'])
    expect(names(groups.upcoming)).toEqual(['예정 일찍', '예정 늦게'])
    expect(names(groups.past)).toEqual(['지난 늦게 끝', '지난 일찍 끝'])
  })
})

describe('기간 글(0.3)', () => {
  it('다른 날이면 날짜와 시각을 둘 다, 같은 날이면 종료는 시각만 쓴다', () => {
    expect(periodText(event('여행', '2026-11-14 10:00', '2026-11-19 16:00'), '2026-11-26')).toBe(
      '11월 14일 (토) 10:00 ~ 11월 19일 (목) 16:00',
    )
    expect(periodText(event('등산', '2026-11-21 07:00', '2026-11-21 15:00'), '2026-11-26')).toBe('11월 21일 (토) 07:00 ~ 15:00')
  })

  it('올해가 아닌 날짜는 해를 붙인다', () => {
    expect(periodText(event('새해', '2026-12-31 22:00', '2027-01-01 02:00'), '2026-11-26')).toBe(
      '12월 31일 (목) 22:00 ~ 2027년 1월 1일 02:00',
    )
  })
})

describe('일수(P-408)', () => {
  it('걸친 달력 날짜 수다. 11-19 10:00 ~ 11-25 16:00은 7일, 10시간 데이트는 1일이다', () => {
    expect(dayCount(event('여행', '2026-11-19 10:00', '2026-11-25 16:00'))).toBe(7)
    expect(dayCount(event('데이트', '2026-11-21 10:00', '2026-11-21 20:00'))).toBe(1)
  })

  it('종료는 넣지 않으므로 자정에 끝나면 그날은 세지 않는다. 날을 넘긴 밤은 2일이다', () => {
    expect(dayCount(event('하루', '2026-11-21 07:00', '2026-11-22 00:00'))).toBe(1)
    expect(dayCount(event('밤', '2026-11-21 22:00', '2026-11-22 00:01'))).toBe(2)
  })

  it('달과 해를 넘겨도 센다', () => {
    expect(dayCount(event('달 넘김', '2026-11-30 10:00', '2026-12-01 10:00'))).toBe(2)
    expect(dayCount(event('해 넘김', '2026-12-31 10:00', '2027-01-02 10:00'))).toBe(3)
  })
})

describe('윤년 2월의 일수(P-408)', () => {
  it.each([
    ['2028-02-28', '2028-03-01', 3],
    ['2027-02-28', '2027-03-01', 2],
  ])('%s 10:00 ~ %s 10:00은 %i일이다', (startDate, endDate, days) => {
    expect(dayCount({ startDate, startTime: '10:00', endDate, endTime: '10:00' })).toBe(days)
  })
})
