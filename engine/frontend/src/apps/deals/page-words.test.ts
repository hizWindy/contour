/**
 * A deal page's words and rules (PLAN-V32 T2-4 and T2-5), as plain functions: the header's close
 * date, each person's last call, Since your last contact, the review's quiet line, the risks' and
 * checks' counts, a button for each kind of step, This week before Claude's review, and the rows
 * of "Missing for the {stage} stage". Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { ReportSource } from '@/api/types'
import { RED, dealOut, readyReview, sampleDeal, sampleReview } from './fixtures'
import { actionPlanOf, missingRowsOf, stepsOf, thisWeekOf, type ActionAccess } from './page-data'
import {
  allChecksTitle,
  allFieldsTitle,
  clearWords,
  closeLine,
  droppedWords,
  missingTitle,
  personCallWords,
  readFromWords,
  reviewedWords,
  risksTitle,
  sinceDate,
  sinceSource,
  sinceTitle,
} from './page-words'

/** The checks' day in the fixtures: Monday 30 Nov 2026. */
const TODAY = '2026-11-30'

describe("the header's close date (choice 12)", () => {
  it.each([
    ['2026-12-15', 'closes 15 Dec, in 15 days', false],
    ['2026-11-30', 'closes today', false],
    ['2026-12-01', 'closes 1 Dec, tomorrow', false],
    ['2027-03-01', 'closes 1 Mar 2027, in 3 months', false],
    ['2026-11-11', 'close date passed 11 Nov, 19 days ago', true],
    ['2026-11-29', 'close date passed 29 Nov, 1 day ago', true],
  ])('%s reads "%s"', (date, words, overdue) => {
    expect(closeLine(date, TODAY)).toEqual({ words, overdue })
  })

  it('is left out with no close date', () => {
    expect(closeLine(null, TODAY)).toBeNull()
  })
})

describe("a person's last call (choice 15)", () => {
  const none = { last_call: null, last_call_outcome: null, last_contact: null }
  it.each([
    [
      { ...none, last_call: '2026-11-02', last_call_outcome: 'Connected' },
      'last call 2 Nov, connected',
    ],
    [
      { ...none, last_call: '2026-11-02', last_call_outcome: 'No answer' },
      'last tried 2 Nov, no answer',
    ],
    [
      { ...none, last_call: '2026-11-02', last_call_outcome: 'Left voicemail' },
      'last tried 2 Nov, left voicemail',
    ],
    [{ ...none, last_call: '2026-11-02', last_call_outcome: '  ' }, 'last call 2 Nov'],
    [{ ...none, last_contact: '2026-09-08' }, 'last contact 8 Sep'],
    [none, 'no contact on record'],
  ])('%o reads "%s"', (person, words) => {
    expect(personCallWords(person, TODAY)).toBe(words)
  })
})

describe('Since your last contact (choice 17)', () => {
  it('says when the last contact was, and whether it was a call', () => {
    expect(sinceTitle({ last_contact: '2026-11-02', by_call: true }, TODAY)).toBe(
      'Since your last contact · call on 2 Nov',
    )
    expect(sinceTitle({ last_contact: '2026-11-02', by_call: false }, TODAY)).toBe(
      'Since your last contact · 2 Nov',
    )
    expect(sinceTitle({ last_contact: null, by_call: false }, TODAY)).toBe(
      'Since your last contact · none on record',
    )
  })

  it('dates each sign short, and a month alone as its name, never the raw date', () => {
    expect(sinceDate('2026-11-28', TODAY)).toBe('28 Nov')
    expect(sinceDate('2026-11', TODAY)).toBe('Nov')
    expect(sinceDate('2025-12', TODAY)).toBe('Dec 2025')
    expect(sinceDate('2025-12-02', TODAY)).toBe('2 Dec 2025')
  })

  it("names each source as the research report does, a web page by its site, and an unknown source by its link's site", () => {
    expect(
      sinceSource({ source: 'property_daily', source_url: 'https://news.example.com/a' }),
    ).toBe('Property Daily')
    expect(sinceSource({ source: 'signalhire', source_url: null })).toBe('Signal Hire')
    expect(sinceSource({ source: 'web', source_url: 'https://www.jobs.example.com/a' })).toBe(
      'jobs.example.com',
    )
    expect(sinceSource({ source: 'web', source_url: null })).toBe('Web page')
    expect(sinceSource({ source: 'web', source_url: 'javascript:alert(1)' })).toBe('Web page')
    expect(
      sinceSource({ source: 'core_signal', source_url: 'https://signals.example.com/n' }),
    ).toBe('Core Signal')
    // A source this page has no name for yet, like one a later plan adds, goes by its site.
    const later = 'news_feed' as ReportSource
    expect(sinceSource({ source: later, source_url: 'https://signals.example.com/n' })).toBe(
      'signals.example.com',
    )
  })
})

describe("the review's quiet line (choice 16)", () => {
  it('says what it read: the calls only when known, and the report when used', () => {
    expect(readFromWords(null, false)).toBe('from the deal and its checks')
    expect(readFromWords(0, false)).toBe('from the deal and its checks')
    expect(readFromWords(1, false)).toBe('from the deal, its checks and 1 call')
    expect(readFromWords(10, true)).toBe(
      'from the deal, its checks, 10 calls and the research report',
    )
    expect(readFromWords(null, true)).toBe('from the deal, its checks and the research report')
  })

  it('says when, in Melbourne time: today, yesterday, or the day', () => {
    // 7:02 am on 30 Nov in Melbourne (+11:00).
    expect(reviewedWords('2026-11-29T20:02:00Z', TODAY)).toBe('Reviewed today, 7:02 am.')
    expect(reviewedWords('2026-11-29T05:10:00Z', TODAY)).toBe('Reviewed yesterday, 4:10 pm.')
    expect(reviewedWords('2026-11-27T20:02:00Z', TODAY)).toBe('Reviewed 28 Nov, 7:02 am.')
  })

  it('counts the lines left out', () => {
    expect(droppedWords(1)).toBe('1 line left out: it had no source.')
    expect(droppedWords(2)).toBe('2 lines left out: they had no source.')
  })
})

