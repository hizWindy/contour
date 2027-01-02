/** Board's rules (PLAN-V41 T2-4, choices 14 and 15). Made-up meetings only. */
import { describe, expect, it } from 'vitest'
import {
  BOARD_LISTS,
  boardRows,
  gotReady,
  listFrom,
  stepsOf,
  withList,
  type BoardList,
} from './board-lists'
import { MELBOURNE } from './fixtures'
import {
  clientMeeting,
  HEALTH_MONDAY,
  LABS_LAST_FRIDAY,
  LABS_THURSDAY,
  LOGISTICS_WEDNESDAY,
  MEETINGS,
  NORTHWIND_TODAY,
  rangeOf,
  TEAM_WEDNESDAY,
  TYPED_NEXT_WEEK,
} from './fixtures-meetings'
import { periodOf, type Span } from './view'

const TODAY = '2026-12-08'

function keys(span: Span, day: string, who: 'mine' | 'all' = 'mine'): Record<BoardList, string[]> {
  const period = periodOf(span, day, TODAY)
  const rows = boardRows(
    rangeOf(MEETINGS, { start: period.from, days: period.asked, who }),
    period,
    MELBOURNE,
  )
  const of = (list: BoardList): string[] => rows[list].map(({ key }) => key)
  return {
    to_prepare: of('to_prepare'),
    ready: of('ready'),
    needs_follow_up: of('needs_follow_up'),
  }
}

describe('which meeting is in which list', () => {
  it('is its step, and the other three steps are in none', () => {
    expect(keys('week', TODAY)).toEqual({
      to_prepare: [LOGISTICS_WEDNESDAY.key],
      ready: [NORTHWIND_TODAY.key, LABS_THURSDAY.key],
      needs_follow_up: [LABS_LAST_FRIDAY.key, HEALTH_MONDAY.key],
    })
  })

  it('follows the days on the screen, and the follow-ups are the last 7 days on any days', () => {
    const waiting = [LABS_LAST_FRIDAY.key, HEALTH_MONDAY.key]
    expect(keys('week', '2026-12-14')).toEqual({
      to_prepare: [],
      ready: [TYPED_NEXT_WEEK.key],
      needs_follow_up: waiting,
    })
    expect(keys('day', '2026-12-09')).toEqual({
      to_prepare: [LOGISTICS_WEDNESDAY.key],
      ready: [],
      needs_follow_up: waiting,
    })
    // A month is asked for in whole weeks, and shows its own days only.
    expect(keys('month', '2027-01-04')).toEqual({
      to_prepare: [],
      ready: [],
      needs_follow_up: waiting,
    })
  })

  it('has everyone’s on All', () => {
    expect(keys('week', TODAY, 'all').ready).toEqual([
      NORTHWIND_TODAY.key,
      TEAM_WEDNESDAY.key,
      LABS_THURSDAY.key,
    ])
  })
})

describe('the one list a phone shows', () => {
  it('is “To prepare”, unless the address says another', () => {
    const list = (search: string): BoardList => listFrom(new URLSearchParams(search))
    expect(list('')).toBe('to_prepare')
    expect(list('list=ready')).toBe('ready')
    expect(list('list=needs_follow_up&who=all')).toBe('needs_follow_up')
    expect(list('list=done')).toBe('to_prepare')
  })

  it('is written only when it is another, and keeps the rest of the address', () => {
    const params = new URLSearchParams('look=board&list=ready&who=all')
    for (const list of BOARD_LISTS) {
      expect(listFrom(withList(params, list))).toBe(list)
      expect(withList(params, list).get('who')).toBe('all')
    }
    expect(withList(params, 'to_prepare').toString()).toBe('look=board&who=all')
  })
})

describe('whose pre-read just got ready', () => {
  const was = clientMeeting({ key: 'meeting:1', step: 'to_prepare' })
  const now = clientMeeting({ key: 'meeting:1', step: 'ready' })

  it('is mine, from “To prepare” to “Ready” between two answers', () => {
    expect(gotReady(stepsOf([was]), [now])).toEqual([now])
  })

  it.each([
    ['one that was ready already', [now], now],
    ['one nobody had seen before', [], now],
    ['a teammate’s', [{ ...was, mine: false }], { ...now, mine: false }],
    ['one that is still being prepared', [was], was],
    ['one that was called off', [was], { ...now, step: 'cancelled' as const }],
  ])('isn’t %s', (_, before, item) => {
    expect(gotReady(stepsOf(before), [item])).toEqual([])
  })
})
