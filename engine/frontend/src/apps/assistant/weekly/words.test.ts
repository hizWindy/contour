/**
 * The words that compare a week with the week before (PLAN-V41 T3-2): when both weeks were counted
 * to, more, fewer and the same, and the team's one line. Today is Friday 11 December 2026.
 */
import { describe, expect, it } from 'vitest'
import { changeWords, teamChangeWords, upToWords } from './words'

const TODAY = '2026-12-11'
/** 6:04 am in Melbourne on that Friday. */
const THIS_MORNING = '2026-12-10T19:04:00Z'

describe('up to when both weeks were counted', () => {
  it.each([
    [THIS_MORNING, 'up to this morning'],
    // A copy someone asked for in the afternoon, and at noon.
    ['2026-12-11T03:14:00Z', 'up to 2:14 pm today'],
    ['2026-12-11T01:00:00Z', 'up to 12:00 pm today'],
    // Today's copy never came: yesterday's.
    ['2026-12-09T19:04:00Z', 'up to 10 Dec, 6:04 am'],
    [null, null],
  ])('%s reads as %s', (until, words) => {
    expect(upToWords(until, TODAY)).toBe(words)
  })
})

describe('a number against the week before', () => {
  it.each([
    [8, THIS_MORNING, '8 more than last week, up to this morning.'],
    [-3, THIS_MORNING, '3 fewer than last week, up to this morning.'],
    [0, THIS_MORNING, 'The same as last week, up to this morning.'],
    [8, null, '8 more than the week before.'],
    [-1200, null, '1,200 fewer than the week before.'],
    [0, null, 'The same as the week before.'],
  ])('%s', (by, until, words) => {
    expect(changeWords(by, until, TODAY)).toBe(words)
  })
})

describe("the team's line", () => {
  it('has the three numbers in one sentence', () => {
    expect(
      teamChangeWords(
        { calls: 1, first_meetings: -1, pre_reads_sent: 0, until: THIS_MORNING },
        TODAY,
      ),
    ).toBe(
      'The team against last week, up to this morning: 1 more call, 1 fewer first meeting, the same number of pre-reads sent.',
    )
  })
})
