/**
 * The Calendar tab's address (PLAN-V35 T6-9, PLAN-V41 T2-2 choice 10): which look, which time and
 * which days it shows, so a reload and a shared link open the same view.
 *
 * - `?look=table` or `board`, and `?time=day`, `week` or `month`: the two switches.
 * - The days: `?day=2026-12-09`, `?week=2026-12-14` (its Monday) or `?month=2027-01`. Today, this
 *   week and this month have none, so a kept link always opens on now.
 * - **An address that names any of these says the whole view.** What it leaves out is the first
 *   choice: Calendar, and the time its days are of. So an old link with only `?week=` still opens
 *   that week, whatever this browser kept.
 * - **A plain address** opens on the last choice kept in the browser (`remember.ts`).
 * - `?who=team` or `all`: whose meetings Table and Board show. Mine has no word for it, and the
 *   browser keeps none, so they open on "My meetings" each time (choice 15).
 */
import type { MeetingWho } from '@/api/types'
import { SUMMARY_PARAM } from './address'
import { mondayOf, monthOf, readDay } from './time'
import {
  FIRST_CHOICE,
  firstOf,
  LOOKS,
  SPANS,
  type CalendarView,
  type Choice,
  type Look,
  type Span,
} from './view'

/** The address's words for the two switches. */
export const LOOK_PARAM = 'look'
export const TIME_PARAM = 'time'
/** The address's word for the week shown, and for the day or the month. */
export const WEEK_PARAM = 'week'
export const DAY_PARAM = 'day'
export const MONTH_PARAM = 'month'

const DAYS_PARAM: Readonly<Record<Span, string>> = {
  day: DAY_PARAM,
  week: WEEK_PARAM,
  month: MONTH_PARAM,
}

/** The days the address asks for with this time, by their first, or null for now. */
function daysFromAddress(params: URLSearchParams, span: Span): string | null {
  const value = params.get(DAYS_PARAM[span])
  if (span === 'month') {
    const day = value !== null && /^\d{4}-\d{2}$/.test(value) ? readDay(`${value}-01`) : null
    return day === null ? null : monthOf(day)
  }
  const day = readDay(value)
  return day === null ? null : firstOf(span, day)
}

/**
 * The view the address names, or null for a plain one: then the browser's own choice shows. A word
 * it doesn't know counts as left out.
 */
export function viewFrom(params: URLSearchParams): CalendarView | null {
  const look = LOOKS.find((value): value is Look => value === params.get(LOOK_PARAM))
  const time = SPANS.find((value): value is Span => value === params.get(TIME_PARAM))
  const named = time ?? SPANS.find((span) => daysFromAddress(params, span) !== null)
  if (look === undefined && named === undefined) return null
  const span = named ?? FIRST_CHOICE.span
  return { look: look ?? FIRST_CHOICE.look, span, at: daysFromAddress(params, span) }
}

/** The address with these days. `at` null: now's own, which the address leaves out. */
function withDays(params: URLSearchParams, span: Span, at: string | null): void {
  for (const name of Object.values(DAYS_PARAM)) params.delete(name)
  if (at !== null) params.set(DAYS_PARAM[span], span === 'month' ? at.slice(0, 7) : at)
}

/**
 * The address's search for a view. Both switches are written, the first choice too, so that the
 * link says the same to someone whose browser kept another. Everything else in it stays.
 */
export function withView(params: URLSearchParams, view: CalendarView): URLSearchParams {
  const next = new URLSearchParams(params)
  next.set(LOOK_PARAM, view.look)
  next.set(TIME_PARAM, view.span)
  withDays(next, view.span, view.at)
  return next
}

/**
 * The same look and time, with other days. In an address that names neither switch (a first
 * visit), the days alone are enough: `?week=2026-12-14`.
 */
export function withDaysOnly(
  params: URLSearchParams,
  { look, span }: Choice,
  at: string | null,
): URLSearchParams {
  const first = look === FIRST_CHOICE.look && span === FIRST_CHOICE.span
  if (!first || params.has(LOOK_PARAM) || params.has(TIME_PARAM)) {
    return withView(params, { look, span, at })
  }
  const next = new URLSearchParams(params)
  withDays(next, span, at)
  return next
}

/** The week whose Summary is open, by its Monday, or null. Any of its days opens it. */
export function summaryFrom(params: URLSearchParams): string | null {
  const day = readDay(params.get(SUMMARY_PARAM))
  return day === null ? null : mondayOf(day)
}

/** The address's word for whose meetings Table and Board show. */
export const WHO_PARAM = 'who'

/** Whose meetings: mine, unless the address says my team's or everyone's. */
export function whoFrom(params: URLSearchParams): MeetingWho {
  const who = params.get(WHO_PARAM)
  return who === 'team' || who === 'all' ? who : 'mine'
}

export function withWho(params: URLSearchParams, who: MeetingWho): URLSearchParams {
  const next = new URLSearchParams(params)
  if (who === 'mine') next.delete(WHO_PARAM)
  else next.set(WHO_PARAM, who)
  return next
}

/**
 * What else the tab's address can ask for: the booking card (`?book=1`, as Home's quick action and
 * Ctrl+K open it), and the meeting that is open (`address.ts`).
 */
export { bookingIdFrom, BRIEF_PARAM, FOLLOW_UP_PARAM } from './address'
