/**
 * What Home's Calendar card lists (PLAN-V35 T6-9), in plain data with no screen, so each rule has
 * its test: the events left today, else the next working day's.
 *
 * - **Left today:** a timed event that hasn't ended yet, the soonest first, then the all-day ones.
 *   An all-day event counts only until the working day ends: after that, with no timed event
 *   left, the card moves on to the next working day.
 * - **The next working day** is Monday to Friday: Friday's is Monday, and so is Saturday's.
 * - **A day in a week** is read from that week's own answer, so a day is never taken from a week
 *   that doesn't hold it.
 */
import type { CalendarEvent, CalendarWeek } from '@/api/hooks/calendar'
import { dayLists, layoutWeek } from './layout'
import { addDays, clockMinutes, timeWords, wallTime, weekdayOf, weekdayWord } from './time'
import { ALL_DAY, TODAY, TOMORROW, UNTIL } from './words'

export interface HomeRow {
  key: string
  /** "10:00 am", "Until 1:30 am" for one that began yesterday, or "All day". */
  when: string
  event: CalendarEvent
}

/** A day's events, the timed ones first. `after`: only what hasn't ended by then (minutes). */
export function rowsOn(
  events: readonly CalendarEvent[],
  day: string,
  zone: string,
  after: number | null = null,
): HomeRow[] {
  const [list] = dayLists(layoutWeek(events, [day], zone))
  if (!list) return []
  const timed = list.timed
    .filter((piece) => after === null || piece.endsAfter || piece.end > after)
    .map((piece) => ({
      key: piece.event.id,
      when:
        piece.startsBefore && piece.endsAfter
          ? ALL_DAY
          : piece.startsBefore
            ? `${UNTIL} ${timeWords(piece.end)}`
            : timeWords(piece.start),
      event: piece.event,
    }))
  const allDay = list.allDay.map((bar) => ({ key: bar.event.id, when: ALL_DAY, event: bar.event }))
  return [...timed, ...allDay]
}

/** The working day's end when the server's can't be read: 5:30 pm, its own default. */
const DAY_END = 17 * 60 + 30

/** What is left of today at `minutes`, from the week that holds it. */
export function leftToday(
  week: CalendarWeek,
  day: string,
  minutes: number,
  zone: string,
): HomeRow[] {
  const working = minutes < (clockMinutes(week.day_end) ?? DAY_END)
  return rowsOn(week.events, day, zone, minutes).filter((row) => working || !row.event.all_day)
}

/** The next day from Monday to Friday, after `day`. */
export function nextWorkingDay(day: string): string {
  let next = addDays(day, 1)
  while (weekdayOf(next) > 5) next = addDays(next, 1)
  return next
}

/** True when the week's answer holds this day (its seven days, in its own zone). */
export function holds(week: CalendarWeek, day: string, zone: string): boolean {
  const first = wallTime(week.starts_at, zone)?.day
  return first !== undefined && day >= first && day < addDays(first, 7)
}

/** "Today", "Tomorrow", or the weekday's name. */
export function dayName(day: string, today: string): string {
  if (day === today) return TODAY
  return day === addDays(today, 1) ? TOMORROW : weekdayWord(day)
}
