/**
 * Which meeting a booking is, so one meeting is booked once (PLAN-V41 T1-6). Each card has a key of
 * its own, and one meeting can be open in several: two tabs, or a card whose tab was closed. The
 * rule is the server's own (`same_meeting` in `apps/calendar/booking_store.py`), and the server has
 * the last word. Here it spares the person a press that the server would refuse, and takes an older
 * card away once its meeting is booked.
 *
 * Ids and a time, and nothing that was typed.
 */
import type { BookingDraft } from '@/api/hooks/bookings'
import type { BookingFields, BookingStart } from './start'

export interface Meeting {
  /** A move: the booking it changes. Null: a new meeting. */
  booking: string | null
  /** The call note it was agreed on. */
  note: string | null
  /** Who is invited, by their id in HubSpot. */
  guest: string | null
  /** When it starts (ms since 1970). Null: it was typed, and the server hasn't read it yet. */
  at: number | null
}

/** `read`: the server's draft for these very values. What it says wins over what was picked. */
export function meetingOf(
  start: Pick<BookingStart, 'source' | 'sourceRef' | 'bookingId'>,
  fields: Pick<BookingFields, 'contactId' | 'startsAt'>,
  read: Pick<BookingDraft, 'contact' | 'starts_at'> | null = null,
): Meeting {
  const at = Date.parse(read?.starts_at ?? fields.startsAt ?? '')
  return {
    booking: start.bookingId ?? null,
    note: start.source === 'call_note' ? (start.sourceRef ?? null) : null,
    guest: read === null ? fields.contactId : (read.contact?.id ?? null),
    at: Number.isNaN(at) ? null : at,
  }
}

/** The same call note's, or with the same guest at the same start. A move is only ever itself. */
export function isSameMeeting(a: Meeting, b: Meeting): boolean {
  if (a.booking !== null || b.booking !== null) return a.booking === b.booking
  if (a.note !== null && a.note === b.note) return true
  return a.guest !== null && a.guest === b.guest && a.at !== null && a.at === b.at
}

/** As this browser kept it (`unsent.ts`). Null: another shape. */
export function asMeeting(value: unknown): Meeting | null {
  if (typeof value !== 'object' || value === null) return null
  const { booking, note, guest, at } = value as Record<string, unknown>
  const id = (one: unknown): one is string | null => one === null || typeof one === 'string'
  if (!id(booking) || !id(note) || !id(guest)) return null
  return at === null || typeof at === 'number' ? { booking, note, guest, at } : null
}
