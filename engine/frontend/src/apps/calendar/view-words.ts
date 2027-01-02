/**
 * The words of Calendar's three looks (PLAN-V41 Part 2, "Words on screen"), in one place. They
 * load with the page: `words.ts` is in the first visit, so it keeps only what the menu, Home and
 * Ctrl+K say too.
 *
 * Plain, sentence case, and no em dash. A button that exists already keeps its words.
 */
import type {
  MeetingFollowUp,
  MeetingPlatform,
  MeetingPreRead,
  MeetingRangeItem,
  MeetingStep,
} from '@/api/hooks/meetings'
import type { BoardList } from './board-lists'
import type { TableFilter, TableSort } from './table-rows'
import type { Look, Period, Span } from './view'
import { EMPTY_WEEK, gridName, LOADING_WEEK } from './words'

// --- The two switches and the days ---------------------------------------------------------------

export const LOOK_LABEL = 'Show the meetings as'
export const LOOK_WORDS: Readonly<Record<Look, string>> = {
  calendar: 'Calendar',
  table: 'Table',
  board: 'Board',
}

export const TIME_LABEL = 'Show a day, a week or a month'
export const SPAN_WORDS: Readonly<Record<Span, string>> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
}

export const PREVIOUS: Readonly<Record<Span, string>> = {
  day: 'Previous day',
  week: 'Previous week',
  month: 'Previous month',
}
export const NEXT: Readonly<Record<Span, string>> = {
  day: 'Next day',
  week: 'Next week',
  month: 'Next month',
}
export const CHANGE_DAYS: Readonly<Record<Span, string>> = {
  day: 'Change day',
  week: 'Change week',
  month: 'Change month',
}

// --- Without Outlook -----------------------------------------------------------------------------

/** The header's button while Outlook isn't connected, in place of "Book a meeting". */
export const CONNECT_OUTLOOK = 'Connect Outlook'

/** "Connect Outlook to see the rest of your week." */
export function connectLine(span: Span): string {
  return `Connect Outlook to see the rest of your ${span}.`
}

/** Microsoft refused the saved sign-in. */
export function reconnectLine(span: Span): string {
  return `Microsoft no longer accepts the saved sign-in. ${connectLine(span)}`
}

/** Contour's Microsoft app isn't there yet, so no button could work. */
export const OFF_LINE =
  "Only client meetings show here until an admin adds Contour's Microsoft app."
/** Outlook didn't answer just now: what we hold ourselves still shows. */
export const OUTLOOK_DOWN_LINE = "Outlook didn't answer, so only client meetings show."
/** Our own read failed: Outlook's events still show. */
export const MEETINGS_FAILED_LINE =
  "Your client meetings couldn't be loaded, so only Outlook's events show."
export const TRY_AGAIN = 'Try again'

/** The zone's line while Outlook isn't connected: the times are Contour's own then. */
export function zoneLine(zone: string): string {
  return `Times are in ${zone}.`
}

// --- A client meeting's step ---------------------------------------------------------------------

export const STEP_WORDS: Readonly<Record<MeetingStep, string>> = {
  to_prepare: 'To prepare',
  ready: 'Ready',
  needs_follow_up: 'Needs follow-up',
  done: 'Done',
  no_notes: 'No notes',
  cancelled: 'Cancelled',
}

export const STEP_NOTES: Readonly<Record<MeetingStep, string>> = {
  to_prepare: "Its pre-read isn't ready yet.",
  ready: 'Its pre-read is ready.',
  needs_follow_up: 'It ended, and nothing is written about it yet.',
  done: 'It ended, and nothing is left to do.',
  no_notes: 'It ended more than 7 days ago, and nothing was written about it.',
  cancelled: 'It was called off.',
}

/**
 * The same, as this meeting has it: how far its pre-read is, or that it needs none, and whether its
 * notes only wait to be sent.
 */
export function stepNote({
  step,
  pre_read: preRead,
  follow_up: followUp,
}: Pick<MeetingRangeItem, 'step' | 'pre_read' | 'follow_up'>): string {
  if (followUp === 'not_sent') return "Its notes aren't in HubSpot yet."
  if (step === 'to_prepare') {
    if (preRead === null) return "Its pre-read isn't started."
    if (preRead.status === 'drafting') return 'Its pre-read is being drafted.'
    if (preRead.status === 'failed') return "Its pre-read couldn't be drafted."
  }
  if (step === 'ready' && preRead === null) return 'It needs no pre-read.'
  return STEP_NOTES[step]
}

