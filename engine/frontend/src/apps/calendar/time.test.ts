/**
 * Calendar's times (PLAN-V35 T6-9, choice 44): a moment in a person's own time zone, day sums, and
 * the words for times, days and weeks. 7 Dec 2026 is a Monday; Melbourne is 11 hours ahead of UTC
 * that week and Perth 8.
 */
import { describe, expect, it } from 'vitest'
import {
  addMonths,
  browserZone,
  clockMinutes,
  daysBetween,
  daysFrom,
  fullDay,
  hourWords,
  longDay,
  mondayOf,
  monthDays,
  monthName,
  monthOf,
  monthWeeks,
  monthWords,
  nowIn,
  rangeWords,
  readDay,
  safeZone,
  sameClock,
  shortDay,
  shortTimeWords,
  timeWords,
  utcDay,
  wallTime,
  weekDays,
  weekWords,
  zoneWords,
} from './time'

const MELBOURNE = 'Australia/Melbourne'
const PERTH = 'Australia/Perth'

describe('a moment in a time zone', () => {
  it("is the person's own day and time, not UTC's", () => {
    // 11 pm UTC on Monday is Tuesday morning in Australia.
    expect(wallTime('2026-12-07T23:00:00Z', MELBOURNE)).toEqual({ day: '2026-12-08', minutes: 600 })
    expect(wallTime('2026-12-07T23:00:00Z', PERTH)).toEqual({ day: '2026-12-08', minutes: 420 })
  })

  it('reads midnight as the start of the day', () => {
    expect(wallTime('2026-12-07T13:00:00Z', MELBOURNE)).toEqual({ day: '2026-12-08', minutes: 0 })
  })

  it('keeps the clock on the wall on the days the clocks change', () => {
    // Melbourne's clocks go forward on 4 Oct 2026 (2 am becomes 3 am) and back on 5 Apr 2026.
    expect(wallTime('2026-10-03T23:00:00Z', MELBOURNE)).toEqual({ day: '2026-10-04', minutes: 600 })
    expect(wallTime('2026-04-04T23:00:00Z', MELBOURNE)).toEqual({ day: '2026-04-05', minutes: 540 })
  })

  it('gives nothing for a moment that cannot be read', () => {
    expect(wallTime('not a time', MELBOURNE)).toBeNull()
  })

  it("falls back to Melbourne for a zone the browser doesn't know, as the server does", () => {
    expect(safeZone('Not/AZone')).toBe(MELBOURNE)
    expect(safeZone(null)).toBe(MELBOURNE)
    expect(safeZone(PERTH)).toBe(PERTH)
    expect(wallTime('2026-12-07T23:00:00Z', 'Not/AZone')).toEqual({
      day: '2026-12-08',
      minutes: 600,
    })
  })

  it("reads an all-day event's midnight as a UTC day", () => {
    expect(utcDay('2026-12-18T00:00:00Z')).toBe('2026-12-18')
    expect(utcDay('nope')).toBeNull()
  })
})

describe('days', () => {
  it('takes a real day only', () => {
    expect(readDay('2026-12-07')).toBe('2026-12-07')
    for (const text of ['2026-02-30', '2026-13-01', '7 Dec', '', null, undefined, '2026-12-7']) {
      expect(readDay(text), String(text)).toBeNull()
    }
  })

  it('starts a week on Monday', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07')
    expect(mondayOf('2026-12-10')).toBe('2026-12-07')
    expect(mondayOf('2026-12-13')).toBe('2026-12-07') // a Sunday ends its week
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
  })

  it('counts days on the calendar, across a day the clocks change', () => {
    expect(daysBetween('2026-10-03', '2026-10-05')).toBe(2)
    expect(daysBetween('2026-12-07', '2026-12-07')).toBe(0)
    expect(daysBetween('2026-12-07', '2026-12-01')).toBe(-6)
  })
})

describe('two time zones', () => {
  const week = ['2026-12-06T13:00:00Z', '2026-12-13T13:00:00Z']

  it('are the same clock when they show the same times that week', () => {
    expect(sameClock(MELBOURNE, MELBOURNE, week)).toBe(true)
    expect(sameClock(MELBOURNE, 'Australia/Sydney', week)).toBe(true)
  })

  it('are not when the times differ, or the browser will not say its zone', () => {
    expect(sameClock(PERTH, MELBOURNE, week)).toBe(false)
    expect(sameClock(PERTH, null, week)).toBe(false)
    // Brisbane keeps no daylight time: the same as Melbourne in July, not in December.
    expect(sameClock('Australia/Brisbane', MELBOURNE, ['2026-07-06T00:00:00Z'])).toBe(true)
    expect(sameClock('Australia/Brisbane', MELBOURNE, week)).toBe(false)
  })

  it('are said in words', () => {
    expect(zoneWords(PERTH, week[0] ?? '')).toMatch(/^Perth time(?: \(AWST\))?$/)
    expect(zoneWords('Asia/Ho_Chi_Minh', week[0] ?? '')).toMatch(/^Ho Chi Minh time/)
    expect(typeof browserZone()).toBe('string')
  })
})

