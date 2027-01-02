/**
 * A made-up summary of the week for the tests (PLAN-V41 T2-7), as `GET /companies/week-summary`
 * gives it, over the meetings of `fixtures-meetings.ts`: it is Tuesday 8 December 2026, 10:15 am
 * in Melbourne, and AI wrote it at 6:41 am.
 *
 * Made-up names only: Northwind, Sample Logistics, Sample Labs, Sample Health, Jo Sample, Sam and
 * Priya.
 */
import type { MyWeekSummary, SummaryMeeting, SummarySource } from '@/api/hooks/week-summary'
import { MELBOURNE, NEXT_MONDAY, THIS_MONDAY } from './fixtures'
import {
  HEALTH_MONDAY,
  LABS_THURSDAY,
  LOGISTICS_WEDNESDAY,
  NORTHWIND_TODAY,
} from './fixtures-meetings'

const HUBSPOT = 'https://app.hubspot.com/contacts/1/record'

export const CALL_SOURCE: SummarySource = {
  kind: 'call',
  label: 'Call, 27 Nov',
  url: `${HUBSPOT}/0-48/501`,
}
export const MEETING_SOURCE: SummarySource = {
  kind: 'meeting',
  label: 'Meeting, 20 Nov',
  url: `${HUBSPOT}/0-47/502`,
}
export const NEWS_SOURCE: SummarySource = {
  kind: 'news',
  label: 'News, 1 Dec',
  url: 'https://news.example.com/sample-labs-hires',
}
/** What we said we'd do, from a call: kept in Contour, with no page of its own. */
export const PROMISE_SOURCE: SummarySource = { kind: 'promise', label: 'Call, 30 Nov', url: null }

/** Monday 3:00 pm: over, so what it was about is all there is. */
export const HEALTH_SUMMED: SummaryMeeting = {
  meeting: HEALTH_MONDAY,
  about: 'A first look at the Melbourne floor.',
  about_sources: [],
  suggestion: null,
  suggestion_sources: [],
  known: null,
}
/** Tuesday 10:00 am, under way. */
export const NORTHWIND_SUMMED: SummaryMeeting = {
  meeting: NORTHWIND_TODAY,
  about: 'Agreeing the scope of the fit-out.',
  about_sources: [MEETING_SOURCE],
  suggestion: null,
  suggestion_sources: [],
  known: null,
}
/** Wednesday 2:00 pm. */
export const LOGISTICS_SUMMED: SummaryMeeting = {
  meeting: LOGISTICS_WEDNESDAY,
  about: 'Choosing between the two test fits you sent.',
  about_sources: [MEETING_SOURCE],
  suggestion: 'Ask who signs off. Jo says the CFO decides.',
  suggestion_sources: [CALL_SOURCE, PROMISE_SOURCE],
  known: null,
}
/** Thursday 11:00 am: with no suggestion, code says what it knows. */
export const LABS_SUMMED: SummaryMeeting = {
  meeting: LABS_THURSDAY,
  about: 'A bigger floor, after the new hires.',
  about_sources: [NEWS_SOURCE],
  suggestion: null,
  suggestion_sources: [],
  known: 'Last contact 4 Dec, a meeting.',
}

/** AI's summary, written this morning. */
export function summaryOut(overrides: Partial<MyWeekSummary> = {}): MyWeekSummary {
  return {
    state: 'ready',
    week_start: THIS_MONDAY,
    time_zone: MELBOURNE,
    week: '4 client meetings. One is with a new client.',
    ai_written: true,
    written_at: '2026-12-07T19:41:00Z',
    copied_at: '2026-12-07T19:05:00Z',
    changed: false,
    notes: [],
    meetings: [HEALTH_SUMMED, NORTHWIND_SUMMED, LOGISTICS_SUMMED, LABS_SUMMED],
    can_write: true,
    worth_it: overrides.changed === true,
    why_not: null,
    writes_left: 6,
    stage: 0,
    steps: 2,
    ...overrides,
  }
}

/** Code's own lines only: each meeting's own words, and the last contact. */
export function ownSummary(overrides: Partial<MyWeekSummary> = {}): MyWeekSummary {
  return summaryOut({
    state: 'own',
    week: '2 client meetings, on Wednesday and Thursday.',
    ai_written: false,
    written_at: null,
    copied_at: null,
    worth_it: true,
    meetings: [
      {
        ...LOGISTICS_SUMMED,
        about: LOGISTICS_WEDNESDAY.title,
        about_sources: [],
        suggestion: null,
        suggestion_sources: [],
        known: 'Last contact 27 Nov, a call.',
      },
      {
        ...LABS_SUMMED,
        about: LABS_THURSDAY.title,
        about_sources: [],
        known: 'First meeting. Nothing saved yet.',
      },
    ],
    ...overrides,
  })
}

/** AI is off in Admin. */
export const AI_OFF = ownSummary({
  notes: ["AI is off for this. Here's what we know."],
  can_write: false,
  why_not: 'AI is off for this. An admin can switch it on in Admin, AI.',
})

/** A week with no client meeting. */
export function noMeetings(week: string = NEXT_MONDAY): MyWeekSummary {
  return summaryOut({
    state: 'no_meetings',
    week_start: week,
    week: null,
    ai_written: false,
    written_at: null,
    copied_at: null,
    meetings: [],
    can_write: false,
    why_not: "No client meetings this week. So there's nothing to sum up.",
  })
}