/** The header's button for what this week's client meetings are about (`week-summary.tsx`). */
export const SUMMARY = 'Summary'

/** What a client meeting is called in a list: its company, or its title while nobody knows that. */
export function meetingName({
  company_name: company,
  title,
}: Pick<MeetingRangeItem, 'company_name' | 'title'>): string {
  return company?.trim() || title
}

/** Opens a client meeting, as the Meetings page's own button says. */
export const OPEN = 'Open'
/** Opens my own online meeting itself (`join-link.tsx`). */
export const JOIN = 'Join'

/** "Client meeting with Northwind", or "Client meeting" while nobody knows the company. */
export function clientMeeting(company: string | null): string {
  const name = company?.trim()
  return name ? `${CLIENT_MEETING} with ${name}` : CLIENT_MEETING
}

// --- The line at the top (T2-5) ------------------------------------------------------------------

/** What a screen reader calls the line's list. */
export const AT_A_GLANCE = 'At a glance'
/** Before my next client meeting: "Next: Sample Logistics, today 10:00 am". */
export const NEXT_MEETING = 'Next: '
export const NOTHING_NEXT = `${NEXT_MEETING}nothing booked`

/**
 * Each count as the line says it, and in the few words a phone has room for. Those are Board's own:
 * "To prepare", "Needs follow-up". A zero reads as good news.
 */
export function thisWeekFact(count: number, short: boolean): string {
  if (count === 0) return short ? 'None this week' : 'No client meetings this week'
  return `${short ? String(count) : meetingCount(count)} this week`
}
export function preReadsFact(missing: number, short: boolean): string {
  if (missing === 0) return short ? 'All ready' : 'All pre-reads ready'
  if (short) return `${String(missing)} to prepare`
  return `${String(missing)} ${missing === 1 ? 'pre-read' : 'pre-reads'} missing`
}
export function followUpsFact(waiting: number, short: boolean): string {
  if (waiting === 0) return short ? 'No follow-ups' : 'No follow-ups waiting'
  if (short) return `${String(waiting)} to follow up`
  return `${String(waiting)} ${waiting === 1 ? 'follow-up' : 'follow-ups'} waiting`
}
/** The fifth, for people with the Deals tick (T2-10). It shows only while there are some. */
export function dealsToMeetFact(count: number, short: boolean): string {
  if (short) return `${String(count)} to book`
  return `${String(count)} ${count === 1 ? 'deal' : 'deals'} with no next meeting`
}

// --- The Calendar look ---------------------------------------------------------------------------

/** An empty day, week or month of Outlook. */
export const NOTHING_IN_OUTLOOK: Readonly<Record<Span, string>> = {
  day: 'Nothing in your Outlook on this day.',
  week: EMPTY_WEEK,
  month: 'Nothing in your Outlook this month.',
}

/** No client meetings on the days on the screen: Table, and the Calendar look without Outlook. */
export const NO_CLIENT_MEETINGS: Readonly<Record<Span, string>> = {
  day: 'No client meetings on this day.',
  week: 'No client meetings this week.',
  month: 'No client meetings this month.',
}

/** What an empty Calendar look says: about Outlook, or about client meetings without it. */
export function emptyWords(
  span: Span,
  { outlook, missing }: { outlook: boolean; missing: boolean },
): string {
  if (outlook) return NOTHING_IN_OUTLOOK[span]
  return missing ? NO_MEETINGS_YET : NO_CLIENT_MEETINGS[span]
}

export const LOADING: Readonly<Record<Span, string>> = {
  day: 'Loading your day.',
  week: LOADING_WEEK,
  month: 'Loading your month.',
}

/** A grid's name for a screen reader: "Tuesday 8 December 2026, hour by hour". */
export function gridLabel(span: Span, days: string): string {
  if (span === 'week') return gridName(days)
  return span === 'day' ? `${days}, hour by hour` : `${days}, day by day`
}

/** "+2 more", under a day's first meetings in Month. */
export function plusMore(count: number): string {
  return `+${String(count)} more`
}

/** In a day's heading, and with the time on an empty half hour: "Book 10:30 am" (T2-10). */
export const BOOK = 'Book'

