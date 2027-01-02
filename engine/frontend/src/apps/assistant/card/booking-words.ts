/**
 * The words of the Assistant's meeting card (PLAN-V35 T6-4): book, move and cancel a meeting, said
 * or typed. The card's own parts (who, when, where, a clash, the hold) say Calendar's words
 * (`apps/calendar/booking/words.ts`); these are only what the Assistant adds around them.
 * Plain words, Australian spelling. **TBC at Al-khair's look.**
 */
import type { Booking } from '@/api/hooks/bookings'
import {
  BOOKED,
  BOOKED_NO_TEAMS_LINK,
  bookedLine,
  CANCELLED,
  MOVED,
  MOVED_NO_TEAMS_LINK,
  movedLine,
  PLACE_WORDS,
} from '@/apps/calendar/booking/words'
import type { AssistantCommand, Schemas } from '@/api/types'

export type MeetingAction = Extract<
  AssistantCommand['action'],
  'book_meeting' | 'move_meeting' | 'cancel_meeting'
>
export type MeetingHit = Schemas['AssistantBookingHit']

/** The card's title when the server sent no line of its own. */
export const TITLES: Readonly<Record<MeetingAction, string>> = {
  book_meeting: 'Book a meeting',
  move_meeting: 'Move a meeting',
  cancel_meeting: 'Cancel a meeting',
}

/** Over the list, when the words named no single meeting. */
export const WHICH: Readonly<Record<Exclude<MeetingAction, 'book_meeting'>, string>> = {
  move_meeting: 'Which meeting do you want to move?',
  cancel_meeting: 'Which meeting do you want to cancel?',
}

/** "Tue 8 Dec, 10:00 am · Jo Sample at Northwind · Their office": what tells one meeting apart. */
export function hitDetail(hit: MeetingHit): string {
  const who = [hit.contact_name, hit.company_name]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' at ')
  const where =
    hit.place_kind === 'other' && hit.place?.trim() ? hit.place.trim() : PLACE_WORDS[hit.place_kind]
  return [hit.when_label, who, where].filter((part) => part !== '').join(' · ')
}

// --- Cancel -------------------------------------------------------------------------------------

export const THE_MEETING = 'The meeting'
export const CANCEL_NOTE =
  "Outlook tells the guest it is cancelled, and HubSpot's meeting is marked cancelled. This can't be undone."

export function cancellingIn(seconds: number): string {
  return `Cancelling in ${String(seconds)} s. Nothing has been sent yet.`
}

export const NOT_CANCELLED = "The meeting wasn't cancelled."

// --- By voice -----------------------------------------------------------------------------------

/** The pill's hint beside the card, and the card's own line while it listens. */
export const SAY_SEND_IT = "Say 'send it' or press Enter"
export function saySendItTouch(button: string): string {
  return `Say 'send it' or tap ${button}`
}
export const LISTENING_SEND_IT = "Listening. Say 'send it', or press Enter."
export function listeningTouch(button: string): string {
  return `Listening. Say 'send it', or tap ${button}.`
}

/** A cancel can't be undone, so Enter doesn't do it: the words or the button do. */
export const SAY_TO_CANCEL = "Say 'send it' to cancel the meeting, or 'keep it'"
export const LISTENING_TO_CANCEL = "Listening. Say 'send it' to cancel the meeting, or 'keep it'."

/** "Cancel" said to a card that cancels a meeting could mean either: the card asks. */
export const SEND_OR_KEEP = "Say 'send it' to cancel the meeting, or 'keep it' to leave it booked."

/** "Send it" before the card can be sent. */
export const NOT_READY = "The card isn't ready yet. Fill in what it asks for, then say 'send it'."

/** A turn the card can't use, with what it can. A move has no "What it's about". */
export function cardCan(action: MeetingAction): string {
  const boxes =
    action === 'move_meeting'
      ? 'the day, the time, the length, the place or the platform'
      : "the day, the time, the length, the place, the platform or what it's about"
  return `On this card you can change ${boxes}, send or cancel. Try 'make it 3 pm'.`
}

/** A change the card couldn't read, or one said while it is being sent. */
export const CANT_CHANGE =
  "The card couldn't make that change. Try 'make it 3 pm', or change it on the card."

/** What the 5 seconds say back by voice as they start. */
export const HOLDING = 'It goes in 5 seconds. Say cancel to stop it.'
/** A booking still on its way when live voice has to hear something (PLAN-V41 T1-2). */
export const STILL_GOING = 'Still on its way. The message on the screen says how it ends.'
/** "Cancel", said once the 5 seconds were over. */
export const GONE_ALREADY = "It's too late to stop it: it has been sent."

/** How it ended, said back by voice. */
export const NOTHING: Readonly<Record<MeetingAction, string>> = {
  book_meeting: 'Nothing was booked.',
  move_meeting: 'Nothing was moved.',
  cancel_meeting: 'Nothing was cancelled.',
}

export function doneWords(action: MeetingAction, booking: Booking): string {
  if (action === 'cancel_meeting') return CANCELLED
  // Said too: somebody who only listens would send the client a meeting with no way in.
  if (booking.link_missing) {
    return action === 'move_meeting' ? MOVED_NO_TEAMS_LINK : BOOKED_NO_TEAMS_LINK
  }
  return action === 'move_meeting'
    ? `${MOVED} ${movedLine(booking)}`
    : `${BOOKED} ${bookedLine(booking)}`
}
