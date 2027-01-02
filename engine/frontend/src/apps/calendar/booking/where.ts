/**
 * Where the meeting is, as the booking card shows it (PLAN-V41 T2-8, choices 21 to 24): what was
 * picked on the card, else what the server said. Plain functions, so each case is in a table.
 *
 * - **A new online meeting is on Microsoft Teams** until another platform is picked. One that was
 *   said to be on something else ("Webex", or "by phone") is on none of the three: the server
 *   keeps the words and makes no link, so the card shows them in a box.
 * - **A meeting that moves shows the platform and the link it has.** One at an office may still have
 *   both from when it was online, and it is on that platform again when it goes back online. One
 *   that was booked online before there were platforms has none, and shows none.
 * - **Each platform keeps the link typed for it,** so a look at another one loses nothing.
 * - **Nothing here stops a booking.** What does is the server's, and `can-book.ts` reads it.
 */
import type { BookingDraft, OnlineWith, PlaceKind } from '@/api/hooks/bookings'
import { noteOf } from './can-book'
import type { BookingFields, PastedPlatform } from './start'
import {
  KEEPS_ITS_LINK,
  MAKES_ITS_LINK,
  MAKES_NO_LINK,
  PASTE_ITS_LINK,
  TEAMS_NOT_ALLOWED,
} from './words'

/** What the server said, for what the card doesn't hold itself. */
export interface WhereKnown {
  /** Its last answer, or undefined while the first is on its way. */
  draft: BookingDraft | undefined
  /** A move: the meeting as it is now. Null: a new meeting, or not here yet. */
  was: BookingDraft | null
  moving: boolean
}

export interface WhereShown {
  kind: PlaceKind
  /** The platform that is picked. Null: it isn't online, or it is online with no platform. */
  platform: OnlineWith | null
  /** What an online meeting is on, in words, when those were said. Null: there is no box for it. */
  words: string | null
  /** The platform whose link is pasted, when that one is picked, and what its box holds. */
  pasted: PastedPlatform | null
  link: string
}

/** The link that a meeting being moved has on this platform already. Null: none. */
export function keptLink(platform: OnlineWith, { draft, was, moving }: WhereKnown): string | null {
  const own = moving ? (was ?? draft) : undefined
  return own?.online_with === platform ? (own.join_url ?? null) : null
}

export function whereShown(fields: BookingFields, known: WhereKnown): WhereShown {
  const { draft, was, moving } = known
  const kind = fields.placeKind ?? draft?.place_kind ?? 'their_office'
  if (kind !== 'online') return { kind, platform: null, words: null, pasted: null, link: '' }
  const unchanged = fields.placeKind === null
  const own = moving ? (was ?? draft) : unchanged ? draft : undefined
  const words = fields.place ?? (unchanged ? (own?.place ?? null) : null)
  const unnamed = unchanged || words?.trim() ? null : 'teams'
  const platform = fields.onlineWith ?? own?.online_with ?? unnamed
  const pasted = platform === 'teams' ? null : platform
  const link = pasted === null ? '' : (fields.links[pasted] ?? keptLink(pasted, known) ?? '')
  return { kind, platform, words, pasted, link }
}

/** What a platform's card says about its link. `teamsOk` false: this account can't make one. */
export function platformLine(
  platform: OnlineWith,
  known: WhereKnown,
  teamsOk: boolean | null,
): string {
  if (keptLink(platform, known) !== null) return KEEPS_ITS_LINK
  if (platform !== 'teams') return PASTE_ITS_LINK
  return teamsOk === false ? MAKES_NO_LINK : MAKES_ITS_LINK
}

/**
 * The quiet lines under Where: what to know before booking. `holds`: the last answer is about this
 * place. An account that can't make Teams meetings is known before it is, so that line is there as
 * soon as Microsoft Teams is picked.
 */
export function whereNotes(
  { platform }: WhereShown,
  known: WhereKnown,
  { holds, teamsOk }: { holds: boolean; teamsOk: boolean | null },
): string[] {
  const said = holds ? (known.draft?.warnings ?? []).filter((one) => noteOf(one) === 'where') : []
  const words = said.map((one) => one.words)
  const gets = platform !== 'teams' || teamsOk !== false || keptLink('teams', known) !== null
  const heard = said.some((one) => one.code === 'teams_not_allowed')
  return gets || heard ? words : [TEAMS_NOT_ALLOWED, ...words]
}

/**
 * A line may come with the next answer, so its room is there from the start: for a link that is
 * pasted, and for a meeting that leaves the platform where it has a link.
 */
export function keepsRoom({ platform, pasted }: WhereShown, known: WhereKnown): boolean {
  if (pasted !== null) return true
  const own = known.moving ? (known.was ?? known.draft) : undefined
  return own?.place_kind === 'online' && Boolean(own.join_url) && own.online_with !== platform
}

/**
 * The link in what was pasted. Zoom's own button copies a whole invitation with the link in it, so
 * the words around it are left out. Null: there is no link with words around it, so the box takes
 * what was pasted as it is.
 */
export function linkIn(pasted: string): string | null {
  const words = pasted.trim()
  const link = /https:\/\/[^\s<>"]+/i.exec(words)?.[0].replace(/[.,;:!?)\]]+$/, '')
  return link === undefined || link === words ? null : link
}
