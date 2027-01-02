/**
 * What opens the booking card (PLAN-V35 T6-4 to T6-6): what is known as it opens, from wherever it
 * opens. Calendar's own button knows nothing yet; call prep knows the company, the person on the
 * call and the free time that was pressed; a call note knows what the client agreed to; a move
 * knows its booking. A card that comes back (Undo, or something to fix) knows all that was typed
 * in it, a title too, and its send key, so it stays one booking (PLAN-V41 T1-2).
 *
 * Everything here is an id or words as they were said. The guest's email is never part of it: the
 * server reads it from our copy of HubSpot, and only the draft shows it.
 */
import type { BookingDraftIn, BookingSource, OnlineWith, PlaceKind } from '@/api/hooks/bookings'
import { readDay } from '../time'

export interface BookingStart {
  /** Where the card was opened: saved with the booking. */
  source: BookingSource
  /** Like the call note's id, saved with the booking. */
  sourceRef?: string | null
  /** A move: my booking this card changes. Its people, place and title are kept. */
  bookingId?: string | null
  /** The company in HubSpot (digits only), and its name to show before the draft answers. */
  companyId?: string | null
  companyName?: string | null
  /** The guest in HubSpot, or their name as said. */
  contactId?: string | null
  who?: string | null
  /** The exact start, like a free time that was pressed. It wins over `day` and `time`. */
  startsAt?: string | null
  /** The day and the time as said or picked, read by the server in my own time zone. */
  day?: string | null
  time?: string | null
  /** When the day was said, like a call's time, so "Tuesday" counts from that day. */
  saidAt?: string | null
  minutes?: number | null
  placeKind?: PlaceKind | null
  /** The place as said, for "Other". */
  place?: string | null
  /** The platform as said, which makes it an online meeting. Left out: Microsoft Teams. */
  onlineWith?: OnlineWith | null
  /** "What it's about", as said. */
  about?: string | null
  /** The deal it is for, while the card holds the company it came with. */
  dealId?: string | null
  /** A card that comes back: everything typed in it. It wins over the parts above. */
  typed?: BookingFields | null
  /** A card that comes back: its own send key. Left out: a new card makes a new one. */
  sendKey?: string | null
  /** Why it came back, like "That time has passed. Pick a later one." Left out after an Undo. */
  reason?: string | null
}

/** The platforms whose link is pasted. Microsoft Teams makes its own. */
export type PastedPlatform = Exclude<OnlineWith, 'teams'>

/** What the card holds, and the person can change. Null: not said, so the server picks. */
export interface BookingFields {
  companyId: string | null
  companyName: string | null
  contactId: string | null
  who: string | null
  startsAt: string | null
  day: string | null
  time: string | null
  /**
   * The day that was picked last, whose free times come first. It stays when one of them is pressed,
   * which empties `day`. Null: none was, so the next 5 working days.
   */
  pickedDay: string | null
  minutes: number | null
  placeKind: PlaceKind | null
  /** The address or place as typed. Null: the server's own (their office's address). */
  place: string | null
  /**
   * The platform that was picked. It counts only while `placeKind` is online. Null: Microsoft
   * Teams, or for a move the booking's own.
   */
  onlineWith: OnlineWith | null
  /** The link pasted for each, as typed: a look at another platform loses nothing. */
  links: Partial<Record<PastedPlatform, string>>
  /** The title as typed. Null: the server writes one. */
  title: string | null
  /** "What it's about" as typed. Null: nothing. */
  about: string | null
  /** "Add it to the invite": off, so a private note never reaches the client by accident. */
  aboutInInvite: boolean
  /** "Also log in HubSpot". Null: as the Calendar setting says. */
  logToHubspot: boolean | null
}

const HUBSPOT_ID = /^[0-9]{1,32}$/

/**
 * A company's key as HubSpot's id, or null for a lead that isn't in HubSpot yet (`lead:<id>`): a
 * meeting can only be linked to a HubSpot company.
 */
export function hubspotIdOf(key: string | null | undefined): string | null {
  return key && HUBSPOT_ID.test(key) ? key : null
}

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/** A card with nothing in it. */
const EMPTY: BookingFields = {
  companyId: null,
  companyName: null,
  contactId: null,
  who: null,
  startsAt: null,
  day: null,
  time: null,
  pickedDay: null,
  minutes: null,
  placeKind: null,
  place: null,
  onlineWith: null,
  links: {},
  title: null,
  about: null,
  aboutInInvite: false,
  logToHubspot: null,
}

