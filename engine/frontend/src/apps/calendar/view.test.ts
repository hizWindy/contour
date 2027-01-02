/**
 * What Calendar shows, as plain functions (PLAN-V41 T2-2, choices 10 and 16): the days of a day, a
 * week and a month, what is asked for, where Previous and Next go, and the day that stays when the
 * time changes. It is Tuesday 8 December 2026.
 */
import { describe, expect, it } from 'vitest'
import {
  askedDays,
  firstOf,
  periodOf,
  periodWords,
  placeIn,
  rangeQuery,
  shortPeriodWords,
  startOf,
  stepFrom,
  type Span,
} from './view'

const TODAY = '2026-12-08'

describe('the days of a period', () => {
  it('a day is that day, and asks for its whole week', () => {
    const period = periodOf('day', '2026-12-10', TODAY)
    expect(period).toMatchObject({
      first: '2026-12-10',
      days: ['2026-12-10'],
      from: '2026-12-07',
      asked: 7,
      hasToday: false,
    })
  })

  it('a week is Monday to Sunday, from any of its days', () => {
    for (const day of ['2026-12-07', '2026-12-10', '2026-12-13']) {
      const period = periodOf('week', day, TODAY)
      expect(period.first).toBe('2026-12-07')
      expect(period.days).toHaveLength(7)
      expect(period.days[6]).toBe('2026-12-13')
      expect(period.hasToday).toBe(true)
    }
  })

  it.each([
    // A month from a Tuesday: five weeks, with the days around it.
    ['2026-12-08', 31, '2026-11-30', 35],
    // February 2027 starts on a Monday and has 28 days: four weeks.
    ['2027-02-14', 28, '2027-02-01', 28],
    // May 2027 starts on a Saturday: six weeks, the most there are.
    ['2027-05-31', 31, '2027-04-26', 42],
  ])('a month with %s is asked for in whole weeks', (day, days, from, asked) => {
    const period = periodOf('month', day, TODAY)
    expect(period.first).toBe(`${day.slice(0, 7)}-01`)
    expect(period.days).toHaveLength(days)
    expect(period).toMatchObject({ from, asked })
    expect(askedDays(period)).toHaveLength(asked)
    expect(askedDays(period)[0]).toBe(from)
  })

  it('never asks for more than the 42 days the server gives', () => {
    for (let month = 0; month < 48; month += 1) {
      const day = new Date(Date.UTC(2026, month, 1)).toISOString().slice(0, 10)
      const { asked } = periodOf('month', day, TODAY)
      expect([28, 35, 42]).toContain(asked)
    }
  })

  it('knows where each period starts', () => {
    expect(firstOf('day', '2026-12-10')).toBe('2026-12-10')
    expect(firstOf('week', '2026-12-10')).toBe('2026-12-07')
    expect(firstOf('month', '2026-12-10')).toBe('2026-12-01')
  })
})

describe('what is asked for', () => {
  it('this week has no day in it, for Day and for Week, so they share Home’s answer', () => {
    expect(startOf(periodOf('week', TODAY, TODAY), TODAY)).toBeNull()
    expect(startOf(periodOf('day', '2026-12-11', TODAY), TODAY)).toBeNull()
  })

  it('other days, and a month, are asked for by their Monday', () => {
    expect(startOf(periodOf('week', '2026-12-15', TODAY), TODAY)).toBe('2026-12-14')
    expect(startOf(periodOf('month', TODAY, TODAY), TODAY)).toBe('2026-11-30')
    // A month of one week's length would still be asked for by its first day.
    expect(startOf(periodOf('month', '2027-02-10', '2027-02-02'), '2027-02-02')).toBe('2027-02-01')
  })

  it('says only what differs from the server’s own answer', () => {
    expect(rangeQuery(null, 7)).toEqual({})
    expect(rangeQuery(null, 7, 'team')).toEqual({ who: 'team' })
    expect(rangeQuery('2026-11-30', 35)).toEqual({ start: '2026-11-30', days: 35 })
    expect(rangeQuery('2026-12-14', 7, 'mine')).toEqual({ start: '2026-12-14' })
  })
})

describe('Previous and Next', () => {
  it.each([
    ['day', '2026-12-31', '2027-01-01', '2026-12-30'],
    ['week', '2026-12-28', '2027-01-04', '2026-12-21'],
    ['month', '2026-12-08', '2027-01-01', '2026-11-01'],
    // From a long month to a short one: the month, never the day.
    ['month', '2027-01-31', '2027-02-01', '2026-12-01'],
  ] as const)('move by a %s', (span, day, next, previous) => {
    const period = periodOf(span, day, TODAY)
    expect(stepFrom(period, 1)).toBe(next)
    expect(stepFrom(period, -1)).toBe(previous)
  })
})

describe('the day that stays when the time changes', () => {
  const place = (from: Span, day: string, to: Span, last: string | null = null): string =>
    placeIn(periodOf(from, day, TODAY), to, { today: TODAY, last })

  it('is today while it is on the screen', () => {
    expect(place('week', TODAY, 'day')).toBe(TODAY)
    expect(place('month', TODAY, 'day')).toBe(TODAY)
    expect(place('month', TODAY, 'week')).toBe(TODAY)
  })

  it('is the last day looked at, when it is in these days', () => {
    expect(place('week', TODAY, 'day', '2026-12-11')).toBe('2026-12-11')
    expect(place('month', TODAY, 'day', '2026-12-24')).toBe('2026-12-24')
    // Another week's day is nothing to come back to.
    expect(place('week', TODAY, 'day', '2026-12-24')).toBe(TODAY)
  })

  it('goes to the month that most of the week is in, and back to the same week', () => {
    // 28 December to 3 January: four of its days are in December.
    expect(firstOf('month', place('week', '2026-12-28', 'month'))).toBe('2026-12-01')
    // 31 August to 6 September: six of its days are in September.
    expect(firstOf('month', place('week', '2026-08-31', 'month'))).toBe('2026-09-01')
  })

  it('never drifts: from a month to its week and back is the same month', () => {
    for (let month = 0; month < 48; month += 1) {
      const day = new Date(Date.UTC(2027, month, 1)).toISOString().slice(0, 10)
      const week = firstOf('week', place('month', day, 'week'))
      expect(firstOf('month', place('week', week, 'month'))).toBe(day)
    }
  })

  it('is the first day, from a week or a month without today', () => {
    expect(place('week', '2026-12-15', 'day')).toBe('2026-12-14')
    expect(place('month', '2027-01-15', 'day')).toBe('2027-01-01')
  })
})

describe('the words for the days', () => {
  it.each([
    ['day', '2026-12-08', 'Tuesday 8 December 2026', 'Tue 8 Dec'],
    ['week', '2026-12-08', '7 to 13 December 2026', '7 to 13 Dec'],
    ['week', '2026-12-30', '28 December 2026 to 3 January 2027', '28 Dec to 3 Jan 2027'],
    ['month', '2026-12-08', 'December 2026', 'December'],
    // Another year is named, in short too.
    ['day', '2027-01-04', 'Monday 4 January 2027', 'Mon 4 Jan 2027'],
    ['week', '2027-01-04', '4 to 10 January 2027', '4 to 10 Jan 2027'],
    ['month', '2027-01-04', 'January 2027', 'January 2027'],
  ] as const)('a %s with %s', (span, day, whole, short) => {
    const period = periodOf(span, day, TODAY)
    expect(periodWords(period)).toBe(whole)
    expect(shortPeriodWords(period, TODAY)).toBe(short)
  })
})
