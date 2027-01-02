/**
 * One address for one meeting (PLAN-V41 T2-2): `/calendar?meeting=<key>` opens a client meeting's
 * panel on the Calendar tab, from Table, Board, the line at the top, Today, Plan my day or a pasted
 * link (`meetingHref`).
 *
 * The key is the server's (`MeetingRangeItem.key`), and it stays the same when the meeting moves:
 *
 * - `booking:<id>`, a meeting booked in Contour, by me or by a teammate.
 * - `meeting:<HubSpot's id>`, one from HubSpot.
 * - `form:<id>`, a pre-read typed by hand.
 *
 * `on` is its day, when the caller knows it. Only a teammate's booking needs it (`linkDay`):
 * nothing else says where to look for one. It is a hint, never the time: the panel shows the time
 * the server gives.
 *
 * Two more addresses are older, and open what they always did: `?booking=<id>` the brief before a
 * meeting I booked, and `?follow_up=<id>` "How did it go?" after it (PLAN-V35 T6-7 and T6-8).
 * And `?summary=<a week's Monday>` opens that week's Summary (T2-7), as the top bar's sign does, and
 * `?deals=no-next-meeting` my deals with no next meeting (T2-10), as the line at the top does.
 *
 * No screen, no hooks and no other file but the page's words, so any page can import this.
 */
import { BOOK_PARAM, CALENDAR_PATH } from './words'

/** The address's words for the meeting that is open, and for its day. */
export const MEETING_PARAM = 'meeting'
export const MEETING_DAY_PARAM = 'on'
/** A booked meeting's brief, as Today's "Brief" item opens it. */
export const BRIEF_PARAM = 'booking'
/** "How did it go?", as Today's item opens it. */
export const FOLLOW_UP_PARAM = 'follow_up'
/** A week's Summary, by its Monday (`params.ts` reads it). */
export const SUMMARY_PARAM = 'summary'
/** A list of my deals: the one with no next meeting is all there is. */
export const DEALS_PARAM = 'deals'
export const DEALS_TO_MEET = { name: DEALS_PARAM, value: 'no-next-meeting' } as const

/** Everything the address can have open over the page. One is open at a time. */
const OPEN_PARAMS = [
  MEETING_PARAM,
  MEETING_DAY_PARAM,
  BRIEF_PARAM,
  FOLLOW_UP_PARAM,
  SUMMARY_PARAM,
  DEALS_PARAM,
  BOOK_PARAM,
]

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const BOOKING_ID = new RegExp(`^${UUID}$`, 'i')
const KEY = new RegExp(`^(?:(booking|form):(${UUID})|(meeting):([0-9]{1,32}))$`, 'i')

export type MeetingKind = 'booking' | 'meeting' | 'form'

export interface MeetingKey {
  /** The key as the server writes it. */
  key: string
  kind: MeetingKind
  id: string
}

/** A meeting's key in its parts, or null for anything that isn't one. */
export function readMeetingKey(value: string | null | undefined): MeetingKey | null {
  const match = KEY.exec(value ?? '')
  if (!match) return null
  const kind = (match[1] ?? match[3] ?? '').toLowerCase() as MeetingKind
  const id = (match[2] ?? match[4] ?? '').toLowerCase()
  return { key: `${kind}:${id}`, kind, id }
}

/** A booking's id from the address, or null for anything that isn't one. */
export function bookingIdFrom(params: URLSearchParams, name: string): string | null {
  const value = params.get(name)
  return value !== null && BOOKING_ID.test(value) ? value.toLowerCase() : null
}

/** The meeting the address opens, or null. */
export function meetingFrom(params: URLSearchParams): MeetingKey | null {
  return readMeetingKey(params.get(MEETING_PARAM))
}

/** Whether the address has something open over the page. A meeting's day alone opens nothing. */
export function hasOpen(params: URLSearchParams): boolean {
  return OPEN_PARAMS.some((name) => name !== MEETING_DAY_PARAM && params.has(name))
}

/** The address's search with only this open over the page, or nothing. The rest is kept. */
export function withOpen(
  params: URLSearchParams,
  open: { name: string; value: string } | null,
): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of OPEN_PARAMS) next.delete(name)
  if (open !== null) next.set(open.name, open.value)
  return next
}

/** The same, for a meeting. */
export function withMeeting(
  params: URLSearchParams,
  key: string,
  on: string | null = null,
): URLSearchParams {
  const next = withOpen(params, { name: MEETING_PARAM, value: key })
  if (on !== null) next.set(MEETING_DAY_PARAM, on)
  return next
}

/** A link that opens this meeting on Calendar: "/calendar?meeting=booking%3A0a0a0a0a-...". */
export function meetingHref(key: string, on: string | null = null): string {
  return `${CALENDAR_PATH}?${withMeeting(new URLSearchParams(), key, on).toString()}`
}

/** The day a link needs, in words of the address: a teammate's booking, which only its day finds. */
export function linkDay(
  item: { key: string; booking_id: string | null },
  day: string | null,
): string | null {
  return item.booking_id === null && item.key.startsWith('booking:') ? day : null
}