/** After "+2 more" and "Book", for a screen reader: "on Tuesday 8 December". */
export function onDay(day: string): string {
  return `on ${day}`
}

export const MOVE_KEYS_HINT = 'Next and previous event'
/** The same in Table and on Board, which hold only client meetings. */
export const MOVE_MEETINGS_HINT = 'Next and previous meeting'
export const ENTER_HINT = 'Open'

// --- Where a meeting is --------------------------------------------------------------------------

const PLATFORM_WORDS: Readonly<Record<MeetingPlatform, string>> = {
  teams: 'Teams',
  zoom: 'Zoom',
  meet: 'Google Meet',
}

/** Where a client meeting is: "Teams", "Online", its address, "In person", or null: not known. */
export function whereWords(
  item: Pick<MeetingRangeItem, 'where' | 'platform' | 'place'>,
): string | null {
  if (item.where === 'online') return item.platform ? PLATFORM_WORDS[item.platform] : 'Online'
  const place = item.place?.trim()
  return place ? place : item.where === 'in_person' ? 'In person' : null
}

// --- A meeting's facts: its panel, and Table's columns -------------------------------------------

export const WHEN = 'When'
export const COMPANY = 'Company'
export const WHO = 'Who'
export const WHERE = 'Where'
export const WHOSE = 'Whose'
export const PRE_READ = 'Pre-read'
export const FOLLOW_UP = 'Follow-up'

export const NOT_KNOWN = 'Not known'
export const YOU = 'You'
const NONE_NEEDED = 'None needed'

/** The client's people on it: "Sam, Priya, +2 more", or null when nobody is named. */
export function peopleWords({
  people,
  more_people: more,
}: Pick<MeetingRangeItem, 'people' | 'more_people'>): string | null {
  if (people.length === 0) {
    return more > 0 ? `${String(more)} ${more === 1 ? 'person' : 'people'}` : null
  }
  return [...people, ...(more > 0 ? [plusMore(more)] : [])].join(', ')
}

/** Whose it is: "You", a teammate's name, or null when nobody knows. */
export function whoseWords({
  mine,
  owner_name: owner,
}: Pick<MeetingRangeItem, 'mine' | 'owner_name'>): string | null {
  return mine ? YOU : owner?.trim() || null
}

const PRE_READ_STATUS: Readonly<Record<MeetingPreRead['status'], string>> = {
  drafting: 'Drafting',
  draft: 'Ready',
  sent: 'Sent',
  failed: 'Draft failed',
}

/** Where its pre-read is: "Not started", "Drafting", "Ready", "Sent" or "Draft failed". */
export function preReadWords({
  step,
  pre_read: preRead,
}: Pick<MeetingRangeItem, 'step' | 'pre_read'>): string {
  if (preRead !== null) return PRE_READ_STATUS[preRead.status]
  if (step === 'to_prepare') return 'Not started'
  // Still to come with none: it needs none. Over, or called off, with none: it had none.
  return step === 'ready' ? NONE_NEEDED : 'None'
}

/** What was written about it since. */
export const FOLLOW_UP_WORDS: Readonly<Record<MeetingFollowUp, string>> = {
  not_yet: 'Not yet',
  waiting: 'Needs follow-up',
  not_sent: 'Notes not sent yet',
  notes: 'Notes logged',
  answered: 'Answered',
  held: 'Held',
  no_show: 'No-show',
  skipped: 'Skipped',
  missed: 'No notes',
  none: NONE_NEEDED,
}

/**
 * The same in Table's column, where an ended meeting says its step first: "Done, notes logged",
 * "Needs follow-up", "No notes" or "Cancelled". One still to come says "Not yet", and one whose
 * notes only wait says "Notes not sent yet".
 */
export function followUpWords({
  step,
  follow_up: followUp,
}: Pick<MeetingRangeItem, 'step' | 'follow_up'>): string {
  if (step === 'to_prepare' || step === 'ready' || followUp === 'not_sent') {
    return FOLLOW_UP_WORDS[followUp]
  }
  if (step !== 'done' || followUp === 'none') return STEP_WORDS[step]
  const how = FOLLOW_UP_WORDS[followUp]
  return `${STEP_WORDS.done}, ${how.charAt(0).toLowerCase()}${how.slice(1)}`
}

// --- Table and Board -----------------------------------------------------------------------------

