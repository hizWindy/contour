/**
 * The booking card's words (PLAN-V35 T6-4 to T6-8, "Words on screen"), in one place: the card, its
 * states, Move and Cancel, Free times, the note's meeting, the brief and "How did it go?". They
 * load with the card, never in the first visit: the few the menu, Home and Ctrl+K need are in
 * `../words.ts`.
 *
 * Plain, sentence case and no em dash. What went wrong and what to do come from the server in its
 * own plain words; these are only what the website says itself.
 */
import type {
  Booking,
  BookingSource,
  FollowUpSent,
  OnlineWith,
  PlaceKind,
} from '@/api/hooks/bookings'
import { pluralise } from '@/lib/format'
import type { PastedPlatform } from './start'

// --- The plan's own words -----------------------------------------------------------------------

export const BOOK_IT = 'Book it'
export const FREE_TIMES = 'Free times'
export const ALSO_LOG = 'Also log in HubSpot'
export const HOW_DID_IT_GO = 'How did it go?'

// --- The card -----------------------------------------------------------------------------------

export const CARD_LEAD =
  'Your Outlook sends the invite, so the client sees your name and replies reach you.'
export const MOVE_TITLE = 'Move the meeting'
/** The time, the place, or both (PLAN-V41 T2-8). */
export const MOVE_LEAD = 'Outlook tells the guest about the change.'
export const MOVE_IT = 'Move it'
/** The way out of a card that has no close button of its own: nothing is booked. */
export const CANCEL = 'Cancel'
export const UNDO = 'Undo'
export const TRY_AGAIN = 'Try again'
export const FINISH = 'Finish'
export const FINISHING = 'Finishing'
export const CHANGE = 'Change'
export const CHANGE_COMPANY = 'Change the company'
export const CHANGE_PERSON = 'Change the person'

export const COMPANY = 'Company'
export const PICK_COMPANY = 'Pick the company'
export const WHICH_COMPANY = 'Which company is the meeting with?'
export const NO_COMPANY_YET = 'No company picked yet.'
export const WHO = 'Who'
export const PICK_PERSON = 'Pick the person to invite'
export const NO_TITLE_ON_RECORD = 'No title on record'
export const NO_EMAIL = 'No email in HubSpot'
export const NO_GUEST =
  'Nobody is invited yet, so no invite goes out. The meeting only goes in your calendar.'
export const NO_PEOPLE = 'HubSpot has no people for this company.'
export const WHEN = 'When'
export const DAY = 'Day'
export const TIME = 'Time'
export const LENGTH = 'Length'
export const WHERE = 'Where'
export const ADDRESS = 'Address'
export const ADDRESS_HELP = 'Left empty, the invite says only where: at their office.'
/** "Other" takes any place, and the link of any other video call (PLAN-V41 choice 21). */
export const OTHER_PLACE = 'Place or link'
export const TITLE = 'Title'
export const TITLE_HELP = 'The guest sees it as the invite’s subject.'
export const INVITE = 'The invite says'
export const INVITE_NOTE = 'Your call notes never go in the invite.'
export const ALSO_LOG_HELP = 'The meeting is added to the contact, the company and the deal.'
/** In the guest's place and the invite's, until the first check is here. */
export const THE_GUEST = 'The guest'
export const CHECKING_GUEST = 'Reading their details.'
export const CHECKING_INVITE = 'Writing the invite.'
export const LOADING_CARD = 'Loading the booking.'
export const DRAFT_FAILED = "The booking couldn't be checked."
export const NOT_LINKED = (name: string): string =>
  `${name} isn't in HubSpot yet, so a meeting can't be linked to it. Add it to HubSpot first.`

export const PLACE_WORDS: Readonly<Record<PlaceKind, string>> = {
  their_office: 'Their office',
  our_office: 'Our office',
  online: 'Online',
  other: 'Somewhere else',
}
/** On the card's own buttons. "Other" also holds a link, so it isn't only somewhere else. */
export const PLACE_BUTTONS: Readonly<Record<PlaceKind, string>> = { ...PLACE_WORDS, other: 'Other' }

// --- Online: the platform and its link (PLAN-V41 T2-8, choices 21 to 24) -------------------------

