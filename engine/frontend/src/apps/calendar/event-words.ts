/**
 * An event in words (PLAN-V35 T6-9): when it is, and the one line a screen reader hears for it.
 * Plain functions with no screen. The times are the person's own (`time.ts`).
 */
import type { CalendarEvent } from '@/api/hooks/calendar'
import { BOOKING_MARK, MOVING_MARK } from './booking/mark-words'
import type { DayPiece } from './layout'
import type { WeekEvent } from './marks'
import {
  addDays,
  DAY_MINUTES,
  daysBetween,
  longDay,
  rangeWords,
  shortDay,
  shortWeekday,
  timeWords,
  utcDay,
  wallTime,
} from './time'
import type { Period } from './view'
import { clientMeeting, NOT_KNOWN, STEP_WORDS } from './view-words'
import { ALL_DAY, BOOKED_HERE, FREE, TENTATIVE, UNTIL } from './words'

/** "Tuesday 8 December, 10:00 to 11:00 am", "All day, Friday 11 December", or null if unreadable. */
export function whenWords(event: CalendarEvent, zone: string): string | null {
  if (event.all_day) {
    const first = utcDay(event.starts_at)
    const end = utcDay(event.ends_at)
    if (first === null || end === null) return null
    const last = end > first ? addDays(end, -1) : first
    return last === first
      ? `${ALL_DAY}, ${longDay(first)}`
      : `${ALL_DAY}, ${shortDay(first)} to ${shortDay(last)}`
  }
  const from = wallTime(event.starts_at, zone)
  let to = wallTime(event.ends_at, zone)
  if (from === null || to === null) return null
  if (to.minutes === 0 && to.day > from.day) {
    to = { day: addDays(to.day, -1), minutes: DAY_MINUTES }
  }
  if (to.day <= from.day) {
    return to.minutes <= from.minutes
      ? `${longDay(from.day)}, ${timeWords(from.minutes)}`
      : `${longDay(from.day)}, ${rangeWords(from.minutes, to.minutes)}`
  }
  return `${shortDay(from.day)}, ${timeWords(from.minutes)} to ${shortDay(to.day)}, ${timeWords(to.minutes)}`
}

/**
 * When a meeting starts, in a list of these days: "10:00 am" in Day, "Tue 10:00 am" in Week, and
 * with its date in Month or on any other day: "Fri 4 Dec, 3:00 pm".
 */
export function listWhen(
  startsAt: string,
  { span, days }: Pick<Period, 'span' | 'days'>,
  zone: string,
): string {
  const at = wallTime(startsAt, zone)
  if (at === null) return NOT_KNOWN
  const time = timeWords(at.minutes)
  if (span === 'month' || !days.includes(at.day)) return `${shortDay(at.day)}, ${time}`
  return span === 'day' ? time : `${shortWeekday(at.day)} ${time}`
}

/**
 * When my next meeting starts, from now: "today 10:00 am", "tomorrow 2:00 pm", its weekday in the
 * days after that ("Fri 9:30 am"), and its date from a week ahead: "Tue 15 Dec, 9:30 am".
 */
export function nextWhen(startsAt: string, today: string, zone: string): string {
  const at = wallTime(startsAt, zone)
  if (at === null) return NOT_KNOWN
  const time = timeWords(at.minutes)
  const away = daysBetween(today, at.day)
  if (away === 0) return `today ${time}`
  if (away === 1) return `tomorrow ${time}`
  return away > 1 && away < 7 ? `${shortWeekday(at.day)} ${time}` : `${shortDay(at.day)}, ${time}`
}

/** What an event is called in its box: a client meeting by its company, any other by its title. */
export function eventName(event: WeekEvent): string {
  const company = event.client && !event.onItsWay ? event.company_name?.trim() : ''
  return company ? company : event.title
}

/**
 * The marks an event carries, in words: "Ready", "Booked here for Northwind", "Tentative",
 * "Free". A client meeting that wasn't booked here says who it is with.
 */
export function markWords(event: WeekEvent): string[] {
  const marks: string[] = []
  if (event.onItsWay) {
    marks.push(event.onItsWay === 'moving' ? MOVING_MARK : BOOKING_MARK)
  } else if (event.booked_here) {
    marks.push(event.company_name ? `${BOOKED_HERE} for ${event.company_name}` : BOOKED_HERE)
  } else if (event.client) {
    marks.push(clientMeeting(event.company_name))
  }
  if (event.client) marks.push(STEP_WORDS[event.client.step])
  if (event.tentative) marks.push(TENTATIVE)
  if (!event.busy) marks.push(FREE)
  return marks
}

/** The whole event in one line, for a screen reader: its title, when, where and its marks. */
export function eventSummary(event: WeekEvent, zone: string): string {
  return [event.title, whenWords(event, zone), event.place, ...markWords(event)]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(', ')
}

/**
 * One day's piece of an event as the day list writes it: "10:00 to 11:00 am", "From 10:00 pm"
 * for one that runs on past midnight, "Until 1:30 am" for the rest of it, and "All day" for a
 * day in its middle.
 */
export function pieceWords(
  piece: Pick<DayPiece, 'start' | 'end' | 'startsBefore' | 'endsAfter'>,
): string {
  if (piece.startsBefore && piece.endsAfter) return ALL_DAY
  if (piece.startsBefore) return `${UNTIL} ${timeWords(piece.end)}`
  if (piece.endsAfter) return `From ${timeWords(piece.start)}`
  return piece.end <= piece.start ? timeWords(piece.start) : rangeWords(piece.start, piece.end)
}
