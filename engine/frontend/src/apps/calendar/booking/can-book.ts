/**
 * When "Book it" is off (PLAN-V41 choice 4): only when the card already knows that something is
 * missing, like the day or the time. A check that is on its way never turns it off, so a new time
 * or place can be booked at once: the check arrives during the 5 seconds.
 *
 * So the last answer counts only for what hasn't changed since. "Jo has no email" still counts
 * after a new time, and not after another person is picked.
 *
 * Also which part of the card each of the server's problems belongs to. Plain data and functions.
 */
import type { BookingDraft, BookingDraftIn, BookingDraftProblem } from '@/api/hooks/bookings'

/** Under Who. */
const WHO_CODES: ReadonlySet<string> = new Set([
  'contact_not_found',
  'contact_unclear',
  'contact_not_at_company',
  'guest_no_email',
])
/** Under When. */
const WHEN_CODES: ReadonlySet<string> = new Set([
  'day_missing',
  'day_unreadable',
  'time_missing',
  'time_unreadable',
  'in_past',
])
/** At the top, with the way to connect. */
const CONNECT_CODES: ReadonlySet<string> = new Set(['outlook_not_connected', 'outlook_reconnect'])

/** Which part of the card a problem belongs to. Anything else is said at the top. */
export function partOf({ code }: BookingDraftProblem): 'who' | 'when' | 'top' {
  return WHO_CODES.has(code) ? 'who' : WHEN_CODES.has(code) ? 'when' : 'top'
}

export function asksToConnect({ code }: BookingDraftProblem): boolean {
  return CONNECT_CODES.has(code)
}

/** An answer, with what it was asked. */
export interface Checked {
  asked: BookingDraftIn
  draft: BookingDraft
}

const WHO_PARTS = ['company_id', 'contact_id', 'who'] as const
const WHEN_PARTS = ['starts_at', 'day', 'time', 'said_at'] as const

function same(
  a: BookingDraftIn,
  b: BookingDraftIn,
  parts: readonly (keyof BookingDraftIn)[],
): boolean {
  return parts.every((part) => (a[part] ?? null) === (b[part] ?? null))
}

/** The same people were asked about, so what the answer says of them still counts. */
export function sameWho(a: BookingDraftIn, b: BookingDraftIn): boolean {
  return same(a, b, WHO_PARTS)
}

/** The same day and time were asked about. */
export function sameWhen(a: BookingDraftIn, b: BookingDraftIn): boolean {
  return same(a, b, WHEN_PARTS)
}

/** Every part, so the answer is for exactly this. */
export function isAnswerTo(checked: Checked, asked: BookingDraftIn): boolean {
  const parts = new Set([...Object.keys(checked.asked), ...Object.keys(asked)])
  return same(checked.asked, asked, [...parts] as (keyof BookingDraftIn)[])
}

/**
 * `asked`: what the card would ask now. `last`: the last answer it had. A move needs its first
 * answer, which brings the meeting it moves.
 */
export function canBook(asked: BookingDraftIn, last: Checked | null): boolean {
  const moving = Boolean(asked.booking_id)
  const hasTime = Boolean(asked.starts_at) || Boolean(asked.day && asked.time)
  if (last === null) return !moving && hasTime
  if (isAnswerTo(last, asked)) return last.draft.ready
  const parts = new Set(last.draft.problems.map(partOf))
  if (parts.has('top')) return false
  if (parts.has('who') && sameWho(last.asked, asked)) return false
  if (sameWhen(last.asked, asked)) return !parts.has('when')
  // A new day or time. A move with neither keeps the time it has.
  return hasTime || (moving && !asked.day && !asked.time)
}
