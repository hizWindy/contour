/**
 * Today's words (PLAN-V22 T2-2, choices 6 to 9, and "Words for when things go wrong"; PLAN-V33
 * Part 4's tiles at the end): plain, sentence case, no em dash, and no setting or file name (the
 * screen-words test reads them). Each problem says what happened, what still works, and the one
 * thing to do. The server's own sentence about the tasks (`tasks_sentence`) shows as it comes. The
 * wording is Al-khair's to change.
 */
import type { TodayTask } from '@/api/types'
import { formatNumber, pluralise } from '@/lib/format'

/** A meeting's day, in Home's "Needs you today", Next up's "Then:" and over Your day's tomorrow. */
export const TODAY_LABEL = 'Today'
export const TOMORROW_LABEL = 'Tomorrow'

/** A task's kind, for a screen reader: its icon says it for the eye. */
export const KIND_WORDS: Readonly<Record<TodayTask['kind'], string>> = {
  call: 'Call',
  email: 'Email',
  todo: 'To-do',
}

// --- Empty --------------------------------------------------------------------------------------

/** How to speak on a clear day (T2-2; PLAN-V33 choice 27). */
export const NOTHING_DUE_NEXT = 'Press V to log a call or add a task.'
/** On a touch screen there is no V (TBC). */
export const NOTHING_DUE_NEXT_TOUCH = 'Tap Speak to log a call or add a task.'
/** Someone with no HubSpot user has no tasks of their own (PLAN-V23 choice 16). */
export const NOTHING_DUE_CALL = 'Press V to log a call.'
export const NOTHING_DUE_CALL_TOUCH = 'Tap Speak to log a call.'

// --- Buttons --------------------------------------------------------------------------------------

export const DONE = 'Done'
export const UNDO = 'Undo'
export const OPEN = 'Open'
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'
export const NEW_TAB = '(opens in a new tab)'
export const DRAFT_PRE_READ = 'Draft the pre-read'
/** Next up's Not now (PLAN-V33 choice 22). */
export const NOT_NOW = 'Not now'
export const SPEAK = 'Speak'
/** Sync's description: what it reads. */
export const SYNC_TASKS_NOTE = 'Reads your HubSpot tasks now.'
export const TRY_AGAIN = 'Try again'

// --- Lines -------------------------------------------------------------------------------------------

/** "Overdue, due Mon 17 Nov", "Due today", "Due Thu 20 Nov". */
export function dueWords(task: Pick<TodayTask, 'group'>, day: string): string {
  if (task.group === 'overdue') return `Overdue, due ${day}`
  if (task.group === 'today') return 'Due today'
  return `Due ${day}`
}

/** Who sent me a pre-read: "Sent by Sam Sample". */
export function sentByWords(name: string): string {
  return `Sent by ${name}`
}

// --- Done and Undo (choice 7: at once, with Undo) ---------------------------------------------------

/** The toast after a Done: what was ticked. */
export function doneWords(subject: string): string {
  return `Ticked done in HubSpot: ${subject}`
}

export const OPEN_AGAIN = 'The task is open again in HubSpot.'

/** A Done that didn't go: the task is back on the list, and says why. */
export const STILL_OPEN = 'The task is still open'
/** An Undo that didn't go. */
export const STILL_DONE = 'The task is still done in HubSpot'

/** HubSpot can't be changed from Contour for now (409 `hubspot_writing_off`), for a task. */
export const TASK_WRITING_OFF = 'Changing HubSpot from Contour is off for now. Tick it in HubSpot.'

/** The account isn't linked to a HubSpot user (409 `no_hubspot_link`). */
export function noLinkWords(admin: string): string {
  return `Your account isn't linked to HubSpot yet. Ask ${admin} to link it.`
}

/** Another rep's task (403 `not_your_task`). */
export const NOT_YOUR_TASK = "That task isn't yours in HubSpot, so it wasn't changed."

/** The task is gone from HubSpot (404 `task_not_found`). */
export const TASK_GONE = "That task isn't in HubSpot any more. Today is read again."

// --- Loading and failing ---------------------------------------------------------------------------

export const LOADING_TODAY = 'Loading your day.'
export const TODAY_FAILED = "Today couldn't be loaded."

