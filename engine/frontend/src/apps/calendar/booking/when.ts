/**
 * A new day, or a new time of day, that was said: to the Assistant's card (PLAN-V35 T6-4), or to
 * the form's "Speak it" (PLAN-V41 T2-9). Plain function, with no screen.
 */
import { safeZone, wallTime } from '../time'
import { clockOf, isClock, isDay, type BookingFields } from './start'

type When = Pick<BookingFields, 'startsAt' | 'day' | 'time'>

/** The time the server read, and the person's own time zone. Null: not known yet. */
export interface ReadWhen {
  startsAt: string | null
  zone: string | null
}

/**
 * The card's day and time with the new day, the new time or both. The half that wasn't said stays
 * as the card shows it: as it was typed, else from the free time that was picked, else as the
 * server read it from words like "Tuesday at 10".
 */
export function newWhen(day: string | null, time: string | null, now: When, read: ReadWhen): When {
  const startsAt = now.startsAt ?? read.startsAt
  const wall = startsAt !== null && read.zone ? wallTime(startsAt, safeZone(read.zone)) : null
  return {
    startsAt: null,
    day: day ?? (isDay(now.day) ? now.day : (wall?.day ?? now.day)),
    time: time ?? (isClock(now.time) ? now.time : wall ? clockOf(wall.minutes) : now.time),
  }
}