/** What the table and the lists hold, for a screen reader: "Client meetings, 7 to 13 December 2026". */
export function meetingsLabel(days: string): string {
  return `Client meetings, ${days}`
}

/** How many rows there are: "1 client meeting", "6 client meetings". */
export function meetingCount(count: number): string {
  return `${String(count)} client ${count === 1 ? 'meeting' : 'meetings'}`
}

export const FILTER_LABEL = 'Show only'
export const FILTER_WORDS: Readonly<Record<TableFilter, string>> = {
  needs_pre_read: 'Needs a pre-read',
  needs_follow_up: STEP_WORDS.needs_follow_up,
  cancelled: STEP_WORDS.cancelled,
}
export const CLEAR_FILTER = 'Clear the filter'

const FILTERED_EMPTY: Readonly<Record<TableFilter, string>> = {
  needs_pre_read: 'No pre-reads missing',
  needs_follow_up: 'No follow-ups waiting',
  cancelled: 'No cancelled meetings',
}
const IN_DAYS: Readonly<Record<Span, string>> = {
  day: 'on this day',
  week: 'this week',
  month: 'this month',
}

/** With a filter on and nothing to show: "No pre-reads missing this week." */
export function filteredEmpty(
  filter: TableFilter,
  { span, hasToday }: Pick<Period, 'span' | 'hasToday'>,
): string {
  // With today on the screen those are the last 7 days', as on Board (`table-rows.ts`).
  const days = filter === 'needs_follow_up' && hasToday ? '' : ` ${IN_DAYS[span]}`
  return `${FILTERED_EMPTY[filter]}${days}.`
}

/** With nothing to show because of something else: the server's own sentence says what. */
export const NO_MEETINGS_YET = 'No client meetings to show yet.'
/** For days that our copy of HubSpot doesn't hold. */
export const HELD_LINE = 'Contour holds meetings from 90 days back to 60 days ahead.'

export const SORT_LABEL = 'Sort'
/** The same order as the headers' arrows, for a screen with no headers. */
export const SORT_CHOICES: readonly { value: string; label: string; sort: TableSort }[] = [
  { value: 'soonest', label: 'Soonest first', sort: { key: 'when', desc: false } },
  { value: 'latest', label: 'Latest first', sort: { key: 'when', desc: true } },
  { value: 'company', label: 'Company', sort: { key: 'company', desc: false } },
  { value: 'pre_read', label: 'Pre-read', sort: { key: 'pre_read', desc: false } },
  { value: 'follow_up', label: 'Follow-up', sort: { key: 'follow_up', desc: false } },
]

/** The switch between Board's three lists, on a phone. */
export const BOARD_LIST_LABEL = 'Show the list'
export const BOARD_EMPTY: Readonly<Record<BoardList, string>> = {
  to_prepare: 'Nothing to prepare.',
  ready: 'Nothing ready yet.',
  needs_follow_up: 'No follow-ups waiting.',
}
/** An empty list that can't say so: these days aren't held, or HubSpot's meetings aren't here. */
export const NOTHING_FOR_THESE_DAYS = 'Nothing to show for these days.'
export const NOTHING_YET = 'Nothing to show yet.'
/** A ready card with no pre-read to open. */
export const NO_PRE_READ_NEEDED = 'No pre-read needed'

/** Under "Needs follow-up": "3 done this week." */
export function doneThisWeek(count: number): string {
  return `${String(count)} done this week.`
}

/** When a card goes from "To prepare" to "Ready": "Northwind is ready." */
export function nowReady(name: string): string {
  return `${name} is ready.`
}

export const LOADING_MEETINGS = 'Loading the client meetings.'
export const MEETINGS_FAILED = "The client meetings couldn't be loaded."

// --- One meeting's panel -------------------------------------------------------------------------

export const CLIENT_MEETING = 'Client meeting'
/** While its pre-read is being written. */
export const DRAFTING = 'Drafting'
export const LOADING_MEETING = 'Loading the meeting.'
export const MEETING_FAILED = "The meeting couldn't be loaded."
export const MEETING_GONE_TITLE = "This meeting isn't here."
export const MEETING_GONE_WORDS =
  'It may have been deleted in HubSpot, or moved to another day. Look for it on the calendar.'
/** The page whose tick a client meeting needs, for "You don't have access to Meetings." */
export const MEETINGS_PAGE = 'Meetings'