// --- Home's Assistant card (T2-3, choice 5) -----------------------------------------------------------

export const OPEN_TODAY = 'Open Today'

/** "3 tasks due, 1 overdue", "1 task due today", "No tasks due today". */
export function tasksDueWords(due: number, overdue: number): string {
  if (due === 0) return 'No tasks due today'
  const tasks = pluralise(due, 'task')
  return overdue > 0 ? `${tasks} due, ${String(overdue)} overdue` : `${tasks} due today`
}

/** "2 meetings today", "No meetings today". */
export function meetingsTodayWords(count: number): string {
  return count === 0 ? 'No meetings today' : `${pluralise(count, 'meeting')} today`
}

/** "4 calls to confirm", "No calls to confirm". */
export function callsWaitingWords(count: number): string {
  return count === 0 ? 'No calls to confirm' : `${pluralise(count, 'call')} to confirm`
}

/** Home's line while a weekly report waits to be checked and sent (PLAN-V35 T5-2, the plan's words). */
export const WEEKLY_REPORT_READY = 'Your weekly report is ready to check'

/** "2 need a look", "1 needs a look". */
export function needLookWords(count: number): string {
  return `${String(count)} ${count === 1 ? 'needs' : 'need'} a look`
}

/** On a laptop: "Press V to speak", with V as a key. On a touch screen, the Speak button. */
export const PRESS = 'Press'
export const TO_SPEAK = 'to speak, on any page.'
export const LOADING_COUNTS = "Loading today's counts."
export const COUNTS_FAILED = "Today's counts couldn't be loaded right now."

// --- Home's "Needs you today" (PLAN-V31 T3-2, choice 25) ------------------------------------------
// Its title and its link are in the first visit (`../words.ts`); these load with its rows.

/** Nothing in the top of Today, in the serif voice. */
export const NOTHING_NEEDS_YOU = 'Nothing needs you today.'
/** Its rows couldn't be read: the link to Today still works. */
export const NEEDS_YOU_FAILED = "What needs you today couldn't be loaded right now."
/** A pre-read sent to me, as a row's line. */
export const PRE_READ_FOR_YOU = 'Pre-read for you'

// --- Today as a bento (PLAN-V33 Part 4, choices 21 to 28, "Words on screen") -----------------------
// The plan's words, exactly, apart from the money (DESIGN.md "Money reads one way": A$250,000, as
// the task's panel and Reporting write it). Words the plan doesn't give are marked TBC.

/** The tiles' titles, in their order on a laptop (choice 21). Tasks keeps the menu's name. */
export const NEXT_UP = 'Next up'
export const THEN = 'Then:'
export const YOUR_DAY = 'Your day'
export const WAITING_ON_YOU = 'Waiting on you'
export const MY_WEEK = 'My week'
export const SEE_ALL = 'See all'

/** Next up's main buttons, by kind (choice 22). */
export const OPEN_THE_PRE_READ = 'Open the pre-read'
export const OPEN_THE_DEAL = 'Open the deal'
/** The calls to confirm: Call logs' tab, as the phone Home's sheet says it (choice 32). */
export const CONFIRM = 'Confirm'
/** A task that can't take Log a call (no company, or calls can't be logged): its panel (TBC). */
export const OPEN_THE_TASK = 'Open the task'

/** Your day's "now" line. */
export const NOW = 'Now'
/**
 * Your day with no meeting today (PLAN-V41 choice 8), as `noMeetingsLine` in `context.ts` picks
 * them: one line, with the next client meeting up to 14 days ahead. This one alone while we don't
 * know which meetings are mine.
 */
export const NO_MEETINGS_TODAY = 'No meetings today.'
export const NO_MEETINGS_AHEAD = 'No meetings today, and none in the next 2 weeks.'
/** "No meetings today. Next: Tue 12 Jan, 10:00 am, Northwind." */
export function nextMeetingWords(day: string, time: string, company: string): string {
  const name = company.trim()
  // A name that ends with a full stop ("Sample & Co.") doesn't get a second one.
  return `${NO_MEETINGS_TODAY} Next: ${day}, ${time}, ${name}${name.endsWith('.') ? '' : '.'}`
}
/** The next meeting's day when it is tomorrow's, in that line (TBC). */
export const NEXT_TOMORROW = 'tomorrow'

