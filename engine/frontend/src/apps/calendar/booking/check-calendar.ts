/**
 * "Check Calendar", for a booking or a move that nobody knows the end of (PLAN-V41 T1-6): the
 * person looks for themselves. The days of its week are read from Outlook again, not from what the
 * server kept of them, and so is everything else that shows a meeting.
 */
import type { QueryClient } from '@tanstack/react-query'
import { bookingsChanged } from '@/api/hooks/bookings'
import { calendarKeys, syncWeek, type OutlookConnection } from '@/api/hooks/calendar'
import { WEEK_PARAM } from '../params'
import { nowIn, safeZone, wallTime } from '../time'
import { periodOf, startOf } from '../view'
import { CALENDAR_PATH } from '../words'

/** The week a moment is in: its address on Calendar, and its first day as that page asks for it. */
export function weekOf(
  moment: string,
  zone: string,
  now: Date,
): { address: string; start: string | null } | null {
  const day = wallTime(moment, zone)?.day
  if (day === undefined) return null
  const today = nowIn(now, zone).day
  const week = periodOf('week', day, today)
  return { address: `${CALENDAR_PATH}?${WEEK_PARAM}=${week.first}`, start: startOf(week, today) }
}

/**
 * Asks Outlook again, and gives the address that shows the week. `zone`: the person's own, as the
 * booking's check said it. Null: as their connection says it.
 */
export function checkCalendar(client: QueryClient, moment: string, zone: string | null): string {
  bookingsChanged(client)
  const known = client.getQueryData<OutlookConnection>(calendarKeys.connection())?.time_zone
  const week = weekOf(moment, safeZone(zone ?? known), new Date())
  if (week === null) return CALENDAR_PATH
  // What goes wrong here the page says itself, with Try again.
  syncWeek(client, week.start).catch(() => undefined)
  return week.address
}
