/**
 * Is the time free? (PLAN-V41 T1-3, choice 7). Outlook is asked on its own, so nothing on the card
 * waits for it: what is asked, what the answer means, and its words. Plain data and functions.
 *
 * - **The times are the draft's.** The website works out no time by itself, so a new day or time is
 *   asked about once the draft has read it. A new place keeps the times, so it is asked at once.
 * - **A clash never stops a booking.** Only Outlook that must be connected again does, since no
 *   invite could go out.
 */
import type {
  BookingDraftIn,
  BookingDraftProblem,
  Clash,
  ClashCheck,
  ClashIn,
} from '@/api/hooks/bookings'
import { timeWords, wallTime } from '../time'
import { sameWhen, type Checked } from './can-book'
import { CONNECT_AGAIN, MEETING_THEN, meetingsThen, NO_TIME_TO_TRAVEL, ON_ALL_DAY } from './words'

/** The last answer's times still stand: the same day, time and length were asked about. */
function sameTimes(a: BookingDraftIn, b: BookingDraftIn): boolean {
  return sameWhen(a, b) && (a.minutes ?? null) === (b.minutes ?? null)
}

/**
 * What to ask about `asked`, with the last answer the card had. Null: there is no time to ask about
 * yet, it has passed, or my Outlook isn't connected.
 */
export function clashAsk(asked: BookingDraftIn, last: Checked | null): ClashIn | null {
  if (last === null || !sameTimes(last.asked, asked)) return null
  const { starts_at, ends_at, in_past, state, place_kind } = last.draft
  if (!starts_at || !ends_at || in_past || state !== 'connected') return null
  return {
    starts_at,
    ends_at,
    place_kind: asked.place_kind ?? place_kind,
    // A meeting being moved never clashes with itself: the server leaves its own event out.
    ...(asked.booking_id ? { booking_id: asked.booking_id } : {}),
  }
}

export function sameAsk(a: ClashIn | null, b: ClashIn | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.starts_at === b.starts_at &&
    a.ends_at === b.ends_at &&
    a.place_kind === b.place_kind &&
    (a.booking_id ?? null) === (b.booking_id ?? null)
  )
}

/** What the card says of my calendar at the time on it. */
export type CalendarLook =
  /** No time yet, or my Outlook can't be asked: the card says why elsewhere. */
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'free' }
  | { kind: 'clash'; clashes: readonly Clash[] }
  /** Outlook didn't answer. */
  | { kind: 'unknown' }

/** A time is on the card. A move keeps the day or the time that isn't said. */
function hasTime(asked: BookingDraftIn): boolean {
  return Boolean(asked.booking_id ?? asked.starts_at) || Boolean(asked.day && asked.time)
}

/**
 * `body` and `last`: the card as it is, and the last answer it had. `read`: the last question to my
 * calendar, and its answer, which counts only for the very time and place on the card.
 */
export function calendarLook(
  body: BookingDraftIn,
  last: Checked | null,
  read: { ask: ClashIn | null; answer: ClashCheck | undefined; failed: boolean },
): CalendarLook {
  const now = clashAsk(body, last)
  if (now === null) {
    // No time yet, or the draft has read this one and there is nothing to ask about it.
    const read = last !== null && sameTimes(last.asked, body)
    return { kind: read || !hasTime(body) ? 'none' : 'checking' }
  }
  if (!sameAsk(now, read.ask)) return { kind: 'checking' }
  if (read.answer) {
    if (read.answer.state !== 'connected') return { kind: 'none' }
    const { clashes } = read.answer
    return clashes.length > 0 ? { kind: 'clash', clashes } : { kind: 'free' }
  }
  return { kind: read.failed ? 'unknown' : 'checking' }
}

const STATE_CODES: Readonly<Record<Exclude<ClashCheck['state'], 'connected'>, string>> = {
  off: 'calendar_off',
  not_connected: 'outlook_not_connected',
  reconnect: 'outlook_reconnect',
}

/** Microsoft refused my saved sign-in: as the draft's own problem. Null: my Outlook answered. */
export function connectProblem(answer: ClashCheck | undefined): BookingDraftProblem | null {
  if (!answer || answer.state === 'connected') return null
  return { code: STATE_CODES[answer.state], words: answer.error?.trim() || CONNECT_AGAIN }
}

/** From one midnight to another, as the server gives a whole day: 23 hours when summer time starts. */
function isAllDay({ starts_at, ends_at, travel }: Clash, zone: string): boolean {
  return (
    !travel && wallTime(starts_at, zone)?.minutes === 0 && wallTime(ends_at, zone)?.minutes === 0
  )
}

/** When a clash starts, in my own zone: "10:30 am". */
function startOf(clash: Clash, zone: string): string | null {
  const wall = wallTime(clash.starts_at, zone)
  return wall ? timeWords(wall.minutes) : null
}

/** "You have another meeting at 10:30 am." Null: nothing else is on. */
export function clashWords(clashes: readonly Clash[], zone: string): string | null {
  const [first] = clashes
  if (!first) return null
  if (clashes.length > 1) return meetingsThen(clashes.length)
  if (isAllDay(first, zone)) return ON_ALL_DAY
  return (first.travel ? NO_TIME_TO_TRAVEL : MEETING_THEN)(startOf(first, zone))
}

/** Which ones: "Design review", or "Design review at 10:30 am, Team lunch at 12:00 pm". */
export function clashNames(clashes: readonly Clash[], zone: string): string {
  if (clashes.length === 1) return clashes[0]?.title.trim() ?? ''
  return clashes
    .map((clash) => {
      const at = isAllDay(clash, zone) ? null : startOf(clash, zone)
      return at ? `${clash.title.trim()} at ${at}` : clash.title.trim()
    })
    .join(', ')
}