/** "Tomorrow: 2 more": tomorrow's meetings, folded under three or more of today's. */
export function tomorrowMoreWords(count: number): string {
  return `Tomorrow: ${String(count)} more`
}
/** "Tomorrow: 2 meetings": the same fold on a day with no meetings (TBC). */
export function tomorrowMeetingsWords(count: number): string {
  return `Tomorrow: ${pluralise(count, 'meeting')}`
}

/** A meeting's pre-read: its dot and its words, always together (choice 21). */
export type PreReadState = 'ready' | 'drafting' | 'not_started'
export const PRE_READ_DOTS: Readonly<Record<PreReadState, string>> = {
  ready: '●',
  // Being written (TBC: the plan names ready and not started only).
  drafting: '◐',
  not_started: '○',
}
export const PRE_READ_STATES: Readonly<Record<PreReadState, string>> = {
  ready: 'Pre-read ready',
  drafting: 'Pre-read being written',
  not_started: 'Pre-read not started',
}

/** Who is coming: two names, then how many more (TBC). "Jo Sample, Sam Sample and 2 more". */
export function attendeesWords(names: readonly string[], shown = 2): string {
  if (names.length <= shown + 1) return andList(names)
  return `${names.slice(0, shown).join(', ')} and ${String(names.length - shown)} more`
}
/** For a screen reader, before the names. */
export const WHO_IS_COMING = 'Who is coming:'

/** "5 today": the tasks overdue or due today, in the Tasks tile, after the number (shown big). */
export const TODAY_TAIL = 'today'
/** "2 overdue", in Ochre with its clock. */
export function overdueWords(count: number): string {
  return `${String(count)} overdue`
}
export const NO_TASKS_TODAY = 'No tasks due today.'

/**
 * Waiting on you's lines (choice 21): "3 calls to confirm", "2 deal steps", "1 pre-read for you".
 * The number shows big, so each has its words after the number on their own (`...Tail`).
 */
export function callsToConfirmTail(count: number): string {
  return count === 1 ? 'call to confirm' : 'calls to confirm'
}
export function callsNeedLookTail(count: number): string {
  return count === 1 ? 'call needs a look' : 'calls need a look'
}
export function dealStepsTail(count: number): string {
  return count === 1 ? 'deal step' : 'deal steps'
}
export function preReadsForYouTail(count: number): string {
  return count === 1 ? 'pre-read for you' : 'pre-reads for you'
}
export function callsToConfirmWords(count: number): string {
  return `${String(count)} ${callsToConfirmTail(count)}`
}
export const NOTHING_WAITING = 'Nothing waiting on you.'
/** After "Show all 8", for a screen reader. */
export const THINGS_WAITING = 'things waiting on you'

/**
 * My week (choice 24): "12 of 14 calls this week", and with no target "12 calls this week". Each
 * starts with its number as digits only, which the tile shows big.
 */
export function callsWeekWords(calls: number, target: number | null): string {
  return target === null
    ? `${String(calls)} ${calls === 1 ? 'call' : 'calls'} this week`
    : `${String(calls)} of ${String(target)} calls this week`
}
/** "2 of 4 first meetings this month", and with no target "2 first meetings this month". */
export function firstMeetingsWords(count: number, target: number | null): string {
  return target === null
    ? `${String(count)} ${count === 1 ? 'first meeting' : 'first meetings'} this month`
    : `${String(count)} of ${String(target)} first meetings this month`
}
/** "3 tasks done today". */
export function tasksDoneWords(count: number): string {
  return `${String(count)} ${count === 1 ? 'task' : 'tasks'} done today`
}

/** Since yesterday (choice 23): each count's words. The line starts with the server's words. */
export function newLeadsWords(count: number): string {
  return pluralise(count, 'new lead')
}
/** One deal that moved: "Northwind moved to Proposal". */
export function dealMovedWords(company: string, stage: string | null): string {
  // A stage HubSpot didn't name (TBC).
  return stage ? `${company} moved to ${stage}` : `${company} moved to a new stage`
}
/** More than one (TBC): "3 deals moved". */
export function dealsMovedWords(count: number): string {
  return `${pluralise(count, 'deal')} moved`
}
export function newsWords(count: number): string {
  return `${pluralise(count, 'company', 'companies')} in the news`
}
export function preReadsSentWords(count: number): string {
  return `${pluralise(count, 'pre-read')} sent to you`
}

