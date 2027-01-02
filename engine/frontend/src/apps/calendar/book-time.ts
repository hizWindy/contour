/**
 * The day and the time the booking form opens on (PLAN-V41 T2-10, choice 26): an empty half hour
 * that was clicked on the grid, or a day alone, from its heading or a month's empty day.
 *
 * - **A day and a time on the clock,** never a moment: the server reads them in the person's own
 *   Outlook time zone, which is the grid's too. So nothing here does a time zone sum.
 * - **The address carries them** (`?book=2026-12-09T14:30`), so a reload opens the same form.
 * - **Only what is still ahead can be booked.** The half hour it is now has started already.
 */
import { clockOf } from './booking/start'
import { DAY_MINUTES, readDay } from './time'

export interface TimeToBook {
  /** `2026-12-09`. */
  day: string
  /** `14:30`. Left out: only the day is known, and the form asks for the time. */
  time?: string
}

/** Opens the booking form on a day, or on a time of it. */
export type BookAt = (at: TimeToBook) => void

/** Today on the grid's clock, and the minutes since its midnight. */
export interface GridNow {
  today: string
  nowMinutes: number
}

/** How long one empty time is. */
export const SLOT_MINUTES = 30

/** The half hour at this height of a day's column, in minutes since midnight. */
export function slotAt(px: number, hourPx: number): number {
  const slot = Math.floor(((px / hourPx) * 60) / SLOT_MINUTES) * SLOT_MINUTES
  return Math.min(DAY_MINUTES - SLOT_MINUTES, Math.max(0, slot))
}

/** Whether a meeting can still start then. */
export function isAhead(day: string, minutes: number, { today, nowMinutes }: GridNow): boolean {
  return day > today || (day === today && minutes > nowMinutes)
}

/** The half hour of a day that starts at these minutes. */
export function timeOn(day: string, minutes: number): TimeToBook {
  return { day, time: clockOf(minutes) }
}

const TIME_TO_BOOK = /^(\d{4}-\d{2}-\d{2})(?:T((?:[01]\d|2[0-3]):[0-5]\d))?$/

/** What the address says: "2026-12-09T14:30", or the day alone. */
export function bookValue({ day, time }: TimeToBook): string {
  return time === undefined ? day : `${day}T${time}`
}

/** The same, read back. Null for anything else: the form then opens with nothing in it. */
export function timeToBook(value: string): TimeToBook | null {
  const [, asked, time] = TIME_TO_BOOK.exec(value) ?? []
  const day = readDay(asked)
  if (day === null) return null
  return time === undefined ? { day } : { day, time }
}
