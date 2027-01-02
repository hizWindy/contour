/**
 * Is the time free? (PLAN-V41 T1-3, choice 7). Outlook is asked on its own, so nothing on the card
 * waits for it: what is asked, what the answer means, and its words. Plain data and functions.
 *
 * - **The times are the draft's.** The website works out no time by itself, so a new day or time is
 *   asked about once the draft has read it. A new place keeps the times, so it is asked at once.
 * - **A clash never stops a booking.** Only Outlook that must be connected again does, since no
 *   invite could go out.
 * - **My own bookings count before Outlook has them** (T1-6): while they count down, are sent or wait
 *   for Try again. Outlook would call their time free, and two clients would get the same hour.
 * - **So do my client meetings that the page shows** (T2-11): one in HubSpot may never have been in
 *   Outlook (choice 13). "Free in your Outlook." is all that a card can say without them.
 */
import type {
  BookingDraftIn,
  BookingDraftProblem,
  Clash,
  ClashCheck,
  ClashIn,
} from '@/api/hooks/bookings'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { endOf } from '../client-meetings'
import { timeWords, wallTime } from '../time'
import { sameWhen, type Checked } from './can-book'
import { isUnderway, type OnItsWay } from './way'
import {
  A_MEETING,
  BOOKING_THEN,
  CLASH_NOTE,
  CLIENT_THEN,
  CONNECT_AGAIN,
  MEETING_THEN,
  meetingsThen,
  MOVING_THEN,
  NO_TIME_TO_TRAVEL,
  ON_ALL_DAY,
  OWN_CLASH_NOTE,
} from './words'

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

// --- What is mine, and may not be in Outlook -----------------------------------------------------

/**
 * What else is on at a time. `mine`: it may not be in Outlook, and its title is the name it is with.
 * My own booking or move on its way, or a client meeting that the page shows.
 */
export type OnThen = Clash & { mine?: 'booking' | 'moving' | 'client' }

type Times = Pick<Clash, 'starts_at' | 'ends_at'>

/** A new meeting's length until the server has said it, as the card draws it. */
const USUAL_MINUTES = 60

function overlaps(a: Times, b: Times): boolean {
  return (
    Date.parse(a.starts_at) < Date.parse(b.ends_at) &&
    Date.parse(b.starts_at) < Date.parse(a.ends_at)
  )
}

function isSameTime(a: Times, b: Times): boolean {
  return (
    Date.parse(a.starts_at) === Date.parse(b.starts_at) &&
    Date.parse(a.ends_at) === Date.parse(b.ends_at)
  )
}

/** The time that a booking on its way takes. Null: it was typed, and the server hasn't read it. */
function timeOf({ check, meeting, fields }: OnItsWay): Times | null {
  if (check?.starts_at && check.ends_at) {
    return { starts_at: check.starts_at, ends_at: check.ends_at }
  }
  if (meeting.at === null) return null
  const ends = meeting.at + (fields.minutes ?? USUAL_MINUTES) * 60_000
  return { starts_at: new Date(meeting.at).toISOString(), ends_at: new Date(ends).toISOString() }
}

/** The card that asks: its key, and the meeting that it moves. */
export interface AskingCard {
  key: string
  bookingId?: string | null
}

/**
 * My own bookings that Outlook may not have yet: the ones on their way, a move at its new time, and
 * one booked a moment ago, until Outlook is read again. The card that asks never clashes with its
 * own booking, nor with the meeting that it moves.
 */
export function ownBookings(
  ways: readonly OnItsWay[],
  card: AskingCard | null = null,
): readonly OnThen[] {
  const isItself = ({ key, bookingId }: OnItsWay): boolean =>
    card !== null && (key === card.key || (Boolean(bookingId) && bookingId === card.bookingId))
  return ways.flatMap((way): readonly OnThen[] => {
    if (isItself(way)) return []
    if (way.booking && (way.phase === 'booked' || way.phase === 'finish')) {
      const { title, starts_at, ends_at } = way.booking
      return [{ title, starts_at, ends_at, travel: false }]
    }
    const time = isUnderway(way) ? timeOf(way) : null
    if (time === null) return []
    return [
      { ...time, title: way.name ?? '', travel: false, mine: way.moving ? 'moving' : 'booking' },
    ]
  })
}

/**
 * My client meetings among the ones that the page shows. Not the meeting that the card moves, nor
 * one that is on its way: how that goes is said by `ownBookings`.
 */
export function clientMeetings(
  items: readonly MeetingRangeItem[],
  ways: readonly OnItsWay[],
  card: AskingCard | null = null,
): readonly OnThen[] {
  const said = new Set<string | null | undefined>([card?.bookingId])
  for (const { booking, bookingId } of ways) said.add(booking?.id ?? bookingId)
  // Two reads of the page may have the same one.
  const once = new Map(items.map((item) => [item.key, item]))
  return [...once.values()]
    .filter((item) => item.mine && item.step !== 'cancelled')
    .filter((item) => item.booking_id === null || !said.has(item.booking_id))
    .map((item) => ({
      title: item.company_name?.trim() || item.title,
      starts_at: item.starts_at,
      ends_at: endOf(item),
      travel: false,
      mine: 'client',
    }))
}

