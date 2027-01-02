/**
 * One booking on its way (PLAN-V41 T1-2): what it is from the press of "Book it" to its end, and
 * the rules for what is sent, how an answer ends it and why. Plain functions with no screen and no
 * clock, so each rule has its table of cases. What runs them is the store (`on-its-way.ts`).
 */
import type { ApiProblem } from '@/api/client'
import type { Booking, BookingDraft, BookingIn, BookingSend } from '@/api/hooks/bookings'
import { BOOKING_MARK, MOVING_MARK, UNSURE_MARK } from './mark-words'
import type { Meeting } from './same-meeting'
import type { BookingFields, BookingStart } from './start'

/** Where a booking is. */
export type Phase =
  /** Its 5 seconds run. Nothing was sent, and Undo stops it. */
  | 'holding'
  /** They are over, and the server's check of the time isn't here yet. Undo still stops it. */
  | 'checking'
  /** It went, and nobody has answered yet. */
  | 'sending'
  /** Nobody knows, or the server keeps it for Outlook: "Try again" sends the same booking. */
  | 'unsure'
  /** In Outlook, but HubSpot's half is missing: Finish. */
  | 'finish'
  /** Something to fix, and nothing was sent: "Open" brings the card back. */
  | 'fix'
  /** Its tab was closed in the 5 seconds, and nothing was sent: "Open", the same. */
  | 'unsent'
  /** Booked. It stays a moment, until the week itself has it. */
  | 'booked'
  /** Its meeting was booked from another card, so the server took nothing (T1-6). */
  | 'already'

export interface OnItsWay {
  /** Its send key: one card, one key, one booking. */
  key: string
  start: BookingStart
  /** Everything typed in its card. */
  fields: BookingFields
  /** A move of a meeting booked here, not a new one. */
  moving: boolean
  /** Which meeting it is, as far as anyone knows by now: one meeting is booked once. */
  meeting: Meeting
  phase: Phase
  /** Who the meeting is with and when, for the words. Null: not known yet. */
  name: string | null
  when: string | null
  /** The server's check for exactly what was typed. Null: it isn't here yet. */
  check: BookingDraft | null
  /** What else is on then, when my calendar said so only after the press (PLAN-V41 T1-3). */
  clash: string | null
  /** The booking, as the server last answered. */
  booking: Booking | null
  /** The server's id for it, once it has one. A move has it from the start. */
  bookingId: string | null
  /** The server kept it, so it waits in "Bookings to finish" on Calendar. */
  kept: boolean
  /** The key had booked it before: nothing new was sent. */
  repeated: boolean
  /** Why it isn't done, in plain words. */
  why: string | null
}

/**
 * It hasn't ended, or nobody knows how: the button it came from stays off, so there is never a
 * second card with a second key for the same meeting.
 */
export function isUnderway(way: Pick<OnItsWay, 'phase'>): boolean {
  return ['holding', 'checking', 'sending', 'unsure'].includes(way.phase)
}

/** What the button it came from says while it is off. Null: it is on. */
export function offWords(way: Pick<OnItsWay, 'phase' | 'moving'> | null): string | null {
  if (way === null || !isUnderway(way)) return null
  if (way.phase === 'unsure') return UNSURE_MARK
  return way.moving ? MOVING_MARK : BOOKING_MARK
}

/** Nothing of it was sent, and its card waits to be opened: to be fixed, or after a closed tab. */
export function waitsForOpen(way: Pick<OnItsWay, 'phase'>): boolean {
  return way.phase === 'fix' || way.phase === 'unsent'
}

/** Nothing was sent yet, and Undo still works. */
export function isWaiting(way: Pick<OnItsWay, 'phase'>): boolean {
  return way.phase === 'holding' || way.phase === 'checking'
}

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/** Who it is with: the company, else the guest. What was just picked wins over an older check. */
export function nameOf(
  fields: BookingFields,
  check: BookingDraft | null | undefined,
): string | null {
  return (
    text(fields.companyName) ??
    text(check?.company?.name) ??
    text(check?.contact?.name) ??
    text(fields.who)
  )
}