export const PLATFORM = 'Platform'
export const PLATFORM_NAMES: Readonly<Record<OnlineWith, string>> = {
  teams: 'Microsoft Teams',
  zoom: 'Zoom',
  meet: 'Google Meet',
}
/** Each platform's own line on its card. */
export const MAKES_ITS_LINK = 'Makes its own link'
export const PASTE_ITS_LINK = 'Paste the link'
/** On the platform that a meeting being moved is on already. */
export const KEEPS_ITS_LINK = 'Keeps its link'
/** On Microsoft Teams, when this person's Outlook account can't make Teams meetings. */
export const MAKES_NO_LINK = 'Makes no link'
/** The same in full, under the cards: the server's own words (`platforms.py`), before its check. */
export const TEAMS_NOT_ALLOWED =
  "Your Outlook account can't make Teams meetings, so this one gets no link. You can add one in Outlook after you book."

export function linkLabel(platform: PastedPlatform): string {
  return `${PLATFORM_NAMES[platform]} link`
}
/** Under the link box of a meeting that moves, once the link in it is taken out. */
export const LINK_KEPT_HELP = 'Left empty, it keeps the link it has.'

/** Where a booking is, in a few words: "Microsoft Teams", its address, or "Their office". */
export function placeWords({
  place_kind: kind,
  place,
  online_with: platform,
}: Pick<Booking, 'place_kind' | 'place' | 'online_with'>): string {
  const typed = place?.trim()
  const name = kind === 'online' && platform ? PLATFORM_NAMES[platform] : null
  if (name !== null) return typed ? `${name}, ${typed}` : name
  return typed ? typed : PLACE_WORDS[kind]
}

/** The same in the brief, which also says whose office: "Their office: Level 3, 1 Sample Street". */
export function briefWhere(booking: Pick<Booking, 'place_kind' | 'place' | 'online_with'>): string {
  const { place_kind: kind, place, online_with: platform } = booking
  if (kind === 'online' && platform) return placeWords(booking)
  return [PLACE_WORDS[kind], place?.trim()].filter(Boolean).join(': ')
}

/** In the brief of a booking that Outlook gave no Teams link (choice 23). */
export const NO_TEAMS_LINK = 'Outlook gave no Teams link. You can add one in Outlook.'

// --- What it's about (PLAN-V41 T2-8, choice 20) ---------------------------------------------------

export const ABOUT = "What it's about"
export const OPTIONAL = '(optional)'
export const ONLY_YOUR_TEAM = 'Only your team sees this.'
export const GUEST_SEES_IT = 'The guest sees this in the invite.'
export const ADD_TO_INVITE = 'Add it to the invite'

/** The lengths the card offers. Another length (from a move, or a note) joins them. */
export const LENGTHS: readonly number[] = [30, 45, 60, 90, 120]

/** "45 minutes", "1 hour", "1 hour 30 minutes". */
export function lengthWords(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const parts = [
    hours > 0 ? pluralise(hours, 'hour') : null,
    rest > 0 || hours === 0 ? pluralise(rest, 'minute') : null,
  ]
  return parts.filter(Boolean).join(' ')
}

/** "For Northwind", in the card's title. */
export function withCompany(title: string, company: string | null | undefined): string {
  const name = company?.trim()
  return name ? `${title}: ${name}` : title
}

// --- My calendar, and the other things the card says about a time (PLAN-V41 T1-3) ---------------

export const CHECKING = 'Checking your calendar.'
/** Only Outlook was asked: a meeting in HubSpot may never have been in it (T2-11). */
export const FREE_THEN = 'Free in your Outlook.'
/** "You have another meeting at 10:30 am." */
export const MEETING_THEN = (at: string | null): string =>
  `You have another meeting ${at === null ? 'then' : `at ${at}`}.`
/** The meeting itself is clear of this one, but the way to or from it isn't. */
export const NO_TIME_TO_TRAVEL = (at: string | null): string =>
  `Your meeting ${at === null ? 'near then' : `at ${at}`} leaves no time to travel.`
export const ON_ALL_DAY = 'You have something on all day.'
export const meetingsThen = (count: number): string =>
  `You have ${String(count)} other meetings then.`