describe('the counts and titles (choices 14 to 16)', () => {
  it('names the missing part by its stage, or this stage with none', () => {
    expect(missingTitle('Proposal')).toBe('Missing for the Proposal stage')
    expect(missingTitle('  ')).toBe('Missing for this stage')
    expect(missingTitle(null)).toBe('Missing for this stage')
  })

  it('counts the risks and the clear checks', () => {
    expect(risksTitle(2)).toBe('Risks · 2')
    expect(risksTitle(0)).toBe('Risks')
    expect(clearWords(6, 2, 8)).toBe('6 other checks clear')
    expect(clearWords(1, 1, 2)).toBe('1 other check clear')
    expect(clearWords(8, 0, 8)).toBe('All 8 checks clear')
    expect(clearWords(6, 0, 8)).toBe('6 checks clear')
    expect(allChecksTitle(8)).toBe('All checks · 8')
    expect(allFieldsTitle(14)).toBe('All HubSpot fields · 14')
  })
})

describe('a button for each kind of step (choice 18)', () => {
  const full: ActionAccess = {
    canAct: true,
    hasEmail: true,
    canTask: true,
    callHref: '/companies/201?prep=1',
  }

  it('follows the kind', () => {
    expect(actionPlanOf('email', full)).toEqual({ type: 'email' })
    expect(actionPlanOf('call', full)).toEqual({ type: 'call', href: '/companies/201?prep=1' })
    expect(actionPlanOf('task', full)).toEqual({ type: 'task', taskKind: 'todo' })
    // A review saved before PLAN-V32 has no kind.
    expect(actionPlanOf(null, full)).toEqual({ type: 'task', taskKind: 'todo' })
    expect(actionPlanOf(undefined, full)).toEqual({ type: 'task', taskKind: 'todo' })
  })

  it('is a task of the same kind when the email or call prep is missing', () => {
    expect(actionPlanOf('email', { ...full, hasEmail: false })).toEqual({
      type: 'task',
      taskKind: 'email',
    })
    expect(actionPlanOf('call', { ...full, callHref: null })).toEqual({
      type: 'task',
      taskKind: 'call',
    })
  })

  it('is none for a Viewer, and no task without a HubSpot user', () => {
    for (const kind of ['email', 'call', 'task', null] as const) {
      expect(actionPlanOf(kind, { ...full, canAct: false })).toBeNull()
    }
    const noUser = { ...full, canTask: false }
    expect(actionPlanOf('email', noUser)).toEqual({ type: 'email' })
    expect(actionPlanOf('call', noUser)).toEqual({ type: 'call', href: '/companies/201?prep=1' })
    expect(actionPlanOf('task', noUser)).toBeNull()
    expect(actionPlanOf('call', { ...noUser, callHref: null })).toBeNull()
  })
})

describe("This week and the steps before Claude's review (choice 13)", () => {
  const before = { ready: null, body: null }

  it("takes the quick review's, its kind from the deal's row", () => {
    const deal = dealOut(RED)
    expect(thisWeekOf(deal, before)).toEqual({
      text: 'Call the main contact this week',
      sources: [],
      kind: 'call',
      from_checks: true,
    })
    expect(thisWeekOf(dealOut({ ...RED, next_step: 'open' }), before)?.kind).toBe('task')
    expect(stepsOf(deal, before).every((step) => step.kind === 'task')).toBe(true)
  })

  it("takes Claude's once ready, at most 3 steps", () => {
    const review = sampleReview()
    const view = { ready: review, body: review.review }
    const deal = sampleDeal()
    expect(thisWeekOf(deal, view)).toBe(review.review?.this_week)
    expect(stepsOf(deal, view)).toHaveLength(3)
  })
})

describe('the rows of "Missing for the {stage} stage" (choice 14)', () => {
  it("joins each empty field to the review's line and fill for it, then the other fills", () => {
    const review = sampleReview()
    const { rows, lines } = missingRowsOf(sampleDeal(), { body: review.review })
    expect(rows.map((row) => [row.field, row.label, row.line !== null, row.fill !== null])).toEqual(
      [
        ['next_step', 'Next step', true, true],
        ['decision_maker_tagged', 'Decision maker tagged', true, false],
        ['second_contact_talked_to', 'Second contact talked to', false, true],
      ],
    )
    expect(lines).toEqual([])
  })

  it('keeps a line with no field, or for a field filled since, as a plain line', () => {
    const ready = readyReview()
    if (!ready.review) throw new Error('No review')
    const body = {
      ...ready.review,
      missing: [
        { text: 'No decision maker is tagged on the deal.', sources: ['F4'] },
        { text: 'The stage has no date.', sources: ['F4'], field: 'stage_date' },
      ],
      fills: [],
    }
    const { rows, lines } = missingRowsOf(dealOut(RED), { body })
    expect(rows.every((row) => row.line === null && row.fill === null)).toBe(true)
    expect(lines.map((line) => line.text)).toEqual([
      'No decision maker is tagged on the deal.',
      'The stage has no date.',
    ])
  })

  it("before Claude's review, the rows are the deal's empty fields alone", () => {
    const { rows, lines } = missingRowsOf(dealOut(RED), { body: null })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((row) => row.line === null && row.fill === null)).toBe(true)
    expect(lines).toEqual([])
  })
})