/** Every part of a card. One that this browser kept before a part was added doesn't have it. */
export function wholeFields(kept: Partial<BookingFields>): BookingFields {
  return { ...EMPTY, ...kept }
}

export function fieldsFrom(start: BookingStart): BookingFields {
  if (start.typed) return wholeFields(start.typed)
  return wholeFields({
    companyId: hubspotIdOf(start.companyId),
    companyName: text(start.companyName),
    contactId: hubspotIdOf(start.contactId),
    who: text(start.who),
    startsAt: text(start.startsAt),
    day: text(start.day),
    time: text(start.time),
    pickedDay: readDay(start.day),
    minutes: start.minutes ?? null,
    placeKind: start.placeKind ?? (start.onlineWith ? 'online' : null),
    place: text(start.place),
    onlineWith: start.onlineWith ?? null,
    about: text(start.about),
  })
}

/** Where it is, as the draft is asked: the platform and its link only for an online meeting. */
function whereBody({ placeKind, place, onlineWith, links }: BookingFields): BookingDraftIn {
  const body: BookingDraftIn = {}
  if (placeKind !== null) body.place_kind = placeKind
  if (text(place)) body.place = text(place)
  if (placeKind === 'online' && onlineWith !== null) {
    body.online_with = onlineWith
    // Microsoft Teams makes its own link, so none is ever sent for it.
    const link = onlineWith === 'teams' ? null : text(links[onlineWith])
    if (link !== null) body.join_url = link
  }
  return body
}

/** What it's about, as the draft is asked. A move can't change it: it never sends the invite. */
function aboutBody({ about, aboutInInvite }: BookingFields): BookingDraftIn {
  const words = text(about)
  if (words === null) return {}
  return aboutInInvite ? { about: words, about_in_invite: true } : { about: words }
}

/**
 * What the draft is asked: only what is known. A part left out is the server's to fill: the
 * length from the Calendar setting, the place from the company's address, the title from the
 * company's name, and for a move the booking's own.
 */
export function draftBody(start: BookingStart, fields: BookingFields): BookingDraftIn {
  const body: BookingDraftIn = {}
  if (start.bookingId) body.booking_id = start.bookingId
  if (fields.companyId) body.company_id = fields.companyId
  if (fields.contactId) body.contact_id = fields.contactId
  else if (fields.who) body.who = fields.who
  if (fields.startsAt) {
    body.starts_at = fields.startsAt
  } else {
    if (fields.day) body.day = fields.day
    if (fields.time) body.time = fields.time
    if ((fields.day || fields.time) && start.saidAt) body.said_at = start.saidAt
  }
  if (fields.minutes !== null) body.minutes = fields.minutes
  Object.assign(body, whereBody(fields))
  if (text(fields.title)) body.title = text(fields.title)
  if (!start.bookingId) Object.assign(body, aboutBody(fields))
  // With another company it isn't that deal's meeting.
  if (start.dealId && fields.companyId === hubspotIdOf(start.companyId)) {
    body.deal_id = start.dealId
  }
  return body
}

/** `2026-12-08`: a day the browser's date box can show. */
export function isDay(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/** `10:00`: a time the browser's time box can show. */
export function isClock(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

/** As many letters of "What it's about" as the server keeps (`ABOUT_MAX_CHARS`). */
export const ABOUT_MAX = 1000

/**
 * "What it's about" after something was said (PLAN-V41 T2-9): words said for it take the place of
 * the ones there, and the rest, which was heard and has no box of its own, goes on a new line under
 * them, so nothing is lost. `cut`: it was longer than the server keeps, so its end was left out.
 */
export function aboutWith(
  now: string | null,
  about: string | null | undefined,
  rest: string | null | undefined,
): { about: string | null; cut: boolean } {
  const words = [text(about) ?? text(now), text(rest)].filter(Boolean).join('\n')
  return { about: words.slice(0, ABOUT_MAX) || null, cut: words.length > ABOUT_MAX }
}

/** Minutes since midnight as `10:00`, for the time box. */
export function clockOf(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