export const CLASH_NOTE = 'You can still book it.'
export const A_MEETING = 'a meeting'
/** My own booking that Outlook doesn't have yet: "You're booking Northwind at 10:00 am." (T1-6) */
export const BOOKING_THEN = (name: string | null, at: string | null): string =>
  `You're booking ${name ?? A_MEETING} ${at === null ? 'then' : `at ${at}`}.`
/** The same for a move, at its new time: "You're moving Northwind to 10:00 am." */
export const MOVING_THEN = (name: string | null, at: string | null): string =>
  `You're moving ${name ?? A_MEETING} ${at === null ? 'then' : `to ${at}`}.`
/** A client meeting of mine that the page shows: "You have Sample Labs at 11:00 am then." (T2-11) */
export const CLIENT_THEN = (name: string | null, at: string | null): string =>
  `You have ${name ?? 'a client meeting'} ${at === null ? 'then' : `at ${at} then`}.`
export const OWN_CLASH_NOTE = 'You can still book this.'
export const NOT_CHECKED = "Outlook didn't answer, so your calendar wasn't checked."
/** Outlook must be connected again, from a server that didn't say so in its own words. */
export const CONNECT_AGAIN = 'Connect your Outlook calendar again.'
export const OUTSIDE_HOURS_NOTE = 'This is outside your working hours.'
export const PICK_A_FREE_TIME = 'Or pick a free time'
export const NO_FREE_TIMES = 'No free times in the next 5 working days.'
/** Outlook called them free, and a client meeting of mine is then. Another day has its own. */
export const FREE_TIMES_TAKEN =
  'Your client meetings take the free times we found. Try another day.'
export const FREE_TIMES_FAILED = "Free times couldn't be loaded."
export const LOADING_FREE_TIMES = 'Loading your free times.'
export const OUTLOOK_DOWN_FREE_TIMES = "Outlook didn't answer, so your free times aren't here."

// --- On its way: the message, the week and the button it came from (PLAN-V41 T1-2) --------------

/** The message after the press: "Booking Northwind, Tue 5 Jan, 10:00 am". */
export function bookingWhat(name: string | null, when: string | null): string {
  return [`Booking ${name ?? A_MEETING}`, when].filter(Boolean).join(', ')
}

/** "Moving Northwind to Tue 5 Jan, 10:00 am". */
export function movingWhat(name: string | null, when: string | null): string {
  return [`Moving ${name ?? A_MEETING}`, when].filter(Boolean).join(' to ')
}

/** Heard once as the 5 seconds start. The message's number counts them. */
export function bookingIn(seconds: number): string {
  return `Booking in ${String(seconds)} s. Nothing has been sent yet.`
}

export function movingIn(seconds: number): string {
  return `Moving in ${String(seconds)} s. Nothing has been sent yet.`
}

/** The 5 seconds are over, and the server's check of the time isn't here yet. */
export const CHECKING_TIME = 'Checking the time…'
export const SENDING_IT = 'Sending…'
export const OPEN = 'Open'

/** How it ended. */
export const BOOKED_AND_INVITED = 'Booked. The invite is on its way.'
export const BOOKED_ALONE = 'Booked. Nobody was invited.'
export const MOVED_AND_TOLD = 'Moved. Outlook told the guest.'
export const MOVED_ALONE = 'Moved.'
/** It is in Outlook, and Outlook made no Teams link for it (PLAN-V41 choice 23). */
export const BOOKED_NO_TEAMS_LINK = 'Booked, but Outlook gave no Teams link.'
export const MOVED_NO_TEAMS_LINK = 'Moved, but Outlook gave no Teams link.'

/** Something to fix: nothing was sent. The reason comes after it. */
export const NOT_BOOKED_YET = 'Not booked yet.'
export const NOT_MOVED_YET = 'Not moved yet.'
/** The check never came, in the 5 seconds or the 10 after them. */
export const CHECK_LATE = "The time couldn't be checked. Try again in a moment."
/** The check said no without saying why, which only an older server would do. */
export const CHECK_THE_CARD = 'Something is missing on the card.'

