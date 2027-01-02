/**
 * The link that joins my own online meeting (PLAN-V41 T2-8, choice 22), for "Join"
 * (`join-link.tsx`). Plain functions with no screen, so each rule has its case.
 *
 * - **Only mine.** The server gives a meeting's link to the person who booked it, and to nobody
 *   else: a teammate's meeting has none here.
 * - **Only while there is something to join:** it is online, and it isn't over or called off. One
 *   that moved to an office has none, though Outlook keeps the link it had.
 * - **Only a plain https address.** Anything else is no link at all.
 */
import type { Booking } from '@/api/hooks/bookings'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { safeHref } from '@/lib/safe-href'

/** As long as the server keeps (`PASTED_MAX`). A Teams link is longer than most. */
const LONGEST = 2_000

/** The address, when it is safe to open. Null: there is nothing to join. */
export function joinHref(link: unknown): string | null {
  const href = safeHref(link, { longest: LONGEST })
  return href?.startsWith('https://') ? href : null
}

/** A client meeting's. The server's step says whether it is still to come or under way. */
export function joinMeeting({
  join_url: link,
  step,
}: Pick<MeetingRangeItem, 'join_url' | 'step'>): string | null {
  return step === 'to_prepare' || step === 'ready' ? joinHref(link) : null
}

/** A booking's, for its brief. */
export function joinBooking(
  {
    join_url: link,
    place_kind: kind,
    status,
    ends_at: endsAt,
  }: Pick<Booking, 'join_url' | 'place_kind' | 'status' | 'ends_at'>,
  now: Date,
): string | null {
  if (kind !== 'online' || status === 'cancelled') return null
  return Date.parse(endsAt) > now.getTime() ? joinHref(link) : null
}
