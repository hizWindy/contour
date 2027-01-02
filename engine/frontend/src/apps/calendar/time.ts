/**
 * Calendar's times (PLAN-V35 T6-9, choice 44): a moment as a day and a time of day in a person's
 * own time zone (their Outlook's), and the words for days, times and weeks. Plain functions with
 * no screen, so each rule has its test.
 *
 * - **The week view is in the person's Outlook time zone,** never the browser's: a Perth rep on a
 *   Melbourne laptop sees Perth times. The browser's own `Intl` does the sums (no new package).
 * - **A day is `YYYY-MM-DD`,** and day sums are calendar sums: a day with 23 or 25 hours, when the
 *   clocks change, is still one day.
 * - **A time of day is minutes since midnight** on the clock on the wall, so 9:00 am is drawn at
 *   9:00 am on a day when the clocks change too.
 * - **An all-day event's two midnights are days,** as the server says (`free_times.py`): they are
 *   read as UTC days and never moved by a time zone.
 * - **A month is drawn in whole weeks,** Monday first (PLAN-V41 T2-2).
 */
import { addDays, weekdayOf } from '@/lib/due-date'
import { TIME_ZONE } from '@/lib/format'

export { addDays, weekdayOf }

/** The minutes in a day on the clock. */
export const DAY_MINUTES = 24 * 60

/** A moment on the wall clock of one time zone. */
export interface WallTime {
  /** The day, `YYYY-MM-DD`. */
  day: string
  /** Minutes since that day's midnight, 0 to 1439. */
  minutes: number
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day (`2026-12-07`), or null for anything else, like `2026-02-30`. */
export function readDay(text: string | null | undefined): string | null {
  const match = DAY.exec(text ?? '')
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return real && year >= 1970 && year <= 9999 ? (text ?? null) : null
}

/** The Monday of a day's week: weeks start on Monday, as the server's do. */
export function mondayOf(day: string): string {
  return addDays(day, 1 - weekdayOf(day))
}

/** How many days from `from` to `to`: 1 for the next day, negative for an earlier one. */
export function daysBetween(from: string, to: string): number {
  const at = (day: string): number => {
    const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
    return Date.UTC(year, month - 1, date)
  }
  return Math.round((at(to) - at(from)) / 86_400_000)
}

/** `count` days in a row, from `first`. */
export function daysFrom(first: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addDays(first, index))
}

/** The seven days of a week, from its first. */
export function weekDays(first: string): string[] {
  return daysFrom(first, 7)
}

/** The 1st of a day's month. */
export function monthOf(day: string): string {
  return `${day.slice(0, 8)}01`
}

/** The 1st of the month `months` after a day's month (before it, when negative). */
export function addMonths(day: string, months: number): string {
  const { year, month } = partsOf(day)
  const at = year * 12 + (month - 1) + months
  const to = { year: Math.floor(at / 12), month: (at % 12) + 1 }
  return `${String(to.year).padStart(4, '0')}-${String(to.month).padStart(2, '0')}-01`
}

/** Every day of a day's month. */
export function monthDays(day: string): string[] {
  const first = monthOf(day)
  return daysFrom(first, daysBetween(first, addMonths(first, 1)))
}

/**
 * The whole weeks a day's month is on, Monday first: where they start, and how many days they are.
 * Four weeks (a February that starts on a Monday), five or six.
 */
export function monthWeeks(day: string): { start: string; days: number } {
  const start = mondayOf(monthOf(day))
  const end = addDays(mondayOf(addDays(addMonths(day, 1), -1)), 7)
  return { start, days: daysBetween(start, end) }
}

const wallFormats = new Map<string, Intl.DateTimeFormat>()

/** A formatter for `zone`, or null when the browser doesn't know that zone. */
function wallFormat(zone: string): Intl.DateTimeFormat | null {
  const kept = wallFormats.get(zone)
  if (kept) return kept
  try {
    const made = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    wallFormats.set(zone, made)
    return made
  } catch {
    return null
  }
}

/**
 * A zone the browser can work in: the one given, else Melbourne's, which is the server's own
 * fallback when Outlook's zone can't be read (choice 44).
 */