/** Nobody knows yet, or the server keeps it until Outlook takes it. */
export const NOT_CONFIRMED_YET = 'Not confirmed yet.'
/** Only when the server kept the booking: it is in "Bookings to finish". */
export const WAITS_IN_CALENDAR = 'It waits in Calendar.'
export const NO_ANSWER_WORDS =
  "Contour didn't hear back. You can try again: nothing is booked twice."
/** The same, when the browser itself says that it has no connection (T1-6). */
export const OFFLINE_WORDS =
  "You're offline. Try again once you're back online: nothing is booked twice."
/** Beside Try again (T1-6): it lets go of the booking, and shows what Outlook has that week. */
export const CHECK_CALENDAR = 'Check Calendar'

/** The tab was closed in the 5 seconds: "Your booking with Northwind wasn't sent." */
export function wasNotSent(name: string | null): string {
  return name ? `Your booking with ${name} wasn't sent.` : "Your booking wasn't sent."
}

export function moveWasNotSent(name: string | null): string {
  return name ? `Your new time with ${name} wasn't sent.` : "Your meeting's new time wasn't sent."
}

/** Another card booked its meeting. The server's own sentence comes after it (T1-6). */
export const ALREADY_BOOKED = 'Already booked.'
/** Why a card that is still open can't book: another tab was first, or another card in this one. */
export const BEING_BOOKED = 'This meeting is being booked in another tab.'
export const BEING_BOOKED_HERE = 'This meeting is being booked already.'
export function bookedAlready(when: string): string {
  return `This meeting is booked already: ${when}.`
}

// --- What happened ------------------------------------------------------------------------------

export const BOOKED = 'Meeting booked.'
export const MOVED = 'Meeting moved.'
export const CANCELLED = 'Meeting cancelled.'
export const OPEN_CALENDAR = 'Open Calendar'
/** The same on Calendar itself, when the meeting is on a day that isn't on the screen (T1-6). */
export const SHOW_IT = 'Show it'
export const OPEN_IN_OUTLOOK = 'Open in Outlook'
export const OPEN_PRE_READ = 'Open the pre-read'

/** "Tue 8 Dec, 10:00 am. The invite went to Jo Sample." */
export function bookedLine(booking: Booking): string {
  const guest = booking.contact?.name?.trim()
  return guest
    ? `${booking.when_label}. The invite went to ${guest}.`
    : `${booking.when_label}. Nobody was invited.`
}

export function movedLine(booking: Booking): string {
  return `Now ${booking.when_label}. Outlook told the guest.`
}

/** This key booked it before: nothing new was sent. */
export function alreadyBooked(booking: Booking): string {
  const who = booking.company?.name?.trim() || booking.contact?.name?.trim()
  const meeting = who ? `This meeting with ${who}` : 'This meeting'
  return `${meeting} was already booked: ${booking.when_label}. Nothing new was sent.`
}

export const SENDING_TITLE = "Outlook hasn't confirmed this meeting yet."
export const SENDING_WORDS =
  'It is saved here, and no second invite can go out. Press Finish to check Outlook and send what is missing.'
export const FAILED_WORDS = 'No invite went out. Try again: the same meeting is never booked twice.'
export const HUBSPOT_TITLE = 'Booked in Outlook. HubSpot is still missing it.'
export const HUBSPOT_MOVED_TITLE = 'Moved in Outlook. HubSpot is still missing it.'
export const CANCELLED_TITLE = 'This meeting was cancelled.'
export const CANCELLED_WORDS = 'Book a new one from Calendar.'

/** What a booking that needs finishing says, when the server sent no words of its own. */
export function unfinishedWords(booking: Booking): string {
  if (booking.error?.trim()) return booking.error.trim()
  if (booking.status === 'failed') return FAILED_WORDS
  if (booking.status === 'sending') return SENDING_WORDS
  return 'Something is half-done. Press Finish to send only what is missing.'
}

/** "1 booking to finish", over the list on the Calendar tab. */
export function toFinishTitle(count: number): string {
  return `${pluralise(count, 'booking')} to finish`
}

export const TO_FINISH_NOTE = 'Finish sends only what is missing. A second invite never goes out.'

