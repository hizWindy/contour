/**
 * The Calendar tab's address (PLAN-V35 T6-9): the week shown is in it, as its Monday
 * (`?week=2026-12-14`). This week has none, so the tab's plain address is always this week.
 */
import { mondayOf, readDay } from './time'

/** The address's word for the week shown. */
export const WEEK_PARAM = 'week'

/** The week the address asks for, as its Monday, or null for this week (or a day that isn't one). */
export function weekFrom(params: URLSearchParams): string | null {
  const day = readDay(params.get(WEEK_PARAM))
  return day === null ? null : mondayOf(day)
}
