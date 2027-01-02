/**
 * What Calendar shows (PLAN-V41 T2-2, choices 10 and 16): one look (Calendar, Table or Board) over
 * one period, a day, a week or a month. Plain functions with no screen, so each rule has its test.
 *
 * - **Weeks start on Monday,** and a month is drawn in whole weeks: four, five or six.
 * - **What is asked for is always whole weeks.** A day asks for its week, so Day and Week share one
 *   answer, and the next day in the same week asks for nothing.
 * - **You keep your place** when the time changes. Today wins while it is on the screen, and the
 *   last day looked at in Day wins over it. Else a week goes to the month most of its days are in
 *   (its Thursday's), and a month to its first such week. So Week and Month never drift apart.
 */
import type { MeetingRangeQuery } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import {
  addDays,
  addMonths,
  daysFrom,
  fullDay,
  mondayOf,
  monthDays,
  monthOf,
  monthWeeks,
  monthWords,
  shortDayWords,
  shortMonthWords,
  shortWeekWords,
  weekDays,
  weekWords,
} from './time'

/** A laptop: the grids have room for seven columns. Under it, a list by day. */
export const GRID = '(min-width: 1024px)'

export const LOOKS = ['calendar', 'table', 'board'] as const
export type Look = (typeof LOOKS)[number]

/** The Time switch: a day, a week or a month. */
export const SPANS = ['day', 'week', 'month'] as const
export type Span = (typeof SPANS)[number]

/** The two switches: what opens the first time, and what the browser keeps. */
export interface Choice {
  look: Look
  span: Span
}

export const FIRST_CHOICE: Choice = { look: 'calendar', span: 'week' }

export interface CalendarView extends Choice {
  /** The period's first day (the day, the Monday or the 1st), or null for the one now is in. */
  at: string | null
}

/** The days on the screen. */
export interface Period {
  span: Span
  /** Its first day: the day itself, the week's Monday, or the month's 1st. */
  first: string
  /** Its own days, in order. */
  days: readonly string[]
  /** What is asked for: whole weeks, from this Monday, and how many days. */
  from: string
  asked: number
  /** Today is one of its days. */
  hasToday: boolean
}

/** The first day of the period a day is in. */
export function firstOf(span: Span, day: string): string {
  return span === 'day' ? day : span === 'week' ? mondayOf(day) : monthOf(day)
}

/** The period a day is in. */
export function periodOf(span: Span, day: string, today: string | null): Period {
  const first = firstOf(span, day)
  const days = span === 'day' ? [first] : span === 'week' ? weekDays(first) : monthDays(first)
  const weeks = span === 'month' ? monthWeeks(first) : { start: mondayOf(first), days: 7 }
  return {
    span,
    first,
    days,
    from: weeks.start,
    asked: weeks.days,
    hasToday: today !== null && days.includes(today),
  }
}

/** Every day asked for: a month's grid shows the days around it too. */
export function askedDays(period: Period): string[] {
  return daysFrom(period.from, period.asked)
}

/** One week of days, which is what the server gives when no number of days is asked. */
const WEEK = 7

/**
 * The first day to ask for, or null for this week: the server says which week that is, in the
 * person's own time zone. Home's card asks the same, so the two share one answer.
 */
export function startOf(period: Period, today: string): string | null {
  return period.asked === WEEK && period.from === mondayOf(today) ? null : period.from
}

/** What is asked of our own copy: only what differs from the server's own, so one key each. */
export function rangeQuery(
  start: string | null,
  days: number,
  who: MeetingWho = 'mine',
): MeetingRangeQuery {
  return {
    ...(start === null ? {} : { start }),
    ...(days === WEEK ? {} : { days }),
    ...(who === 'mine' ? {} : { who }),
  }
}

/** The period after this one (`by` 1), or before it (-1), by its first day. */
export function stepFrom(period: Period, by: 1 | -1): string {
  if (period.span === 'month') return addMonths(period.first, by)
  return addDays(period.first, period.span === 'week' ? by * 7 : by)
}

/** The day to stay at when the time changes from this period to a `span`. */
export function placeIn(
  period: Period,
  span: Span,
  { today, last }: { today: string | null; last: string | null },
): string {
  if (last !== null && period.days.includes(last)) return last
  if (today !== null && period.days.includes(today)) return today
  // A week belongs to its Thursday's month, and the week with the 4th always belongs to the month.
  if (period.span === 'week' && span === 'month') return addDays(period.first, 3)
  if (period.span === 'month' && span === 'week') return addDays(period.first, 3)
  return period.first
}

/**
 * The week that Summary sums up (PLAN-V41 T2-7), by its Monday: this week while today is on the
 * screen, else the week on the screen, or a month's first one.
 */
export function weekToSumUp(period: Period, today: string): string {
  if (period.hasToday) return mondayOf(today)
  return firstOf('week', placeIn(period, 'week', { today: null, last: null }))
}

/** "Tuesday 8 December 2026", "7 to 13 December 2026" or "December 2026". */
export function periodWords({ span, first }: Pick<Period, 'span' | 'first'>): string {
  return span === 'day' ? fullDay(first) : span === 'week' ? weekWords(first) : monthWords(first)
}

/** The same in short, for the row of buttons: "Tue 8 Dec", "7 to 13 Dec" or "December". */
export function shortPeriodWords(
  { span, first }: Pick<Period, 'span' | 'first'>,
  today: string | null,
): string {
  return span === 'day'
    ? shortDayWords(first, today)
    : span === 'week'
      ? shortWeekWords(first, today)
      : shortMonthWords(first, today)
}
