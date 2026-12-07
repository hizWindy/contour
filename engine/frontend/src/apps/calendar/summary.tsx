/**
 * Calendar's status line (PLAN-V33 T5-1, PLAN-V35 T6-9): "**2 events** left today", on the phone
 * Home's "Your work". It reads this week, the same read as the tab's and Home's card. Loaded late
 * (`lateSummary`), with Calendar's hooks, so the first visit stays as it was.
 *
 * - **Left today:** the timed events that haven't ended yet. An all-day one isn't counted: it
 *   isn't something still to come.
 * - **Not connected:** it says so, since the phone Home has no Calendar card to say it.
 * - **Off, a failed read, or a week that isn't today's:** no line.
 */
import { useCalendarWeek, type CalendarWeek } from '@/api/hooks/calendar'
import { useCan } from '@/auth/can'
import { useMinute } from '@/lib/use-minute'
import { StatusLine, StatusText } from '@/shell/status-line'
import { holds, rowsOn } from './home-day'
import { safeZone, wallTime } from './time'
import { EVENTS_LEFT_TODAY, NOTHING_LEFT_TODAY, OUTLOOK_NOT_CONNECTED } from './words'

/** How many timed events are left today, or null when this answer can't say. */
function leftToday(week: CalendarWeek, now: Date): number | null {
  const zone = safeZone(week.time_zone)
  const today = wallTime(now, zone)
  if (today === null || !holds(week, today.day, zone)) return null
  return rowsOn(week.events, today.day, zone, today.minutes).filter((row) => !row.event.all_day)
    .length
}

function EventsLeft() {
  const week = useCalendarWeek(null)
  const now = useMinute()
  const data = week.data
  if (data === undefined) {
    return <StatusLine facts={[{ count: week.isError ? null : undefined, ...EVENTS_LEFT_TODAY }]} />
  }
  if (data.state === 'not_connected' || data.state === 'reconnect') {
    return <StatusText>{OUTLOOK_NOT_CONNECTED}</StatusText>
  }
  if (data.state === 'off') return null
  const count = leftToday(data, now)
  if (count === 0) return <StatusText>{NOTHING_LEFT_TODAY}</StatusText>
  return <StatusLine facts={[{ count, ...EVENTS_LEFT_TODAY }]} />
}

/** Only with the "Book meetings in Outlook" tick, as the project itself. */
export default function CalendarSummary() {
  return useCan('calendar.book') ? <EventsLeft /> : null
}
