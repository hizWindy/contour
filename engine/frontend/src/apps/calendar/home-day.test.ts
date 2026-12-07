/**
 * What Home's Calendar card lists (PLAN-V35 T6-9): the events left today, the next working day,
 * and a day read only from a week that holds it. The week is 7 to 13 December 2026 in Melbourne.
 */
import { describe, expect, it } from 'vitest'
import {
  CALL_BACK,
  DESIGN_REVIEW,
  event,
  EVENTS,
  MELBOURNE,
  NORTHWIND,
  SITE_DAY,
  weekOut,
} from './fixtures'
import { dayName, holds, leftToday, nextWorkingDay, rowsOn } from './home-day'

const TUESDAY = '2026-12-08'

describe('a day’s rows', () => {
  it('lists the day’s events, the timed ones first by their start', () => {
    expect(rowsOn(EVENTS, TUESDAY, MELBOURNE).map((row) => [row.when, row.event.title])).toEqual([
      ['10:00 am', NORTHWIND.title],
      ['10:30 am', DESIGN_REVIEW.title],
      ['3:00 pm', CALL_BACK.title],
    ])
  })

  it('leaves out what has ended, and keeps what is still going', () => {
    // 10:15 am: the 10:00 meeting is still going.
    expect(rowsOn(EVENTS, TUESDAY, MELBOURNE, 615)).toHaveLength(3)
    // 11:00 am: it has ended, the 10:30 one goes on to 11:30.
    expect(rowsOn(EVENTS, TUESDAY, MELBOURNE, 660).map((row) => row.event.id)).toEqual([
      DESIGN_REVIEW.id,
      CALL_BACK.id,
    ])
    // 6 pm: nothing left.
    expect(rowsOn(EVENTS, TUESDAY, MELBOURNE, 1080)).toEqual([])
  })

  it('puts an all-day event after the timed ones, and keeps it all day long', () => {
    const friday = [
      SITE_DAY,
      event({
        id: 'e-fri',
        title: 'Friday catch-up',
        starts_at: '2026-12-10T22:00:00Z',
        ends_at: '2026-12-10T22:30:00Z',
      }),
    ]
    expect(
      rowsOn(friday, '2026-12-11', MELBOURNE).map((row) => [row.when, row.event.title]),
    ).toEqual([
      ['9:00 am', 'Friday catch-up'],
      ['All day', 'Site visit day'],
    ])
    expect(rowsOn(friday, '2026-12-11', MELBOURNE, 1380).map((row) => row.when)).toEqual([
      'All day',
    ])
    // An all-day event is read by its UTC days: it is not on Thursday or Saturday.
    expect(rowsOn(friday, '2026-12-10', MELBOURNE)).toEqual([])
    expect(rowsOn(friday, '2026-12-12', MELBOURNE)).toEqual([])
  })

  it('says "Until" for an event that began the day before', () => {
    const late = event({
      id: 'e-late',
      title: 'Late call',
      starts_at: '2026-12-08T12:00:00Z', // Tuesday 11 pm
      ends_at: '2026-12-08T14:30:00Z', // Wednesday 1:30 am
    })
    expect(rowsOn([late], '2026-12-09', MELBOURNE).map((row) => row.when)).toEqual([
      'Until 1:30 am',
    ])
    // On Tuesday night it is still to end, whatever the time.
    expect(rowsOn([late], TUESDAY, MELBOURNE, 1430).map((row) => row.when)).toEqual(['11:00 pm'])
  })
})

describe('what is left of today', () => {
  it('counts an all-day event only until the working day ends', () => {
    const week = weekOut([SITE_DAY], { day_end: '17:30' })
    expect(leftToday(week, '2026-12-11', 840, MELBOURNE)).toHaveLength(1)
    expect(leftToday(week, '2026-12-11', 1049, MELBOURNE)).toHaveLength(1)
    expect(leftToday(week, '2026-12-11', 1050, MELBOURNE)).toEqual([])
  })

  it('keeps a timed event that runs past the working day', () => {
    const drinks = event({
      id: 'e-drinks',
      title: 'Client drinks',
      starts_at: '2026-12-11T07:30:00Z', // Friday 6:30 pm
      ends_at: '2026-12-11T09:00:00Z',
    })
    const week = weekOut([SITE_DAY, drinks])
    expect(leftToday(week, '2026-12-11', 1080, MELBOURNE).map((row) => row.event.id)).toEqual([
      'e-drinks',
    ])
  })
})

describe('the next working day', () => {
  it.each([
    ['2026-12-07', '2026-12-08'], // Monday to Tuesday
    ['2026-12-10', '2026-12-11'], // Thursday to Friday
    ['2026-12-11', '2026-12-14'], // Friday to Monday
    ['2026-12-12', '2026-12-14'], // Saturday to Monday
    ['2026-12-13', '2026-12-14'], // Sunday to Monday
    ['2026-12-31', '2027-01-01'], // over the year's end
  ])('after %s is %s', (day, next) => {
    expect(nextWorkingDay(day)).toBe(next)
  })

  it('is named Today, Tomorrow or by its weekday', () => {
    expect(dayName(TUESDAY, TUESDAY)).toBe('Today')
    expect(dayName('2026-12-09', TUESDAY)).toBe('Tomorrow')
    expect(dayName('2026-12-14', '2026-12-11')).toBe('Monday')
  })
})

describe('a week’s answer', () => {
  it('holds its own seven days, in its own zone, and no other', () => {
    const week = weekOut()
    expect(holds(week, '2026-12-07', MELBOURNE)).toBe(true)
    expect(holds(week, '2026-12-13', MELBOURNE)).toBe(true)
    expect(holds(week, '2026-12-06', MELBOURNE)).toBe(false)
    expect(holds(week, '2026-12-14', MELBOURNE)).toBe(false)
  })
})
