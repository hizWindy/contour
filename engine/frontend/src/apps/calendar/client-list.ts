/**
 * What Table and Board share (PLAN-V41 T2-3 and T2-4): what the page gives each, and what a list with
 * nothing in it says. Plain functions with no screen.
 *
 * Nothing here says "No client meetings" while that isn't known: with HubSpot not read yet, an
 * account that isn't linked, or days our copy of HubSpot doesn't hold, the list says that instead.
 */
import type { ReactNode, RefObject } from 'react'
import type { MeetingRange } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import type { BoardList } from './board-lists'
import type { Period } from './view'
import {
  BOARD_EMPTY,
  HELD_LINE,
  NO_CLIENT_MEETINGS,
  NO_MEETINGS_YET,
  NOTHING_FOR_THESE_DAYS,
  NOTHING_YET,
} from './view-words'

export interface ClientListProps {
  /** The days on the screen. */
  period: Period
  /** The person's own time zone. */
  zone: string
  who: MeetingWho
  /** The answer for these days and these people. Undefined: on its way, or it failed. */
  range: MeetingRange | undefined
  /** The message in the list's place, when it failed (`FailedDays`). Null: it didn't. */
  failed: ReactNode
  /** The switch for whose meetings, in its place before the look's own controls. */
  whose: ReactNode
  /** "Book a meeting", or "Connect Outlook", for a list with nothing in it. Null: neither. */
  book: ReactNode
  /** What was focused last on the page: a meeting that leaves its list hands it on (`focus-after.ts`). */
  lastFocus: RefObject<HTMLElement | null>
}

/** True when our copy of HubSpot doesn't hold every one of these days. */
export function isOutside(
  { held_from: from, held_to: to }: Pick<MeetingRange, 'held_from' | 'held_to'>,
  { first, days }: Pick<Period, 'first' | 'days'>,
): boolean {
  return first < from || (days.at(-1) ?? first) > to
}

export interface EmptyList {
  title: string
  /** The server's own sentence: why it can't show them. */
  why: string | null
  /** A booking would put something here. */
  book: boolean
}

/** What these days say with no meeting on them. */
export function emptyList(range: MeetingRange, period: Period): EmptyList {
  const why = range.sentence?.trim() || null
  if (why !== null) return { title: NO_MEETINGS_YET, why, book: range.who === 'mine' }
  if (isOutside(range, period)) return { title: HELD_LINE, why: null, book: false }
  return { title: NO_CLIENT_MEETINGS[period.span], why: null, book: true }
}

/** What one of Board's lists says with no card in it: that there are none, when that is known. */
export function emptyBoardList(range: MeetingRange, period: Period, list: BoardList): string {
  if (range.sentence?.trim()) return NOTHING_YET
  // The last 7 days are always held, so that list can say it on any days.
  if (list !== 'needs_follow_up' && isOutside(range, period)) return NOTHING_FOR_THESE_DAYS
  return BOARD_EMPTY[list]
}
