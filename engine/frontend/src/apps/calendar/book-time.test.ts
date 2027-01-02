/** Which empty time is clicked, which can still be booked, and how the address says it (T2-10). */
import { describe, expect, it } from 'vitest'
import { bookValue, isAhead, slotAt, timeOn, timeToBook, type TimeToBook } from './book-time'

describe('the half hour under the pointer', () => {
  it.each([
    ['the top of the day', 0, 0],
    ['just under midnight', 23, 0],
    ['the second half hour', 24, 30],
    ['10:00 am', 480, 600],
    ['10:20 am is in the half hour from 10:00', 496, 600],
    ['10:30 am', 504, 630],
    ['the last half hour', 1151, 1410],
    ['below the day', 1400, 1410],
    ['above the day', -5, 0],
  ])('%s', (_name, px, minutes) => {
    expect(slotAt(px, 48)).toBe(minutes)
  })
})

describe('what can still be booked', () => {
  const NOW = { today: '2026-12-08', nowMinutes: 615 }
  it.each([
    ['yesterday', '2026-12-07', 1000, false],
    ['today, before now', '2026-12-08', 570, false],
    ['today, the half hour it is now', '2026-12-08', 600, false],
    ['today, the next half hour', '2026-12-08', 630, true],
    ['tomorrow, however early', '2026-12-09', 0, true],
  ])('%s', (_name, day, minutes, expected) => {
    expect(isAhead(day, minutes, NOW)).toBe(expected)
  })

  it('a half hour that starts right now has started', () => {
    expect(isAhead('2026-12-08', 630, { today: '2026-12-08', nowMinutes: 630 })).toBe(false)
  })
})

describe('the address', () => {
  it.each<[TimeToBook, string]>([
    [timeOn('2026-12-09', 870), '2026-12-09T14:30'],
    [timeOn('2026-12-09', 0), '2026-12-09T00:00'],
    [{ day: '2026-12-09' }, '2026-12-09'],
  ])('%j is %s, and reads back the same', (at, value) => {
    expect(bookValue(at)).toBe(value)
    expect(timeToBook(value)).toEqual(at)
  })

  it.each(['1', '', 'soon', '2026-02-30T10:00', '2026-12-09T24:00', '2026-12-09T9:30', '2026-12'])(
    '%j is no time: the form opens empty',
    (value) => {
      expect(timeToBook(value)).toBeNull()
    },
  )
})
