/**
 * When "Book it" is off (PLAN-V41 choice 4): only when the card already knows that something is
 * missing, like the day, the time or a Zoom link (T2-8). A check that is on its way never turns it
 * off, so a new time or place can be booked at once: the check arrives during the 5 seconds.
 *
 * So the last answer counts only for what hasn't changed since. "Jo has no email" still counts
 * after a new time, and not after another person is picked.
 *
 * Also which part of the card each of the server's problems and warnings belongs to. Plain data and
 * functions.
 */
import type {
  BookingDraft,
  BookingDraftIn,
  BookingDraftProblem,
  BookingDraftWarning,
} from '@/api/hooks/bookings'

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
/** Under the link that is pasted for Zoom or Google Meet. */
const LINK_CODES: ReadonlySet<string> = new Set(['link_missing', 'link_unreadable'])
/** At the top, with the way to connect. */
const CONNECT_CODES: ReadonlySet<string> = new Set(['outlook_not_connected', 'outlook_reconnect'])

/** Which part of the card a problem belongs to. Anything else is said at the top. */
export function partOf({ code }: BookingDraftProblem): 'who' | 'when' | 'link' | 'top' {
  if (WHO_CODES.has(code)) return 'who'
  if (WHEN_CODES.has(code)) return 'when'
  return LINK_CODES.has(code) ? 'link' : 'top'
}

/** Which part a quiet line belongs to: what it's about, else where it is. */
export function noteOf({ code }: BookingDraftWarning): 'where' | 'about' {
  return code === 'contact_left_out' ? 'about' : 'where'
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
const WHERE_PARTS = ['place_kind', 'place', 'online_with', 'join_url'] as const
const ABOUT_PARTS = ['about', 'about_in_invite'] as const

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

/** The same place, platform and link were asked about. */
export function sameWhere(a: BookingDraftIn, b: BookingDraftIn): boolean {
  return same(a, b, WHERE_PARTS)
}

/** The same words of "What it's about", for the same readers. */
export function sameAbout(a: BookingDraftIn, b: BookingDraftIn): boolean {
  return same(a, b, ABOUT_PARTS)
}

/**
 * Zoom or Google Meet was picked, and no link is pasted: the card knows that by itself, like a
 * time that is missing. A meeting that moves may have that platform's link already.
 */
function lacksLink(asked: BookingDraftIn, was: BookingDraft | null | undefined): boolean {
  const platform = asked.online_with ?? null
  if (platform === null || platform === 'teams' || asked.join_url) return false
  return !(was?.online_with === platform && was.join_url)
}

/** Every part, so the answer is for exactly this. */
export function isAnswerTo(checked: Checked, asked: BookingDraftIn): boolean {
  const parts = new Set([...Object.keys(checked.asked), ...Object.keys(asked)])
  return same(checked.asked, asked, [...parts] as (keyof BookingDraftIn)[])
}

/**
 * `asked`: what the card would ask now. `last`: the last answer it had. A move needs its first
 * answer, which brings the meeting it moves. `was`: that meeting, as it is before the move.
 */
export function canBook(
  asked: BookingDraftIn,
  last: Checked | null,
  was: BookingDraft | null = null,
): boolean {
  const moving = Boolean(asked.booking_id)
  const hasTime = Boolean(asked.starts_at) || Boolean(asked.day && asked.time)
  if (last !== null && isAnswerTo(last, asked)) return last.draft.ready
  if (lacksLink(asked, moving ? (was ?? last?.draft) : null)) return false
  if (last === null) return !moving && hasTime
  const parts = new Set(last.draft.problems.map(partOf))
  if (parts.has('top')) return false
  if (parts.has('who') && sameWho(last.asked, asked)) return false
  if (parts.has('link') && sameWhere(last.asked, asked)) return false
  if (sameWhen(last.asked, asked)) return !parts.has('when')
  // A new day or time. A move with neither keeps the time it has.
  return hasTime || (moving && !asked.day && !asked.time)
}