export function safeZone(zone: string | null | undefined): string {
  return zone && wallFormat(zone) ? zone : TIME_ZONE
}

function toDate(moment: string | number | Date): Date {
  return moment instanceof Date ? moment : new Date(moment)
}

/** The day and the time of day of a moment in `zone`, or null for a moment that can't be read. */
export function wallTime(moment: string | number | Date, zone: string): WallTime | null {
  const date = toDate(moment)
  if (Number.isNaN(date.getTime())) return null
  const format = wallFormat(safeZone(zone))
  if (!format) return null
  const parts: Record<string, string> = {}
  for (const part of format.formatToParts(date)) {
    parts[part.type] = part.value
  }
  const day = readDay(`${parts.year ?? ''}-${parts.month ?? ''}-${parts.day ?? ''}`)
  const hours = Number(parts.hour)
  const minutes = Number(parts.minute)
  if (day === null || !Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  // Midnight is 00 on the 24-hour clock asked for; an older browser may still say 24.
  return { day, minutes: (hours % 24) * 60 + minutes }
}

/** Now on the wall clock of `zone`: always a day and a time. */
export function nowIn(now: Date, zone: string): WallTime {
  return wallTime(now, zone) ?? { day: now.toISOString().slice(0, 10), minutes: 0 }
}

/** A moment's day in UTC: how an all-day event's two midnights are read. */
export function utcDay(moment: string | number | Date): string | null {
  const date = toDate(moment)
  if (Number.isNaN(date.getTime())) return null
  return readDay(date.toISOString().slice(0, 10))
}

/** The browser's own time zone, or null when it won't say. */
export function browserZone(): string | null {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

/**
 * True when two zones show the same clock at each of these moments, like Melbourne and Sydney,
 * or two names of one zone. Then the times on screen are the browser's too, and nothing needs
 * saying.
 */
export function sameClock(
  zone: string,
  other: string | null,
  moments: readonly (string | number | Date)[],
): boolean {
  if (other === null) return false
  if (zone === other) return true
  return moments.every((moment) => {
    const here = wallTime(moment, zone)
    const there = wallTime(moment, other)
    return (
      here !== null && there !== null && here.day === there.day && here.minutes === there.minutes
    )
  })
}

/** "Perth" from `Australia/Perth`, "Ho Chi Minh" from `Asia/Ho_Chi_Minh`. */
function placeOf(zone: string): string {
  return (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ')
}

/** The zone's short name at a moment, like "AWST", or null when the browser has only an offset. */
function shortName(zone: string, moment: string | number | Date): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-AU', {
      timeZone: zone,
      timeZoneName: 'short',
      hour: 'numeric',
    }).formatToParts(toDate(moment))
    const name = parts.find((part) => part.type === 'timeZoneName')?.value ?? ''
    return /^[A-Z]{2,5}$/.test(name) ? name : null
  } catch {
    return null
  }
}

/** A zone in words: "Perth time (AWST)", or "Perth time" when the browser has no short name. */
export function zoneWords(zone: string, moment: string | number | Date): string {
  const short = shortName(zone, moment)
  return short ? `${placeOf(zone)} time (${short})` : `${placeOf(zone)} time`
}

