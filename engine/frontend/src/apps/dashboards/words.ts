/**
 * The Reporting tab's words on screen (PLAN-V30 "Words on screen"): plain words, sentence case, no
 * em dash. The shared pieces have their own (`components/dashboards/words.ts`), and the server
 * writes every number's sentence (the answer, the change, a row's line). The wording is TBC at
 * Al-khair's look.
 *
 * The page's own words, loaded with the page. The tab's name and the menu's words are in
 * `names.ts`, which the first visit holds.
 */
import { JUMP_NOW } from '@/apps/research/account-words'
import { formatDateTime, formatTime, melbourneDate, pluralise } from '@/lib/format'

/** What a screen reader hears while a report is counted. */
export const LOADING = 'Counting the report.'

// --- The page's other states ----------------------------------------------------------------------

export const NOT_BUILT_TITLE = "This report isn't built yet"
export const NOT_BUILT_DETAIL = 'Go back to Reporting to pick one that is.'
export const GO_TO_REPORTING = 'Go to Reporting'
export const NONE_TITLE = 'No reports to show you yet'

export function noneDetail(asker: string): string {
  return `The ones you have a tick for are still being built. Ask ${asker} if you need another.`
}

export const NO_ACCESS_TITLE = 'Not open to you'
export const SHOW_WHOLE_TEAM = 'Show the whole team'
export const LIST_FAILED = "The list of reports couldn't be loaded."
export const DASHBOARD_FAILED = "The report couldn't be loaded."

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