describe('the words for times and days', () => {
  it('reads a 24-hour time', () => {
    expect(clockMinutes('08:30')).toBe(510)
    expect(clockMinutes('8:30')).toBe(510)
    expect(clockMinutes('17:30')).toBe(1050)
    for (const text of ['24:00', '8.30', '', null, undefined, '08:60']) {
      expect(clockMinutes(text), String(text)).toBeNull()
    }
  })

  it('writes a time one way', () => {
    expect(timeWords(510)).toBe('8:30 am')
    expect(timeWords(0)).toBe('12:00 am')
    expect(timeWords(720)).toBe('12:00 pm')
    expect(timeWords(1050)).toBe('5:30 pm')
    expect(timeWords(1440)).toBe('12:00 am')
    expect(hourWords(0)).toBe('12 am')
    expect(hourWords(7)).toBe('7 am')
    expect(hourWords(12)).toBe('12 pm')
    expect(hourWords(13)).toBe('1 pm')
  })

  it('says am or pm once for a span inside one half of the day', () => {
    expect(rangeWords(600, 660)).toBe('10:00 to 11:00 am')
    expect(rangeWords(690, 750)).toBe('11:30 am to 12:30 pm')
    expect(rangeWords(840, 900)).toBe('2:00 to 3:00 pm')
    // To midnight: both read "am", so each says its own.
    expect(rangeWords(60, 1440)).toBe('1:00 am to 12:00 am')
    expect(rangeWords(1380, 1440)).toBe('11:00 pm to 12:00 am')
  })

  it('names a day and a week', () => {
    expect(longDay('2026-12-07')).toBe('Monday 7 December')
    expect(shortDay('2026-12-13')).toBe('Sun 13 Dec')
    expect(weekWords('2026-12-07')).toBe('7 to 13 December 2026')
    expect(weekWords('2026-11-30')).toBe('30 November to 6 December 2026')
    expect(weekWords('2026-12-28')).toBe('28 December 2026 to 3 January 2027')
  })
})

describe('months (PLAN-V41 T2-2)', () => {
  it('start on the 1st, and step across a year', () => {
    expect(monthOf('2026-12-31')).toBe('2026-12-01')
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2027-01-31', -1)).toBe('2026-12-01')
    expect(addMonths('2027-03-10', -15)).toBe('2025-12-01')
    expect(addMonths('2027-03-10', 0)).toBe('2027-03-01')
  })

  it('have all their days, a leap February too', () => {
    expect(monthDays('2026-12-08')).toHaveLength(31)
    expect(monthDays('2027-02-08')).toHaveLength(28)
    expect(monthDays('2028-02-08')).toHaveLength(29)
    expect(monthDays('2026-12-08')[30]).toBe('2026-12-31')
  })

  it.each([
    ['2027-02-10', '2027-02-01', 28],
    ['2026-12-08', '2026-11-30', 35],
    ['2027-05-01', '2027-04-26', 42],
  ])('are drawn in whole weeks: %s', (day, start, days) => {
    expect(monthWeeks(day)).toEqual({ start, days })
    const all = daysFrom(start, days)
    expect(all).toHaveLength(days)
    for (const own of monthDays(day)) expect(all).toContain(own)
  })

  it('are said in words', () => {
    expect(monthWords('2027-01-15')).toBe('January 2027')
    expect(monthName('2027-01-15')).toBe('January')
    expect(fullDay('2027-01-04')).toBe('Monday 4 January 2027')
  })
})

describe('now on a wall clock', () => {
  it('is always a day and a time', () => {
    const now = new Date('2026-12-07T23:15:00Z')
    expect(nowIn(now, MELBOURNE)).toEqual({ day: '2026-12-08', minutes: 615 })
    expect(nowIn(now, PERTH)).toEqual({ day: '2026-12-08', minutes: 435 })
    // A zone the browser doesn't know is Melbourne's, as everywhere else.
    expect(nowIn(now, 'Nowhere/Here')).toEqual({ day: '2026-12-08', minutes: 615 })
  })

  it('is short in a month’s narrow day', () => {
    expect(shortTimeWords(600)).toBe('10 am')
    expect(shortTimeWords(870)).toBe('2:30 pm')
    expect(shortTimeWords(720)).toBe('12 pm')
  })
})
