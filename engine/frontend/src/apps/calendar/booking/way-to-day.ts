/**
 * Where a booked meeting is on Calendar (PLAN-V41 T1-6): the address that shows its day, for "Show
 * it" and "Open Calendar" in its message. The look and the time stay as they are, or as this
 * browser keeps them, and so does everything else in the address.
 */
import { viewFrom, withDaysOnly } from '../params'
import { keptChoice } from '../remember'
import { nowIn, safeZone, wallTime } from '../time'
import { FIRST_CHOICE, firstOf, periodOf } from '../view'
import { CALENDAR_PATH } from '../words'

/**
 * `search`: Calendar's own, or '' from another page. Null: the day is on the screen already, as
 * the page opens there.
 */
export function wayToDay(search: string, day: string, today: string): string | null {
  const params = new URLSearchParams(search)
  const view = viewFrom(params) ?? { ...(keptChoice() ?? FIRST_CHOICE), at: null }
  if (periodOf(view.span, view.at ?? today, today).days.includes(day)) return null
  const first = firstOf(view.span, day)
  const at = first === firstOf(view.span, today) ? null : first
  const to = withDaysOnly(params, view, at).toString()
  return to ? `${CALENDAR_PATH}?${to}` : CALENDAR_PATH
}

/** The same, for a booking: its day in the person's own time zone. */
export function wayToBooking(
  search: string,
  { starts_at, time_zone }: { starts_at: string; time_zone: string },
  now: Date,
): string | null {
  const zone = safeZone(time_zone)
  const day = wallTime(starts_at, zone)?.day
  return day === undefined ? null : wayToDay(search, day, nowIn(now, zone).day)
}
