/** The address that shows a booked meeting's day (PLAN-V41 T1-6): the rule, with its table. */
import { afterEach, describe, expect, it } from 'vitest'
import { keepChoice } from '../remember'
import { wayToBooking, wayToDay } from './way-to-day'

/** A Tuesday. */
const TODAY = '2026-12-08'
const MONDAY_ON = '/calendar?week=2026-12-14'

afterEach(() => {
  window.localStorage.clear()
})

describe('the way to a day on Calendar', () => {
  it.each<[string, string, string, string | null]>([
    ['a day of this week, on a plain address', '', '2026-12-11', null],
    ['next week’s', '', '2026-12-16', MONDAY_ON],
    ['next week’s, and that week is on the screen', '?week=2026-12-14', '2026-12-20', null],
    ['this week’s, from another week', '?week=2026-12-14', '2026-12-08', '/calendar'],
    [
      'the look and the time stay',
      '?look=board&time=week&week=2026-12-14',
      '2026-12-23',
      '/calendar?look=board&time=week&week=2026-12-21',
    ],
    ['by month: in it', '?look=calendar&time=month', '2026-12-31', null],
    [
      'by month: the next one',
      '?look=table&time=month',
      '2027-01-05',
      '/calendar?look=table&time=month&month=2027-01',
    ],
    [
      'by day: the very next day isn’t on the screen',
      '?look=calendar&time=day',
      '2026-12-09',
      '/calendar?look=calendar&time=day&day=2026-12-09',
    ],
    [
      'what else the address says stays',
      '?look=table&time=week&who=team',
      '2026-12-16',
      '/calendar?look=table&time=week&who=team&week=2026-12-14',
    ],
  ])('%s', (_name, search, day, expected) => {
    expect(wayToDay(search, day, TODAY)).toBe(expected)
  })

  it('from another page, opens as this browser keeps it', () => {
    keepChoice({ look: 'calendar', span: 'month' })
    expect(wayToDay('', '2026-12-28', TODAY)).toBeNull()
    expect(wayToDay('', '2027-01-05', TODAY)).toBe(
      '/calendar?look=calendar&time=month&month=2027-01',
    )
  })

  it('is the day where the person is: 11 pm on Sunday in London is Monday in Melbourne', () => {
    const now = new Date('2026-12-08T00:00:00Z')
    const at = { starts_at: '2026-12-13T23:00:00Z' }
    expect(wayToBooking('', { ...at, time_zone: 'Australia/Melbourne' }, now)).toBe(MONDAY_ON)
    expect(wayToBooking('', { ...at, time_zone: 'Europe/London' }, now)).toBeNull()
  })
})