/** The same, for a list newest first, like the deals won: "The 25 newest of 40." */
export function newestOf(shown: number, total: number): string {
  return `The ${shown.toString()} newest of ${total.toString()}.`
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
  met: 'Met, deal opened',
  // The Sales pipeline's deals.
  late_deal: 'Close date passed',
  quiet_deal: 'Gone quiet',
  proposal: 'Proposal asked for',
  deal_follow_up: 'Proposals to follow up',
  won_deal: 'Won lately',
  deal: 'Open deals',
  // The Ops report's jobs (PLAN-V35 T4-4).
  handover_due: 'Handovers this week',
  late_job: 'Late jobs',
  variation_waiting: 'Variations waiting',
  // The Claims report's rows (PLAN-V35 T2-5): each opens its claim in Finance.
  claim: 'Claims to approve',
  // The Card coding report's rows (PLAN-V35 T3-5): each opens its month in Finance.
  card_month: 'Months to close',
  // The Strategy meeting report's rows (PLAN-V38 T7-1): each opens its project or the Actions.
  slipped_project: 'Dates slipped',
  late_action: 'Late actions',
  // The Overview's big move (choice 15), in Today's and My accounts' words.
  big_move: JUMP_NOW,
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

/** A bar's click list, as the list under it is titled: a rep's, or a week's (to its last day). */
export function barTitle(label: string, weekly: boolean): string {
  return weekly ? `First meetings in the week to ${label}` : `${label}'s first meetings`
}

export function noBarMeetings(weekly: boolean): string {
  return weekly ? 'No first meetings that week.' : 'No first meetings in the last 30 days.'
}

/** What a screen reader hears as a bar is picked: "3 first meetings for Jo Sample." */
export function barPickedWords(total: number, label: string, weekly: boolean): string {
  const count = `${total.toString()} first ${total === 1 ? 'meeting' : 'meetings'}`
  return weekly ? `${count} in the week to ${label}.` : `${count} for ${label}.`
}

// --- The Sales pipeline ----------------------------------------------------------------------------

/** The pace chart: the money won so far, against the target's pace, then the forecast. */
export const WON_SO_FAR = 'Won so far'
export const WON = 'won'
export const FORECAST = 'Forecast'
export const TODAY = 'Today'

/** The pace chart's words for a screen reader, with the numbers as the chart writes them. */
export function paceWords(parts: {
  won: string
  today: string
  day: number
  days: number
  pace: string | null
  target: string | null
  forecast: string
  end: string
}): string {
  const said = [
    `${parts.won} won by ${parts.today}, day ${parts.day.toString()} of ${parts.days.toString()}.`,
  ]
  if (parts.pace !== null) said.push(`Where we should be today: ${parts.pace}.`)
  if (parts.target !== null) said.push(`Target ${parts.target} by ${parts.end}.`)
  said.push(`Forecast ${parts.forecast} by ${parts.end}.`)
  return said.join(' ')
}

/** A day the pointer is on: "12 Nov: A$450K won. Where we should be: A$700K." */
export function paceDayWords(day: string, won: string, pace: string | null): string {
  return pace === null ? `${day}: ${won} won.` : `${day}: ${won} won. Where we should be: ${pace}.`
}

/** The deals won, as the picked chart lists them. */
export const WON_TITLE = 'Won this quarter'
export const NO_WON = 'No deals won yet this quarter.'

/** The pace chart, as a button that lists the deals won: "Deals won this quarter: 12." */
export function wonDealsWords(total: number): string {
  return `Deals won this quarter: ${total.toString()}.`
}

/** What a screen reader hears as the chart is picked: "12 deals won this quarter." */
export function wonPickedWords(total: number): string {
  return `${total.toString()} ${total === 1 ? 'deal' : 'deals'} won this quarter.`
}

/** The stages chart's key: the outline and its solid part. */
export const STAGE_OPEN = 'Open deals'
export const STAGE_COUNTS = 'Counts in the forecast'

/** Under a stage's bar: "3 deals, 1 gone quiet." */
export function stageDetail(deals: number, quiet: number): string {
  if (deals === 0) return 'No open deals.'
  const count = `${deals.toString()} ${deals === 1 ? 'deal' : 'deals'}`
  return quiet > 0 ? `${count}, ${quiet.toString()} gone quiet.` : `${count}.`
}

export const NO_STAGE_DEALS = 'No open deals at these stages.'

/** What a screen reader hears as a stage is picked: "3 open deals at Proposal." */
export function stagePickedWords(total: number, label: string): string {
  return `${total.toString()} open ${total === 1 ? 'deal' : 'deals'} at ${label}.`
}

/** The HubSpot stages in a group: "HubSpot stages: Proposal Submitted (3)." */
export function stagesWords(stages: readonly { name: string; deals: number }[]): string | null {
  if (stages.length === 0) return null
  const each = stages.map((stage) => `${stage.name} (${stage.deals.toString()})`)
  return `HubSpot ${stages.length === 1 ? 'stage' : 'stages'}: ${each.join(', ')}.`
}

/** The drafts a deal's buttons start, in the server's words for the same reminders. */
export function nudgeWith(name: string): string {
  return `Nudge ${name}`
}

export function proposalTo(name: string): string {
  return `Send the proposal to ${name}`
}

// --- The Overview (numbers only since PLAN-V31 T3-3: its "Needs you today" is on Home) -----------

/** A card's link to its dashboard: "Open BD pipeline". */
export function openModuleWords(title: string): string {
  return `Open ${title}`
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

// --- Quick actions (PLAN-V31 choice 29): one main and at most two others ------------------------

/** Names the row of quick actions for a screen reader. */
export const QUICK_ACTIONS = 'Quick actions'
export const CALL_NEXT_LEAD = 'Call the next lead'
export const DRAFT_ALL_FOLLOW_UPS = 'Draft all follow-ups'
export const NUDGE_QUIET_DEALS = 'Nudge quiet deals'
export const FIX_CLOSE_DATES = 'Fix close dates'

/** What "Call the next lead" opens: a tooltip, and words a screen reader hears after its name. */
export function nextLeadNote(name: string): string {
  return `Opens call prep for ${name}, the lead waiting longest for a follow-up.`
}

/** What "Draft all follow-ups" drafts. */
export function followUpsNote(count: number): string {
  return `Drafts ${pluralise(count, 'follow-up')} in the Assistant, one card at a time. Nothing is sent on its own.`
}

/** What "Nudge quiet deals" drafts. */
export function nudgesNote(count: number): string {
  return `Drafts a nudge for ${pluralise(count, 'quiet deal')} in the Assistant, one card at a time. Nothing is sent on its own.`
}

export const FIX_CLOSE_DATES_NOTE = 'Opens Deals, showing the deals whose close date has passed.'

// --- Nudges (PLAN-V31 choice 31) ------------------------------------------------------------------

/** The open loops, beside Do next's title: "3 follow-ups waiting". */
export function waitingWords(count: number): string {
  return `${pluralise(count, 'follow-up')} waiting`
}

/** "Nudge quiet deals", as it starts: the Assistant's cards take turns. */
export function nudgesStart(count: number): string {
  return `${count.toString()} nudges to check, one card at a time. Close a card to stop.`
}

/** A quick action's turns, stopped before the end. */
export function quickFollowUpsStopped(at: number, total: number): string {
  return `Stopped at follow-up ${at.toString()} of ${total.toString()}.`
}

export function nudgesStopped(at: number, total: number): string {
  return `Stopped at nudge ${at.toString()} of ${total.toString()}.`
}

/**
 * "Draft all" for pre-reads, before a click: AI drafts each one, as Meetings' "Draft it" says (a
 * tooltip, and words a screen reader hears after the button's name). The plan's "Draft all 4"
 * stays the button's name.
 */
export const PRE_READS_NOTE =
  "AI drafts each pre-read. You check each one on Meetings before it's sent."

/**
 * "Draft all" for pre-reads, after it: AI drafts the new ones on the server (`drafting`), and each
 * waits on Meetings with any drafted before (`ready`), to be checked and sent. "AI is drafting 4
 * pre-reads. Check each one on Meetings, then send it."
 */
export function preReadsOnMeetings(drafting: number, ready = 0): string {
  const check = drafting + ready === 1 ? 'Check it' : 'Check each one'
  if (drafting === 0) {
    const are = ready === 1 ? 'pre-read is' : 'pre-reads are'
    return `${ready.toString()} ${are} ready on Meetings. ${check}, then send it.`
  }
  const what = `AI is drafting ${pluralise(drafting, 'pre-read')}`
  const also =
    ready === 0 ? '' : `, and ${pluralise(ready, 'draft is', 'drafts are')} ready already`
  return `${what}${also}. ${check} on Meetings, then send it.`
}

export function preReadsFailed(count: number): string {
  return count === 1
    ? "1 pre-read couldn't start."
    : `${count.toString()} pre-reads couldn't start.`
}

export const OPEN_MEETINGS = 'Open Meetings'

// --- Home's Reporting card (PLAN-V31 T3-2, choice 25): these load with its lines -----------------

/** Its lines couldn't be read: "Open" still goes to the tab. */
export const REPORTING_FAILED = "How each report stands couldn't be loaded right now."

// --- The Ops report (PLAN-V35 T4-4) ---------------------------------------------------------------

/** Do next, when no job needs anyone this week. */
export const NO_JOBS_NEED_YOU = 'No job needs you this week.'

/** The progress chart lists the 25 jobs whose money is furthest ahead of the work. */
export function moreJobs(more: number): string {
  return more === 1 ? "1 more job isn't shown." : `${more.toString()} more jobs aren't shown.`
}

/** Under Do next's title: where a job's name goes. Without Ops, the names are plain words. */
export const JOBS_OPEN_IN_OPS = 'A name opens its job in Ops.'
export const JOBS_ARE_IN_OPS = 'Jobs open in Ops, for people who have it.'

// --- The Strategy meeting report (PLAN-V38 T7-1) -------------------------------------------------

export const NOTHING_SLIPPED = 'No date slipped and no action is late.'
export const OPENS_IN_STRATEGY = 'A name opens it in the Strategy meeting.'
export const IS_IN_STRATEGY = 'Key projects open in the Strategy meeting, for people who have it.'

/** The dates slipped chart lists the 25 that slipped most: "3 more projects aren't shown." */
export function moreSlipped(more: number): string {
  return more === 1
    ? "1 more project isn't shown."
    : `${more.toString()} more projects aren't shown.`
}

/** Hand over to Ops: the job was made from the deal, and it opens. */
export const JOB_ADDED = 'Job added to Ops'

/** Hand over to Ops, on a second click: the deal's job is already there, and it opens. */
export const DEAL_HAS_JOB = 'This deal already has a job'
// --- Claims (PLAN-V35 T2-5) ------------------------------------------------------------------------

/** Under a Claims card: the way to Finance's list with the filter the number counted. */
export const SEE_CLAIMS = 'See these claims'

/** A Claims bar's words: how many claims it counts. */
export function claimsCounted(count: number): string {
  return count === 1 ? '1 claim' : `${count.toLocaleString('en-AU')} claims`
}

/** The key's words for the bars that aren't lit, beside "Needs you" (the claims waiting too long). */
export const CLAIMS_NOT_LATE = 'Not late yet'

export const NO_CLAIMS_TO_APPROVE = 'No claims wait to be approved.'

/** Under Do next's title on Claims: nothing is drafted here, and nothing changes. */
export const CLAIMS_HINT = 'Each one opens in Finance. Nothing changes here.'

/** A card's link, for a screen reader: "See these claims: Money waiting". */
export function seeClaimsOf(name: string): string {
  return `${SEE_CLAIMS}: ${name}`
}

// --- Card coding (PLAN-V35 T3-5) -------------------------------------------------------------------

/** Under a bar of Card coding's "Spend by account": how many card lines it adds up. */
export function cardLinesCounted(count: number): string {
  return count === 1 ? '1 line' : `${count.toLocaleString('en-AU')} lines`
}

/** Under a Card coding card: the way to Finance's lines with the filter the number counted. */
export const SEE_LINES = 'See these lines'

/** A card's link, for a screen reader: "See these lines: Missing receipts". */
export function seeLinesOf(name: string): string {
  return `${SEE_LINES}: ${name}`
}

export const NO_CARD_MONTHS = 'No month waits to be closed.'

/** Under Do next's title on Card coding: nothing changes here. Without the tick, plain words. */
export const CARD_HINT = 'Each one opens in Finance. Nothing changes here.'
export const CARD_HINT_NO_TICK = 'Card lines are coded in Finance, by people who have Card coding.'