/**
 * Where it is, as it is sent. Only an online meeting has a platform, and only a pasted link is
 * sent: Microsoft Teams makes its own, and the server never reads one for it (PLAN-V41 T2-8).
 */
function whereSent({
  place_kind,
  place,
  online_with,
  join_url,
}: BookingDraft): Pick<BookingIn, 'place_kind' | 'place' | 'online_with' | 'join_url'> {
  const where = { place_kind, place }
  if (place_kind !== 'online' || !online_with) return where
  const pasted = online_with === 'teams' ? null : text(join_url)
  return { ...where, online_with, ...(pasted === null ? {} : { join_url: pasted }) }
}

/** What it's about, as it is sent: nothing when nothing was typed. */
function aboutSent({
  about,
  about_in_invite,
}: BookingDraft): Pick<BookingIn, 'about' | 'about_in_invite'> {
  const words = text(about)
  return words === null ? {} : { about: words, about_in_invite: about_in_invite === true }
}

/**
 * What goes to the server: the check's own times, place and people, never the words that were
 * typed (the website works out no time by itself). Null: the check has no time, so nothing can go.
 */
export function sendOf(
  way: Pick<OnItsWay, 'key' | 'start' | 'fields'>,
  check: BookingDraft,
): BookingSend | null {
  const { key, start, fields } = way
  if (!check.starts_at || !check.ends_at) return null
  if (start.bookingId) {
    const placeChanged = fields.placeKind !== null || fields.place !== null
    return {
      kind: 'move',
      id: start.bookingId,
      body: {
        change_key: key,
        starts_at: check.starts_at,
        ends_at: check.ends_at,
        ...(placeChanged ? whereSent(check) : {}),
      },
    }
  }
  return {
    kind: 'book',
    body: {
      send_key: key,
      source: start.source,
      source_ref: start.sourceRef ?? null,
      title: check.title,
      starts_at: check.starts_at,
      ends_at: check.ends_at,
      ...whereSent(check),
      ...aboutSent(check),
      company_id: check.company?.id ?? null,
      contact_id: check.contact?.id ?? null,
      deal_id: check.deal?.id ?? null,
      log_to_hubspot: fields.logToHubspot,
    },
  }
}

/** Why a check can't be sent, in the server's own sentences. Null: it can. */
export function whyNotReady(check: BookingDraft): string | null {
  if (check.ready) return null
  const words = check.problems.map((problem) => problem.words.trim()).filter(Boolean)
  return words.length > 0 ? words.join(' ') : ''
}

/**
 * The move the server has is the one that was sent: the same time, and where it is if that was
 * asked: the same place, on the same platform with the same link. A link sent as "Other", like
 * Webex, comes back as an online meeting with that link (PLAN-V41 T2-11).
 */
function hasLanded(send: BookingSend, booking: Booking): boolean {
  if (send.kind === 'book') return booking.status === 'booked' || booking.status === 'moved'
  const { starts_at, ends_at, place_kind, place, online_with, join_url } = send.body
  const sameTime =
    Date.parse(booking.starts_at) === Date.parse(starts_at) &&
    Date.parse(booking.ends_at) === Date.parse(ends_at)
  if (place_kind === 'other' && booking.place_kind === 'online') {
    return sameTime && booking.join_url != null && booking.join_url === text(place)
  }
  return (
    sameTime &&
    (place_kind === undefined || booking.place_kind === place_kind) &&
    (place === undefined || text(booking.place) === text(place)) &&
    (online_with === undefined || booking.online_with === online_with) &&
    (join_url === undefined || booking.join_url === join_url)
  )
}

/**
 * How the server's answer ends it. A move that Outlook didn't confirm comes back with its old
 * time, so only an answer with the time that was sent counts as moved.
 */
export function endingOf(
  send: BookingSend,
  booking: Booking,
): 'booked' | 'finish' | 'unsure' | 'cancelled' {
  if (booking.status === 'cancelled') return 'cancelled'
  if (booking.status === 'sending' || booking.status === 'failed') return 'unsure'
  if (!hasLanded(send, booking)) return 'unsure'
  return booking.needs_finish ? 'finish' : 'booked'
}

