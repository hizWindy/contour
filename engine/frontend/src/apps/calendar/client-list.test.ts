/**
 * What Table and Board say with nothing to show (PLAN-V41 T2-3 and T2-4): that there are none only
 * when it is known.
 */
import { describe, expect, it } from 'vitest'
import type { MeetingRange } from '@/api/hooks/meetings'
import { BOARD_LISTS } from './board-lists'
import { emptyBoardList, emptyList, isOutside } from './client-list'
import { rangeOf } from './fixtures-meetings'
import { periodOf, type Period } from './view'

const TODAY = '2026-12-08'
const WEEK = periodOf('week', TODAY, TODAY)
const HELD = 'Contour holds meetings from 90 days back to 60 days ahead.'

describe('the days our copy of HubSpot holds', () => {
  // `rangeOf` holds 9 September 2026 to 6 February 2027.
  it.each([
    ['week', '2026-12-08', false],
    ['day', '2026-09-09', false],
    ['day', '2026-09-08', true],
    ['day', '2027-02-06', false],
    ['day', '2027-02-07', true],
    // Some of its days are held, and some aren't.
    ['month', '2026-09-20', true],
    ['month', '2027-02-01', true],
    ['month', '2027-01-15', false],
  ] as const)('a %s on %s is outside: %s', (span, day, outside) => {
    expect(isOutside(rangeOf([]), periodOf(span, day, TODAY))).toBe(outside)
  })
})

describe('an empty list', () => {
  it('says there are none, for the time on the screen, with a way to book one', () => {
    expect(emptyList(rangeOf([]), WEEK)).toEqual({
      title: 'No client meetings this week.',
      why: null,
      book: true,
    })
    expect(emptyList(rangeOf([]), periodOf('day', TODAY, TODAY)).title).toBe(
      'No client meetings on this day.',
    )
    expect(emptyList(rangeOf([]), periodOf('month', TODAY, TODAY)).title).toBe(
      'No client meetings this month.',
    )
  })

  it('says that the days aren’t held instead', () => {
    expect(emptyList(rangeOf([]), periodOf('month', '2027-04-01', TODAY))).toEqual({
      title: HELD,
      why: null,
      book: false,
    })
  })

  it('says why in the server’s words, before anything else', () => {
    const why = "HubSpot isn't connected. The ones booked or typed in here still show."
    const mine = rangeOf([], {}, { sentence: ` ${why} ` })
    const title = 'No client meetings to show yet.'
    expect(emptyList(mine, WEEK)).toEqual({ title, why, book: true })
    // A booking of mine wouldn't show under My team.
    const team = rangeOf([], { who: 'team' }, { sentence: why })
    expect(emptyList(team, periodOf('month', '2027-04-01', TODAY))).toEqual({
      title,
      why,
      book: false,
    })
  })
})

describe('one of Board’s lists with no card in it', () => {
  const words = (range: MeetingRange, period: Period): string[] =>
    BOARD_LISTS.map((list) => emptyBoardList(range, period, list))

  it('says there are none, each in its own words', () => {
    expect(words(rangeOf([]), WEEK)).toEqual([
      'Nothing to prepare.',
      'Nothing ready yet.',
      'No follow-ups waiting.',
    ])
  })

  it('doesn’t say so of days that aren’t held: the last 7 always are', () => {
    expect(words(rangeOf([]), periodOf('month', '2027-04-01', TODAY))).toEqual([
      'Nothing to show for these days.',
      'Nothing to show for these days.',
      'No follow-ups waiting.',
    ])
  })

  it('doesn’t say so while HubSpot’s meetings aren’t here', () => {
    const range = rangeOf([], {}, { sentence: "HubSpot isn't connected." })
    expect(words(range, WEEK)).toEqual(BOARD_LISTS.map(() => 'Nothing to show yet.'))
  })
})