/** A booking's line in a list: "Northwind, Tue 8 Dec, 10:00 am". */
export function bookingLine(booking: Booking): string {
  const name = booking.company?.name?.trim() || booking.title
  return `${name}, ${booking.when_label}`
}

// --- Move and Cancel on a booked event ----------------------------------------------------------

export { BRIEF, CANCEL_MEETING, MOVE } from '../words'
export const CANCEL_TITLE = 'Cancel this meeting?'
export const KEEP_IT = 'Keep it'
export const CANCEL_THE_MEETING = 'Cancel the meeting'
export const CANCELLING = 'Cancelling'

export function cancelWords(booking: Booking | undefined): string {
  const what = booking ? `${bookingLine(booking)}. ` : ''
  return `${what}Outlook tells the guest it is cancelled, and HubSpot's meeting is marked cancelled. This can't be undone.`
}

// --- Free times on the call (T6-5) --------------------------------------------------------------

export const FREE_TIMES_LEAD = 'Your next free times. Press one to book it.'
export const FREE_TIMES_READ_ONLY = 'Your next free times.'
export const CONNECT_FOR_FREE_TIMES = 'Connect your Outlook calendar to see your free times here.'

/** A slot's button, for a screen reader: "Book Tue 8 Dec, 10:00 am". */
export function bookSlot(label: string): string {
  return `Book ${label}`
}

// --- A meeting from call notes (T6-6) -----------------------------------------------------------

export const MEETING_AGREED = 'Meeting agreed'
export const BOOK_THIS_MEETING = 'Book it'
export const NOTE_BOOKED = 'Booked'
/** Outlook hasn't confirmed the note's booking, or refused it: Finish is on the Calendar tab. */
export const NOTE_NOT_FINISHED = 'Booking not finished'
export const FINISH_IN_CALENDAR = 'Finish it in Calendar'
export const NO_TIME_SAID = 'no time said'
export const NO_DAY_SAID = 'no day said'
export const OPEN_BRIEF = 'Open the brief'

/** "Tuesday at 10", from the rep's own words, else what code read. */
export function saidWhen(day: string, time: string): string {
  return [day.trim(), time.trim()].filter(Boolean).join(' ')
}

/** After the button's words, for a screen reader: "Book it: the meeting with Northwind". */
export function theMeetingWith(company: string): string {
  return `the meeting with ${company}`
}

// --- The brief (T6-7) ---------------------------------------------------------------------------

export const BRIEF_TITLE = 'Before the meeting'
export const LOADING_BRIEF = 'Loading the brief.'
export const BRIEF_FAILED = "The brief couldn't be loaded."
export const WHO_IS_COMING = "Who's coming"
export const NOBODY_COMING = 'Nobody from the client is on the invite.'
export const LAST_CONTACT = 'Last contact'
export const NO_LAST_CONTACT = 'No call or meeting with them is on record yet.'
export const THE_DEAL = 'The deal'
export const NO_DEAL = 'No open deal is linked to this meeting.'
export const NEWS_SINCE = 'News since'
export const NO_NEWS = 'Nothing new since then.'
export const NEXT_STEP = 'Next step'
export const BRIEF_NOTE = 'Built from saved data. No AI wrote this.'
export const NOT_MINE_TITLE = "This meeting wasn't booked here."
export const NOT_MINE_WORDS = 'Only the person who booked a meeting sees it.'
export const LOADING_MEETING = 'Loading the meeting.'
export const SORT_FAILED = "Your answer wasn't sorted. Nothing was sent."

