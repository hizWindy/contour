/** Which week "Check Calendar" opens (PLAN-V41 T1-6, `check-calendar.ts`). */
import { describe, expect, it } from 'vitest'
import { NOW } from '../fixtures'
import { weekOf } from './check-calendar'
import { THU_2, WED_10 } from './fixtures'

const MELBOURNE = 'Australia/Melbourne'

describe('weekOf', () => {
  // It is Tuesday 8 December 2026. This week is asked for without a day, as its page does.
  it.each<[string, string, string, ReturnType<typeof weekOf>]>([
    ['this week', WED_10, MELBOURNE, { address: '/calendar?week=2026-12-07', start: null }],
    [
      'next week',
      '2026-12-14T22:30:00Z',
      MELBOURNE,
      { address: '/calendar?week=2026-12-14', start: '2026-12-14' },
    ],
    [
      'last week, for a meeting that was moved from there',
      '2026-12-03T00:00:00Z',
      MELBOURNE,
      { address: '/calendar?week=2026-11-30', start: '2026-11-30' },
    ],
    // Monday 14 December 1:00 am in Melbourne is still Sunday 13 December in Perth.
    [
      'the week of the person’s own zone',
      '2026-12-13T14:00:00Z',
      'Australia/Perth',
      { address: '/calendar?week=2026-12-07', start: null },
    ],
    [
      'the same moment in Melbourne',
      '2026-12-13T14:00:00Z',
      MELBOURNE,
      { address: '/calendar?week=2026-12-14', start: '2026-12-14' },
    ],
    ['a moment that can’t be read', 'Wednesday', MELBOURNE, null],
  ])('%s', (_name, moment, zone, expected) => {
    expect(weekOf(moment, zone, new Date(NOW))).toEqual(expected)
  })

  it('a move’s week is the one of its new time', () => {
    expect(weekOf(THU_2, MELBOURNE, new Date(NOW))?.address).toBe('/calendar?week=2026-12-07')
  })
})