/** The minutes since midnight of a 24-hour time like "08:30", or null when it isn't one. */
export function clockMinutes(clock: string | null | undefined): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((clock ?? '').trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

const MERIDIEM = ['am', 'pm'] as const

function clockParts(minutes: number): { hour: number; minute: string; half: 'am' | 'pm' } {
  const inDay = ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
  const hours = Math.floor(inDay / 60)
  return {
    hour: hours % 12 === 0 ? 12 : hours % 12,
    minute: String(inDay % 60).padStart(2, '0'),
    half: MERIDIEM[hours < 12 ? 0 : 1],
  }
}

/** "8:30 am", "12:00 pm", "12:00 am": the app's one way to write a time. 1440 is midnight. */
export function timeWords(minutes: number): string {
  const { hour, minute, half } = clockParts(minutes)
  return `${String(hour)}:${minute} ${half}`
}

/** An hour on the grid's edge: "7 am", "12 pm". */
export function hourWords(hour: number): string {
  const { hour: shown, half } = clockParts(hour * 60)
  return `${String(shown)} ${half}`
}

/** A start in a month's narrow day: "10 am", "2:30 pm". A whole hour as on the grid's edge. */
export function shortTimeWords(minutes: number): string {
  return minutes % 60 === 0 ? hourWords(minutes / 60) : timeWords(minutes)
}

/** "10:00 to 11:00 am", "11:30 am to 12:30 pm": am or pm is said once when both share it. */
export function rangeWords(start: number, end: number): string {
  const from = clockParts(start)
  const to = clockParts(end)
  const first =
    from.half === to.half && end < DAY_MINUTES
      ? `${String(from.hour)}:${from.minute}`
      : timeWords(start)
  return `${first} to ${timeWords(end)}`
}

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

interface DayParts {
  year: number
  month: number
  date: number
}

function partsOf(day: string): DayParts {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  return { year, month, date }
}

/** "Monday". */
export function weekdayWord(day: string): string {
  return WEEKDAYS[weekdayOf(day) - 1] ?? ''
}

/** "Mon". */
export function shortWeekday(day: string): string {
  return weekdayWord(day).slice(0, 3)
}

/** The day of the month, "7". */
export function dateNumber(day: string): string {
  return String(partsOf(day).date)
}

/** "Monday 7 December". */
export function longDay(day: string): string {
  const { month, date } = partsOf(day)
  return `${weekdayWord(day)} ${String(date)} ${MONTHS[month - 1] ?? ''}`
}

/** "Mon 7 Dec". */
export function shortDay(day: string): string {
  const { month, date } = partsOf(day)
  return `${shortWeekday(day)} ${String(date)} ${shortMonth(month)}`
}

/** "Monday 7 December 2026". */
export function fullDay(day: string): string {
  return `${longDay(day)} ${String(partsOf(day).year)}`
}

/** "December 2026", from any of the month's days. */
export function monthWords(day: string): string {
  const { year, month } = partsOf(day)
  return `${MONTHS[month - 1] ?? ''} ${String(year)}`
}

/** "January", from any of the month's days. */
export function monthName(day: string): string {
  return MONTHS[partsOf(day).month - 1] ?? ''
}

/**
 * A week in words, from its first day: "7 to 13 December 2026", "30 November to 6 December
 * 2026", "28 December 2026 to 3 January 2027". Each part is said once.
 */
export function weekWords(first: string): string {
  const from = partsOf(first)
  const to = partsOf(addDays(first, 6))
  const end = `${String(to.date)} ${MONTHS[to.month - 1] ?? ''} ${String(to.year)}`
  if (from.year !== to.year) {
    return `${String(from.date)} ${MONTHS[from.month - 1] ?? ''} ${String(from.year)} to ${end}`
  }
  if (from.month !== to.month) {
    return `${String(from.date)} ${MONTHS[from.month - 1] ?? ''} to ${end}`
  }
  return `${String(from.date)} to ${end}`
}

/**
 * A week in short, for a button row: "4 to 10 Jan", "30 Nov to 6 Dec". The year is said only when
 * it isn't the one it is now: "3 to 9 Jan 2028".
 */
export function shortWeekWords(first: string, now: string | null): string {
  const from = partsOf(first)
  const to = partsOf(addDays(first, 6))
  const start =
    from.month === to.month ? String(from.date) : `${String(from.date)} ${shortMonth(from.month)}`
  return `${start} to ${String(to.date)} ${shortMonth(to.month)}${otherYear(to.year, now)}`
}

/** A day in short, for the same row: "Tue 5 Jan", or "Tue 4 Jan 2028" in another year. */
export function shortDayWords(day: string, now: string | null): string {
  return `${shortDay(day)}${otherYear(partsOf(day).year, now)}`
}

/** A month in short, for the same row: "January", or "January 2028" in another year. */
export function shortMonthWords(day: string, now: string | null): string {
  return `${monthName(day)}${otherYear(partsOf(day).year, now)}`
}

function shortMonth(month: number): string {
  return (MONTHS[month - 1] ?? '').slice(0, 3)
}

/** " 2028", or nothing when it is the year `now` is in. */
function otherYear(year: number, now: string | null): string {
  return now !== null && partsOf(now).year === year ? '' : ` ${String(year)}`
}
