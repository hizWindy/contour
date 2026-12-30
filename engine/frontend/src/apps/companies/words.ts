/** Words and small helpers the Companies page shares (PLAN-V10). */
import { formatNumber, pluralise } from '@/lib/format'

export const WAITING_FOR_PEOPLE = 'Waiting for HubSpot access to contacts and calls.'

// Call prep's quick look (PLAN-V18 T3-7, and "Words for when things go wrong", call prep).

export const QUICK_LOOK = 'Quick look'
export const QUICK_LOOK_LOADING = 'Loading the quick facts.'
export const COMPANY_INFO = 'Company info'
export const NO_OWNER = 'No owner'
export const NO_STAFF = 'Not on record'
export const NO_LEASE = 'None on record'
export const NEXT_MEETING_NONE = 'None booked'
export const CALLING = 'Calling'
export const WHO_TO_CALL = 'Who are you calling?'
export const COLD_CALL = 'Cold call (switchboard)'
export const FACTS_FAILED =
  "The facts couldn't be read from our HubSpot copy. Try again in a moment."
/** The button under `FACTS_FAILED`: it asks for the facts again. */
export const TRY_AGAIN = 'Try again'
export const NO_PEOPLE =
  'No people on record in HubSpot for this company. The script asks the switchboard for whoever looks after the office.'
export const PREP_OFF =
  'Call scripts are switched off. The facts from HubSpot still show. An admin can switch them on.'

/**
 * Why call prep made no web check, on a tile and in full. On live it is HubSpot's names, which
 * may not go to Claude yet. On the demo site nothing reaches Claude at all, so the line says that
 * instead of a "yet" that never comes (PLAN-V39 T4-3). Words TBC.
 */
export const NO_WEB_CHECK = {
  live: {
    short: "Names don't go to Claude yet.",
    full: "Names don't go to Claude yet, so there is no web check.",
  },
  demo: { short: 'Not part of the demo.', full: "A web check isn't part of the demo." },
} as const

/** The words for this site: the demo's where the server said this is the demo. */
export function noWebCheck(demo: boolean): { short: string; full: string } {
  return demo ? NO_WEB_CHECK.demo : NO_WEB_CHECK.live
}

// One company search (PLAN-V36 T4-3, choice 16): "Search companies" at the top of the list, and
// "Prep a call" as a header button that opens "Who are you calling?" in a dialog. The plan's own
// words, but for the search's full name, the hint's close button and the dialog's line (TBC).

export const SEARCH_COMPANIES = 'Search companies'
export const SEARCH_COMPANIES_LABEL = 'Search companies by name, website or industry'
export const PREP_A_CALL = 'Prep a call'
export const PREP_DIALOG_LINE = 'Type a person or a company, then pick one to prep the call.'
export const PREP_MOVED = 'Prep a call moved here'
export const HIDE_HINT = 'Hide this hint'

/** 'No company matches "Jo Sample".' */
export function noCompanyMatches(typed: string): string {
  return `No company matches "${typed}".`
}

/** "Prep a call with Jo Sample?": the offer under it, when the search matches a person. */
export function prepCallWithQuestion(name: string): string {
  return `Prep a call with ${name}?`
}

/** The offer's button. */
export function prepCallWith(name: string): string {
  return `Prep a call with ${name}`
}

// Today's first line (PLAN-V35 T5-3): on Today's First calls tile, and in call prep.

export const TODAYS_FIRST_LINE = "Today's first line"
/** Call prep's part for a first call our own rules picked: it has no line to say. */
export const FIRST_CALL_TODAY = 'One of your first calls today'
export const WHY_TODAY = 'Why today'

/**
 * A prep written before the company's fresh research report (PLAN-V29 T3-4). With Research again
 * there to press, it says what pressing it does (TBC).
 */
export function beforeReportWords(canResearch: boolean): string {
  return canResearch
    ? 'Written before the research report. Research again to use it.'
    : 'Written before the research report.'
}

// Call notes around the app (PLAN-V17 T3-7): the menu's count, Home's quick buttons, Ctrl+K.