/** "a, b and c". */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`
}

/** The greeting under Today's title: "Good morning, Jo." With no name (sign-in off), "Good morning." */
export function greetingLine(greeting: string, name: string): string {
  return name ? `${greeting}, ${name}.` : `${greeting}.`
}

/** Next up's context (choice 22): "Last contact 3 weeks ago: 'Send the floor plan.'" */
export function lastContactLine(ago: string, note: string | null): string {
  return note ? `Last contact ${ago}: '${note}'` : `Last contact ${ago}.`
}
/** When the last contact (an email, a meeting) is newer than the last call with a note (TBC). */
export function lastCallLine(ago: string, note: string): string {
  return `Last call ${ago}: '${note}'`
}
/** "A$250,000, Proposal", "A$250,000" or "Proposal". */
export function dealLine(amount: string | null, stage: string | null): string | null {
  const parts = [amount, stage].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(', ') : null
}

/** What an item of Next up is, over its big words. */
export const MEETING_NOW = 'Meeting now'
export function meetingAtWords(time: string): string {
  return `Meeting at ${time}`
}

// --- Another project's item (PLAN-V35 T1-4, choice 7) --------------------------------------------
// Its title, line and button word come from the project, as they are. These are the words around
// them (TBC at the look).

/**
 * An item's title, with its number first when it stands for more than one thing: "4 Claims to
 * approve". One thing says its title alone. A title that already says its number, as Finance's do
 * ("4 claims to approve", "Card statement: 37 lines to code, due Tue"), isn't given it twice.
 */
export function itemTitleWords(title: string, count: number | null): string {
  const first = itemCountFirst(title, count)
  return first === null ? title : `${formatNumber(first)} ${title}`
}

/**
 * The number to say in front of an item's title, or null for the title alone: one thing, or a
 * title that already says the number. A row of Waiting on you draws it bigger (`waiting.tsx`), by
 * this same rule, so no place says "3 3 claims to approve".
 */
export function itemCountFirst(title: string, count: number | null): number | null {
  if (count === null || count <= 1) return null
  const saysIt = new RegExp(`(^|[^\\d,])${formatNumber(count)}([^\\d,]|$)`).test(title)
  return saysIt ? null : count
}

/**
 * When an item is due, over Next up's big words and in a row's line: "Due today, 4:00 pm", "Due
 * Thu 10 Dec", and once the time has passed "Overdue, due today, 9:00 am", as a task says it.
 * `day` is the due day in words ("Thu 10 Dec"), or null for today.
 */
export function itemDueWords(day: string | null, time: string, late: boolean): string {
  const when = day === null ? `today, ${time}` : day
  return late ? `Overdue, due ${when}` : `Due ${when}`
}

/** Next up's Not now (choice 22): the toast, with Undo (TBC). */
export function putOffWords(title: string): string {
  return `Moved to the end of today's list: ${title}`
}

// --- First calls (PLAN-V35 T5-3, choice 34; the plan's words) ---------------------------------

export const FIRST_CALLS = 'First calls'
/** A first call's button: the company's call prep, as Companies names it. */
export const PREP_A_CALL = 'Prep a call'
/** What a screen reader hears before code's own reasons under a call. */
export const WHAT_WE_FOUND = 'What Contour found'

/** Where a first call's reasons are from, as a tag. */
export const FIRST_CALL_KIND_WORDS = {
  late_task: 'Late task',
  deal: 'Deal',
  account_pick: 'Worth a call',
  new_lead: 'New lead',
} as const

/** "Picked today at 6:50 am." */
export function pickedAtWords(time: string): string {
  return `Picked today at ${time}.`
}

/** A day with nothing in Next up's list, but something later (TBC). */
export const NOTHING_RIGHT_NOW = 'Nothing needs you right now.'

// --- The phone Home's "Needs you today" (PLAN-V33 T5-2, choices 31 and 32) ------------------------
// Its sheet's button for the calls to confirm is Next up's `CONFIRM`, above: one word for both.

/** The sheet's one button for an Off track deal step: the deal, where its next step is set. */
export const ADD_A_STEP = 'Add a step'