/** "Starts in 1 hour", "Starts in 25 minutes", or "Started" once it has. */
export function startsIn(minutes: number | null): string {
  if (minutes === null) return 'Started'
  if (minutes < 1) return 'Starts now'
  if (minutes < 60) return `Starts in ${pluralise(minutes, 'minute')}`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Starts in ${pluralise(hours, 'hour')}`
  return `Starts in ${pluralise(Math.round(hours / 24), 'day')}`
}

export const TALK_KIND = { call: 'Call', meeting: 'Meeting' } as const

/** HubSpot's own codes for how a meeting went (`hs_meeting_outcome`), in plain words. */
const MEETING_OUTCOME: Record<string, string> = {
  SCHEDULED: 'No outcome logged',
  COMPLETED: 'Held',
  RESCHEDULED: 'Moved',
  NO_SHOW: 'No-show',
  CANCELED: 'Cancelled',
  CANCELLED: 'Cancelled',
}
const A_CODE = /^[A-Z0-9]+(?:_[A-Z0-9]+)*$/

/**
 * How the last call or meeting went, as words. A meeting's outcome comes as HubSpot's code
 * ("RESCHEDULED"), and a portal can add its own ("SITE_WALK_DONE" reads "Site walk done"). A
 * call's outcome is words already and stays as it is.
 */
export function outcomeWords(kind: keyof typeof TALK_KIND, outcome: string | null): string | null {
  const value = outcome?.trim() ?? ''
  if (value === '') return null
  if (kind === 'meeting' && MEETING_OUTCOME[value.toUpperCase()]) {
    return MEETING_OUTCOME[value.toUpperCase()] ?? null
  }
  if (!A_CODE.test(value)) return value
  const words = value.toLowerCase().replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// --- How did it go? (T6-8) ----------------------------------------------------------------------

/** Follow-up tasks from someone with no HubSpot user: nobody would own them (PLAN-V23 choice 15). */
export const TASKS_NEED_A_HUBSPOT_USER =
  "You don't have a HubSpot user, so follow-up tasks from you can't go to HubSpot. Take them off and send the rest, then ask a teammate to add them."
export const ANSWER_LABEL = 'What happened, in your own words'
export const ANSWER_PLACEHOLDER =
  'Like: went well, they want a proposal by Friday, call Jo next week.'
export const ANSWER_HELP = 'About 20 seconds is enough. AI sorts it into a card for you to check.'
export const ANSWER_NEEDED = 'Say or type what happened first.'
export const SORT_IT = 'Sort it'
export const SKIP = "Don't ask again"
export const SKIPPING = 'Closing'
export const SKIPPED = 'Closed. Nothing was sent to HubSpot.'
export const WENT = 'How it went'
export const WENT_WORDS = { held: 'It happened', no_show: "They didn't come" } as const
export const NOTES = 'Notes'
export const NOTES_HELP = 'Goes to HubSpot as a note on the company.'
export const NEXT_STEP_HELP = 'Added to the note as a line. The deal’s own field is not changed.'
export const SEND_TO_HUBSPOT = 'Send to HubSpot'
export const SENDING_TO_HUBSPOT = 'Sending to HubSpot.'
export const START_AGAIN = 'Start again'
export const SORTED_BY_YOU = 'AI is off, so these are your own words. Add the rest by hand.'
export const CHECK_THIS = 'Check this.'
export const FOLLOW_UP_SENT = 'Follow-up sent to HubSpot.'
/** Closed in the 5 seconds (PLAN-V41 T3-9). */
export const NOT_SENT_KEPT = 'Not sent. What you wrote is kept.'
export const FOLLOW_UP_CLOSED = 'Follow-up closed. The meeting is not in HubSpot.'
export const FOLLOW_UP_DONE = 'This follow-up is done.'
export const FOLLOW_UP_SKIPPED = 'This follow-up was closed without sending.'
export const NOT_PAST_YET = "This meeting hasn't ended yet."
export const FOLLOW_UP_FAILED = "The meeting couldn't be loaded."

export function sendingIn(seconds: number): string {
  return `Sending in ${String(seconds)} s. Nothing has been sent yet.`
}

/** What a send that didn't finish says, when the server sent no words of its own. */
export function sentTrouble(sent: FollowUpSent): string {
  if (sent.detail?.trim()) return sent.detail.trim()
  if (sent.status === 'waiting') return "HubSpot isn't taking writes yet. Send it again later."
  return "HubSpot didn't take all of it. Send it again: nothing lands twice."
}

/** Where a booking was made, for its card. */
export const SOURCE_WORDS: Readonly<Record<BookingSource, string>> = {
  assistant: 'Booked from the Assistant',
  call_prep: 'Booked from call prep',
  call_note: 'Booked from a call note',
  calendar: 'Booked from Calendar',
}