export const LOG_A_CALL = 'Log a call'
export const CALLS_TO_CONFIRM = 'Calls to confirm'
/** Ctrl+K's entry for the pre-meeting form (PLAN-V17 T3-11): it opens Meetings, upcoming. */
export const PRE_READ_FOR_A_MEETING = 'Pre-read for a meeting'

/** "7 calls to confirm", "1 call to confirm". */
export function toConfirmWords(count: number): string {
  return `${pluralise(count, 'call')} to confirm`
}

/** The words after the count: "calls to confirm", or "call to confirm" for 1. */
export function toConfirmTail(count: number): string {
  return count === 1 ? 'call to confirm' : 'calls to confirm'
}

/** The words after the count: "need a look", or "needs a look" for 1. */
export function needsLookTail(count: number): string {
  return count === 1 ? 'needs a look' : 'need a look'
}

/** "2 need a look", "1 needs a look". */
export function needsLookWords(count: number): string {
  return `${formatNumber(count)} ${needsLookTail(count)}`
}

// The company picker (`company-search.tsx`): Log call on Call logs, New pre-read on Meetings.

export const FIND_COMPANY = 'Find a company'
export const TYPE_TWO = 'Type 2 letters or more.'
export const NO_MATCH = 'No company matches.'
export const LOOKING = 'Looking.'

/** "Logistics · Perth · 300 staff", from what is known. */
export function companyPlace(company: {
  industry: string | null
  city: string | null
  staff: number | null
}): string {
  return [
    company.industry,
    company.city,
    company.staff === null ? null : `${formatNumber(company.staff)} staff`,
  ]
    .filter(Boolean)
    .join(' · ')
}

// A company's record, the work first (PLAN-V40 Part 4). "Activity", "Show all" and "Not on record
// yet: …" are the plan's words; the rest is the lane's first draft (TBC at the look).

export const PEOPLE = 'People'
export const NO_PEOPLE_ON_RECORD = 'No people on record in HubSpot.'
export const ACTIVITY = 'Activity'
/**
 * Activity with no row. It doesn't name HubSpot (PLAN-V40 T4-5): the same line shows for a lead
 * that isn't in HubSpot, while meetings aren't read yet and while pre-meeting forms are off, so
 * "none on record in HubSpot" could be untrue.
 */
export const NO_ACTIVITY = 'No calls or meetings to show yet.'
export const CALL = 'Call'
export const MEETING = 'Meeting'
/**
 * Under the whole Activity list, when the company has more calls or meetings than the newest 20
 * of each the record carries (PLAN-V40 T4-5). Both come from HubSpot, so the older ones are there.
 */
export const OLDER_IN_HUBSPOT = 'Older calls and meetings are in HubSpot.'
export const OPEN_COMPANY_IN_HUBSPOT = 'Open the company in HubSpot'
/** After "Open deal" in the Deal box's link, for a screen reader: where the link goes. */
export const TO_ITS_DEALS = 'Go to its deals'
export const SHOW_ALL = 'Show all'
export const SHOW_LESS = 'Show less'
export const MORE = 'More'
export const LESS = 'Less'
export const LEASE_END = 'Lease end'

/**
 * The one quiet line for what a company's record doesn't hold yet (choice 22): "Not on record yet:
 * growth, deals, news and research, connections."
 */
export function notOnRecord(parts: readonly string[]): string {
  return `Not on record yet: ${parts.join(', ')}.`
}

// A new sign (PLAN-V36 choice 9): fresh news on a HubSpot company a Find new leads run left out.
// "New sign" is the plan's word; the rest is the lane's first draft (TBC).

export const NEW_SIGN = 'New sign'
export const NEW_SIGN_HINT =
  'Fresh news on a HubSpot company the Lead Finder left out. The company shows the news.'
export const NEW_SIGN_EMPTY = 'No company has a new sign.'
export const NEW_SIGN_EMPTY_WHY =
  'A company gets one when the Lead Finder finds fresh news on it and leaves it out, because it is already in HubSpot.'
