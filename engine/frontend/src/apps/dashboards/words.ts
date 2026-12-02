/**
 * The Dashboards tab's words on screen (PLAN-V30 "Words on screen"): plain words, sentence case, no
 * em dash. The shared pieces have their own (`components/dashboards/words.ts`), and the server
 * writes every number's sentence (the answer, the change, a row's line). The wording is TBC at
 * Al-khair's look.
 *
 * This file is in the first visit (the menu reads the tab's name), so it holds words only.
 */
import { formatDateTime, formatTime, melbourneDate } from '@/lib/format'

export const DASHBOARDS_NAME = 'Dashboards'
export const DASHBOARDS_DESCRIPTION =
  "Each dashboard answers one question about the team, with today's answer, the numbers behind it and who to call next."
export const DASHBOARDS_PURPOSE = "Today's answer to each team question, and what to do next."
/**
 * More words Ctrl+K finds the tab by. Not "pipeline" or "deals": those find the Deals tab, and Enter
 * takes the first project that matches at all (`shell/command-order.ts`).
 */
export const DASHBOARDS_KEYWORDS = ['kpi', 'targets', 'bd', 'first meetings', 'funnel', 'numbers']

/** What a screen reader hears while a dashboard is counted. */
export const LOADING = 'Counting the dashboard.'

// --- The page's other states ----------------------------------------------------------------------

export const NOT_BUILT_TITLE = "This dashboard isn't built yet"
export const NOT_BUILT_DETAIL = 'Go back to Dashboards to pick one that is.'
export const GO_TO_DASHBOARDS = 'Go to Dashboards'
export const NONE_TITLE = 'No dashboards to show you yet'

export function noneDetail(asker: string): string {
  return `The ones you have a tick for are still being built. Ask ${asker} if you need another.`
}

export const NO_ACCESS_TITLE = 'Not open to you'
export const SHOW_WHOLE_TEAM = 'Show the whole team'
export const LIST_FAILED = "The list of dashboards couldn't be loaded."
export const DASHBOARD_FAILED = "The dashboard couldn't be loaded."

/** When the numbers were counted: "Counted at 7:02 am.", or with the day when it wasn't today. */
export function countedWords(at: string, now: Date = new Date()): string {
  return melbourneDate(at) === melbourneDate(now)
    ? `Counted at ${formatTime(at)}.`
    : `Counted on ${formatDateTime(at)}.`
}

// --- The funnel and the list under it ---------------------------------------------------------------

/** Who stopped at each of the BD funnel's steps, as the list under it is titled. */
const STOPPED_AT: Readonly<Record<string, string>> = {
  new: 'Not called yet',
  called: 'Called, no meeting yet',
  meeting: 'Meeting booked, no pre-read yet',
  pre_read: 'Pre-read sent, no deal yet',
  deal: 'Deal opened',
}

/** The list's title for a step: "Called, no meeting yet", or "Stopped at Called". */
export function stoppedTitle(key: string, label: string): string {
  return Object.hasOwn(STOPPED_AT, key) ? (STOPPED_AT[key] ?? label) : `Stopped at ${label}`
}

export const NOBODY_STOPPED = 'Nobody stopped at this step.'
export const LAST_STEP = 'This is the last step: these leads have a deal.'
export const NO_NEW_LEADS = 'No new leads in the last 30 days.'

/** Only the first rows of a long list come: "The 25 most urgent of 40." */
export function firstOf(shown: number, total: number): string {
  return `The ${shown.toString()} most urgent of ${total.toString()}.`
}

/** What a screen reader hears as a step is picked: "24 leads stopped at Called." */
export function pickedWords(total: number, label: string): string {
  return `${total.toString()} ${total === 1 ? 'lead' : 'leads'} stopped at ${label}.`
}

/** "Do next", grouped by why each row is there, in the server's order. */
const KIND_TITLES: Readonly<Record<string, string>> = {
  pre_read: 'Pre-reads to draft',
  follow_up: 'Waiting for a follow-up',
  open_deal: 'Met, no deal yet',
  call: 'Not called yet',
  meeting: 'Meetings coming',
}

export function kindTitle(kind: string): string {
  return Object.hasOwn(KIND_TITLES, kind) ? (KIND_TITLES[kind] ?? 'Others') : 'Others'
}

// --- The side chart ------------------------------------------------------------------------------

export const THIS_WEEK = 'This week'
export const EARLIER_WEEKS = 'Earlier weeks'

/** A chart that lists the first 25 bars: "The 3 with the fewest aren't shown." */
export function moreBars(more: number): string {
  return more === 1
    ? "The 1 with the fewest isn't shown."
    : `The ${more.toString()} with the fewest aren't shown.`
}

// --- The star --------------------------------------------------------------------------------------

/** After a star: "BD pipeline opens first." */
export function opensFirstWords(title: string): string {
  return `${title} opens first.`
}

export const UNDO = 'Undo'

// --- Drafts ----------------------------------------------------------------------------------------

/** "Draft all" for follow-ups, as it starts: the Assistant's cards take turns. */
export function followUpsStart(count: number): string {
  return `${count.toString()} follow-ups to check, one card at a time. Close a card to stop.`
}

/** "Draft all" for follow-ups, stopped before the end: the rest stay on the list, each with its button. */
export function followUpsStopped(at: number, total: number): string {
  return `Stopped at follow-up ${at.toString()} of ${total.toString()}. The rest are still on the list.`
}

/** "Draft all" for pre-reads: they draft on the server, and wait on Meetings to be checked. */
export function preReadsOnMeetings(count: number): string {
  return count === 1
    ? '1 pre-read is drafting or ready on Meetings. Check it, then send it.'
    : `${count.toString()} pre-reads are drafting or ready on Meetings. Check each one, then send it.`
}

export function preReadsFailed(count: number): string {
  return count === 1
    ? "1 pre-read couldn't start."
    : `${count.toString()} pre-reads couldn't start.`
}

export const OPEN_MEETINGS = 'Open Meetings'
