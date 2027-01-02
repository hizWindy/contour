/**
 * The words that compare a week with the week before (PLAN-V41 T3-2): when both weeks were counted
 * to, more, fewer and the same, and the team's one line. Today is Friday 11 December 2026. Then the
 * words of the team's summary (T3-7): how many reports it is from, whose focus it is, and what it
 * says about itself. Last, words typed here that a sent report doesn't have (T3-9).
 */
import { describe, expect, it } from 'vitest'
import {
  changeWords,
  fromReportsWords,
  notInReportWords,
  summaryParts,
  summaryStateWords,
  teamChangeWords,
  teamSummaryTitle,
  upToWords,
} from './words'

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

describe("the team's summary", () => {
  it('has its week in its title, and how many reports were read', () => {
    expect(teamSummaryTitle('2026-11-30', '2026-12-06', TODAY)).toBe(
      'Team summary, 30 Nov to 6 Dec',
    )
    expect(fromReportsWords({ from_reports: 7, of_reports: 9 })).toBe('From 7 of 9 reports.')
    expect(fromReportsWords({ from_reports: 1, of_reports: 1 })).toBe('From 1 of 1 report.')
  })

  it.each([
    // The reports' own week, to its Sunday: the focus is for the week after it.
    ['2026-12-06', 'Focus for the week after'],
    // That week, Monday to Sunday.
    ['2026-12-07', "This week's focus"],
    ['2026-12-13', "This week's focus"],
    // It is over.
    ['2026-12-14', 'Focus for the week after'],
  ])('on %s the focus of 30 Nov to 6 Dec is called "%s"', (today, title) => {
    expect(summaryParts('2026-11-30', today).map((part) => part.title)).toEqual([
      'Wins',
      'Where people need help',
      title,
    ])
  })

  it.each([
    [{ writing: true, written_at: null, note: null }, "AI is writing the team's summary."],
    // At work again: what was wrong before is old.
    [
      { writing: true, written_at: THIS_MORNING, note: 'Claude was busy.' },
      'AI is adding the newest reports.',
    ],
    [{ writing: false, written_at: THIS_MORNING, note: 'Claude was busy.' }, 'Claude was busy.'],
    [{ writing: false, written_at: THIS_MORNING, note: null }, null],
    [{ writing: false, written_at: null, note: ' ' }, null],
  ])('%o says %s', (summary, words) => {
    expect(summaryStateWords(summary)).toBe(words)
  })
})

describe("words that a sent report doesn't have", () => {
  it('says when it was sent, when the server gave that', () => {
    expect(notInReportWords('2026-12-11T03:14:00Z')).toBe(
      'Not in your report. It was sent 11 Dec 2026, 2:14 pm, before these words were saved.',
    )
    expect(notInReportWords(null)).toBe(
      'Not in your report. It was sent before these words were saved.',
    )
  })
})