/**
 * Whether a booking on my own list is the one that was sent, and done (T1-6): its answer was lost,
 * and the list has it. A half-done one says nothing new, but for HubSpot's no, which is its end.
 */
export function isDone(send: BookingSend, booking: Booking): boolean {
  const ending = endingOf(send, booking)
  const isOver = ending === 'booked' || (ending === 'finish' && booking.hubspot_state === 'failed')
  if (!isOver) return false
  if (send.kind === 'move') return booking.id === send.id
  const { title, starts_at, ends_at, company_id, contact_id } = send.body
  return (
    booking.title === title &&
    Date.parse(booking.starts_at) === Date.parse(starts_at) &&
    Date.parse(booking.ends_at) === Date.parse(ends_at) &&
    (booking.company?.id ?? null) === (company_id ?? null) &&
    (booking.contact?.id ?? null) === (contact_id ?? null)
  )
}

/** Outlook or HubSpot may still be answering the server, so it can end by itself. */
export function isBeingSent(
  booking: Pick<Booking, 'needs_finish' | 'status' | 'hubspot_state'>,
): boolean {
  return booking.needs_finish && booking.status !== 'failed' && booking.hubspot_state !== 'failed'
}

/** The server's no: the same again changes nothing. A 408 is a proxy giving up on the answer. */
export function saysNo({ status }: Pick<ApiProblem, 'status'>): boolean {
  return status >= 400 && status < 500 && status !== 408
}

/** The server itself said what became of this booking: not a lost answer, and not one that broke. */
function isAnswer(problem: Pick<ApiProblem, 'code' | 'status'>): boolean {
  return problem.code === 'outlook_unavailable' || saysNo(problem)
}

/**
 * How a refusal ends it. The server took nothing, and nothing changed in Outlook, so the card comes
 * back: for a 4xx, and for Outlook's own no with no `booking_id` (T1-6). One has nothing to fix: the
 * meeting is booked already, from another card. Anything else may have reached Outlook: the server
 * kept it (`booking_id`), or nobody knows.
 */
export function refusalOf(
  problem: Pick<ApiProblem, 'status' | 'code' | 'booking_id'>,
): 'fix' | 'unsure' | 'already' | 'signed_out' {
  if (problem.code === 'already_booked') return 'already'
  if (problem.booking_id) return 'unsure'
  if (problem.status === 401) return 'signed_out'
  return isAnswer(problem) ? 'fix' : 'unsure'
}

/** What the server says of Outlook: the title says the same again, or less. */
const OF_OUTLOOK: readonly (string | null | undefined)[] = [
  'calendar_off',
  'outlook_not_connected',
  'outlook_reconnect',
  'outlook_unavailable',
]

/**
 * Whether the server keeps the booking after a send that wasn't confirmed. Outlook's own no names
 * the one that it keeps. Anything else, a lost answer too, changes nothing of what it said before.
 */
export function keptAfter(
  problem: Pick<ApiProblem, 'code' | 'booking_id'>,
  before: boolean,
): boolean {
  return Boolean(problem.booking_id) || (before && !OF_OUTLOOK.includes(problem.code))
}

/**
 * A refusal in words: "That time has passed. Pick a later time." One of Outlook's says it all in its
 * detail, but for one that only says to try again: "Outlook can't be reached. Try again in a minute."
 */
export function reasonOf({
  code,
  title,
  detail,
}: Pick<ApiProblem, 'code' | 'title' | 'detail'>): string {
  const words = text(detail)
  if (words !== null && OF_OUTLOOK.includes(code) && !/^try again/i.test(words)) return words
  const start = title.trim().replace(/\.$/, '')
  return [start ? `${start}.` : null, words].filter(Boolean).join(' ')
}

/** Why a send isn't confirmed, in the server's words. Null: nobody answered, so there are none. */
export function whyUnsure(
  problem: Pick<ApiProblem, 'code' | 'status' | 'title' | 'detail'>,
): string | null {
  return isAnswer(problem) ? reasonOf(problem) : null
}