/**
 * What is on at `time`, the earliest first, each once. A booking of mine that Outlook has by now is
 * Outlook's to say. A client meeting that it has too keeps its client's name: it was said before
 * Outlook answered, so the words stay as they are.
 */
export function allThen(
  time: Times,
  outlooks: readonly Clash[],
  own: readonly OnThen[],
): readonly OnThen[] {
  const then = own.filter((one) => overlaps(one, time))
  if (then.length === 0) return outlooks
  const clients = then.filter(({ mine }) => mine === 'client')
  const startsWithClient = (other: Clash): boolean =>
    clients.some((one) => Date.parse(one.starts_at) === Date.parse(other.starts_at))
  return [
    ...then.filter(
      (one) => one.mine === 'client' || !outlooks.some((other) => isSameTime(one, other)),
    ),
    ...outlooks.filter((other) => !startsWithClient(other)),
  ].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
}

/** The free times without the ones that something of mine takes. */
export function stillFree<Slot extends Times>(
  slots: readonly Slot[],
  own: readonly OnThen[],
): Slot[] {
  return slots.filter((slot) => !own.some((one) => overlaps(one, slot)))
}

// --- What the card says --------------------------------------------------------------------------

/** What the card says of my calendar at the time on it. */
export type CalendarLook =
  /** No time yet, or my Outlook can't be asked: the card says why elsewhere. */
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'free' }
  | { kind: 'clash'; clashes: readonly OnThen[] }
  /** Outlook didn't answer. */
  | { kind: 'unknown' }

/** A time is on the card. A move keeps the day or the time that isn't said. */
function hasTime(asked: BookingDraftIn): boolean {
  return Boolean(asked.booking_id ?? asked.starts_at) || Boolean(asked.day && asked.time)
}

/**
 * `body` and `last`: the card as it is, and the last answer it had. `read`: the last question to my
 * calendar, and its answer, which counts only for the very time and place on the card. `own`: what of
 * mine Outlook may not have, which is said before it answers.
 */
export function calendarLook(
  body: BookingDraftIn,
  last: Checked | null,
  read: { ask: ClashIn | null; answer: ClashCheck | undefined; failed: boolean },
  own: readonly OnThen[] = [],
): CalendarLook {
  const now = clashAsk(body, last)
  if (now === null) {
    // No time yet, or the draft has read this one and there is nothing to ask about it.
    const read = last !== null && sameTimes(last.asked, body)
    return { kind: read || !hasTime(body) ? 'none' : 'checking' }
  }
  const answer = sameAsk(now, read.ask) ? read.answer : undefined
  if (answer && answer.state !== 'connected') return { kind: 'none' }
  const clashes = allThen(now, answer?.clashes ?? [], own)
  if (clashes.length > 0) return { kind: 'clash', clashes }
  if (answer) return { kind: 'free' }
  return { kind: sameAsk(now, read.ask) && read.failed ? 'unknown' : 'checking' }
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

const MINE_THEN = { booking: BOOKING_THEN, moving: MOVING_THEN, client: CLIENT_THEN } as const

/** "You have another meeting at 10:30 am." Null: nothing else is on. */
export function clashWords(clashes: readonly OnThen[], zone: string): string | null {
  const [first] = clashes
  if (!first) return null
  if (clashes.length > 1) return meetingsThen(clashes.length)
  if (first.mine) return MINE_THEN[first.mine](first.title.trim() || null, startOf(first, zone))
  if (isAllDay(first, zone)) return ON_ALL_DAY
  return (first.travel ? NO_TIME_TO_TRAVEL : MEETING_THEN)(startOf(first, zone))
}

/** Which ones: "Design review", or "Design review at 10:30 am, Team lunch at 12:00 pm". */
export function clashNames(clashes: readonly OnThen[], zone: string): string {
  // One of mine is named in the words already.
  if (clashes.length === 1) return clashes[0]?.mine ? '' : (clashes[0]?.title.trim() ?? '')
  return clashes
    .map((clash) => {
      const at = isAllDay(clash, zone) ? null : startOf(clash, zone)
      const name = clash.title.trim() || A_MEETING
      return at ? `${name} at ${at}` : name
    })
    .join(', ')
}

/** After them, which ones and what it means: "Design review. You can still book it." */
export function clashNote(clashes: readonly OnThen[], zone: string): string {
  const names = clashNames(clashes, zone)
  // "It" would be the other one, which the words have just named.
  return names === '' ? OWN_CLASH_NOTE : `${names}. ${CLASH_NOTE}`
}
