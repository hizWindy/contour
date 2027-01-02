/**
 * The words of AI work (PLAN-V31 T2-1, choices 14 to 17), in one file, as the run's feed keeps its
 * own in `describeEvent`. Every line the "AI is working" piece says comes from here: the title,
 * the usual time, whether you can leave, the wait for Claude, and each task's steps.
 *
 * - **Five verbs:** Researching, Reviewing, Writing, Checking and Reading. AI work never says
 *   "Loading", which stays for plain data (choice 15). `AiVerb` holds a page to them.
 * - **The title follows the state,** with one rule for every verb: "Waiting to start reviewing
 *   Northwind's deal", "Reviewing Northwind's deal", "Finished reviewing Northwind's deal" and
 *   "Couldn't finish reviewing Northwind's deal".
 * - **The server sends a stage and its numbers;** a page turns the numbers into "what AI is doing
 *   now" with `doingCount` ("Reading 12 news items").
 *
 * Plain, sentence case and no em dash; the screen-words test reads them. The wording is
 * Al-khair's to change.
 */
import { serverWords } from '@/api/words'
import { formatDateTime, formatTime, melbourneDate, pluralise } from '@/lib/format'

/** What AI does, as a page says it (choice 15). Never "Loading". */
export const AI_VERBS = ['Researching', 'Reviewing', 'Writing', 'Checking', 'Reading'] as const
export type AiVerb = (typeof AI_VERBS)[number]

/**
 * Where the work stands. `waiting`: asked for, not started (often waiting for a place at Claude).
 * `working`: under way. `done`: finished. `failed`: stopped, with why.
 */
export const AI_WORK_STATES = ['waiting', 'working', 'done', 'failed'] as const
export type AiWorkState = (typeof AI_WORK_STATES)[number]

/** "reviewing Northwind's deal": the verb and the subject, inside a sentence. */
function doing(verb: AiVerb, subject: string): string {
  return [verb.toLowerCase(), subject.trim()].filter(Boolean).join(' ')
}

/** The top line, for each state: "Reviewing Northwind's deal". */
export function aiTitle(state: AiWorkState, verb: AiVerb, subject: string): string {
  switch (state) {
    case 'waiting':
      return `Waiting to start ${doing(verb, subject)}`
    case 'working':
      return [verb, subject.trim()].filter(Boolean).join(' ')
    case 'done':
      return `Finished ${doing(verb, subject)}`
    case 'failed':
      return `Couldn't finish ${doing(verb, subject)}`
  }
}

/** Names the list of steps for a screen reader: "How reviewing Northwind's deal is going". */
export function stepsLabel(verb: AiVerb, subject: string): string {
  return `How ${doing(verb, subject)} is going`
}

/**
 * "Usually about 20 seconds.", from the median time of past requests (choice 12). The server
 * sends none until it has 5 of them, and then nothing is said about time.
 */
export function usualTime(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return null
  }
  if (seconds < 10) return 'Usually a few seconds.'
  const fives = Math.round(seconds / 5) * 5
  if (fives < 60) return `Usually about ${String(fives)} seconds.`
  const minutes = Math.round(seconds / 60)
  return minutes <= 1 ? 'Usually about a minute.' : `Usually about ${String(minutes)} minutes.`
}

/** Said when the work carries on without the page (choice 14). */
export const CAN_LEAVE = "You can leave this page. We'll tell you when it's done."

/** "Waiting for Claude: 1 ahead of you." (PLAN-V26 T1-2), while it waits for a place. */
export function waitWords(ahead: number): string {
  return `Waiting for Claude: ${String(ahead)} ahead of you.`
}

/**
 * The one line a screen reader hears as work starts to wait: "Waiting to start reviewing
 * Northwind's deal, with 2 ahead of you."
 */
export function waitingLine(title: string, ahead: number | null): string {
  return ahead === null
    ? asSentence(title)
    : asSentence(`${title}, with ${String(ahead)} ahead of you`)
}

/** Why it stopped, when the server gave no words of its own. */
export const FAILED_FALLBACK = `${serverWords(null).title}. ${serverWords(null).detail}`

/** What AI is doing now, from a count the server sends: "Reading 12 news items". */
export function doingCount(verb: AiVerb, count: number, one: string, many?: string): string {
  return `${verb} ${pluralise(count, one, many)}`
}

/** Ends a line as a sentence, for the one line a screen reader hears. */
export function asSentence(text: string): string {
  const trimmed = text.trim()
  return trimmed === '' || /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

/** One kind of AI work: its verb, its steps in order, and how it names what it works on. */
export interface AiTask {
  verb: AiVerb
  /** The steps, in the order the server's `stage` counts them. */
  steps: readonly string[]
  /** What it works on, after the verb: "Northwind's deal". */
  subject: (name: string) => string
}

/**
 * Each task's verb and steps (choice 17). The server's `stage` counts the steps done, as call
 * prep's does. The pages wire them in T2-3, so the subjects are a first draft (**TBC**).
 */
export const AI_TASKS = {
  /** "Reviewing Northwind's deal". */
  deal_review: {
    verb: 'Reviewing',
    steps: ['Reading the deal', 'Checking HubSpot', 'Writing the review'],
    subject: (name: string) => `${name}'s deal`,
  },
  /** "Researching Northwind": the facts, the web check and the script, in the five verbs. */
  call_prep: {
    verb: 'Researching',
    steps: ['Reading HubSpot', 'Checking the web', 'Writing the script'],
    subject: (name: string) => name,
  },
  /** "Writing the pre-read for Northwind", with the steps it has today. */
  pre_read: {
    verb: 'Writing',
    steps: ['Reading HubSpot', 'Writing the summaries', 'Ready for you to check'],
    subject: (name: string) => `the pre-read for ${name}`,
  },
  /** "Reading your note on Northwind". */
  call_notes: {
    verb: 'Reading',
    steps: ['Reading the note', 'Sorting it'],
    subject: (name: string) => `your note on ${name}`,
  },
  /**
   * "Researching Northwind": one company's research, from the Research tab or the Assistant (T2-3).
   * The server counts no steps for it: its findings show as they arrive.
   */
  research: {
    verb: 'Researching',
    steps: [],
    subject: (name: string) => name,
  },
  /**
   * "Researching new leads in Perth": a Lead Finder run, named as the top bar names it (T2-3). The
   * server counts no steps for it: its page keeps its progress bar and feed.
   */
  lead_finder_run: {
    verb: 'Researching',
    steps: [],
    subject: (name: string) => name,
  },
  /**
   * "Writing your weekly report for the week of 7 December": a rep's own "Draft it now" (PLAN-V35
   * T5-2). Code counts the week's four numbers first, then AI drafts the three answers. The name
   * is the week, as the server's AI work list says it.
   */
  weekly_report: {
    verb: 'Writing',
    steps: ['Counting your week', 'Writing the draft'],
    subject: (name: string) => `your weekly report for ${name}`,
  },
  /**
   * "Reading how the Northwind meeting went": the answer to "How did it go?" after a booked
   * meeting (PLAN-V35 T6-8). One request that answers with the card, so it counts no steps.
   */
  meeting_follow_up: {
    verb: 'Reading',
    steps: [],
    subject: (name: string) =>
      name.trim() ? `how the ${name.trim()} meeting went` : 'how the meeting went',
  },
  /**
   * "Reading the November 2026 card statement": Finance's code suggestions for a statement's
   * lines (PLAN-V35 T3-4). The name is the statement's, as the server's AI work list says it. The
   * server counts no steps for it: its lines fill in as their suggestions come.
   */
  card_coding: {
    verb: 'Reading',
    steps: [],
    subject: (name: string) => `the ${name}`,
  },
  /**
   * "Writing your summary for the week of 4 January": "Write it again" on Calendar's summary
   * (PLAN-V41 T2-6). The name is the week, as the server's AI work list says it.
   */
  week_summary: {
    verb: 'Writing',
    steps: ['Reading your meetings', 'Writing the summary'],
    subject: (name: string) => `your summary for ${name}`,
  },
  /**
   * "Writing the thank-you email to Jo Sample": drafted after a person sends a meeting's notes
   * (PLAN-V41 T3-4). The name is the guest's, or the company's when nobody was named.
   */
  thank_you: {
    verb: 'Writing',
    steps: ['Reading the notes', 'Writing the email'],
    subject: (name: string) => `the thank-you email to ${name}`,
  },
  /**
   * "Writing your plan for Tuesday 5 January": "Plan the rest of my day" (PLAN-V41 T3-5). The name
   * is the day. Code finds the gaps, and AI only picks the order.
   */
  day_plan: {
    verb: 'Writing',
    steps: ['Reading your tasks', 'Putting them in order'],
    subject: (name: string) => `your plan for ${name}`,
  },
} as const satisfies Record<string, AiTask>

export type AiTaskKind = keyof typeof AI_TASKS

/**
 * A task's verb, subject and steps, to spread on the piece:
 * `<AiWorking {...aiTask('deal_review', 'Northwind')} state="working" stage={review.stage} />`.
 */
export function aiTask(
  kind: AiTaskKind,
  name: string,
): { verb: AiVerb; subject: string; steps: readonly string[] } {
  const task: AiTask = AI_TASKS[kind]
  return { verb: task.verb, subject: task.subject(name), steps: task.steps }
}

/**
 * What a running task reads now, as the server counts it (`stage_count`, the contract's
 * `StageCount`). A new kind of count on the server is a type error where a page passes it.
 */
export interface StageCount {
  what: 'calls' | 'news_items'
  count: number
}

/** What each count is, one and many. */
const READ_WORDS: Readonly<Record<StageCount['what'], readonly [string, string?]>> = {
  calls: ['call'],
  news_items: ['news item'],
}

/**
 * What AI is doing now, from a task's `stage_count` (T2-3): "Reading 8 calls" for a deal review,
 * "Reading 12 news items" for call prep. Null when the server sent none.
 */
export function readingNow(count: StageCount | null | undefined): string | null {
  if (!count || !Number.isFinite(count.count) || count.count < 1) return null
  const [one, many] = READ_WORDS[count.what]
  return doingCount('Reading', count.count, one, many)
}

/**
 * The AI-made mark (T2-5, choice 21), on what AI wrote, until the person changes the words. Built
 * from the pre-read's marks. `WRITTEN_BY_AI` alone is for a part whose page already says to check
 * it, like each of the pre-read's summaries.
 */
export const WRITTEN_BY_AI = 'Written by AI'
export const AI_MADE = `${WRITTEN_BY_AI}. Check it before you send it.`
/** The same, for words a person says rather than sends, like the lead card's What to say. */
export const AI_MADE_USE = `${WRITTEN_BY_AI}. Check it before you use it.`
export const EDITED_BY_YOU = 'Edited by you'
/** A teammate changed the words: "Edited by Sam Sample" (PLAN-V38 T6-2, TBC). */
export function editedByWords(name: string): string {
  return `Edited by ${name}`
}

// ------------------------------------------------------------------------------------------------
// The top bar's "Running" sign and the "done" notice (PLAN-V31 T2-4, choices 19 and 20; PLAN-V36
// T5-2, choices 19 to 21). A section of its own, apart from `AI_TASKS` above. It names the
// server's kinds of AI work (`GET /running`): eleven of those in `AI_TASKS`, whose verbs and steps
// it uses.
// ------------------------------------------------------------------------------------------------

/** What each kind of AI work is called in a notice: "Deal review ready: Northwind". */
export const AI_WORK_NAMES = {
  deal_review: 'Deal review',
  call_prep: 'Call prep',
  pre_read: 'Pre-read',
  call_notes: 'Call note',
  research: 'Research report',
  lead_finder_run: 'Lead Finder run',
  // A rep's own "Draft it now" (PLAN-V35 T5-2).
  weekly_report: 'Weekly report',
  // Finance's code suggestions for a card statement (PLAN-V35 T3-3 and T3-4).
  card_coding: 'Card coding',
  // The three a person can start of PLAN-V41's seven helpers.
  week_summary: "Week's summary",
  thank_you: 'Thank-you email',
  day_plan: 'Day plan',
} as const

/** The server's kinds of AI work. */
export type AiWorkKind = keyof typeof AI_WORK_NAMES

/** For a kind the website doesn't know yet: the verb and the server's own subject. */
const PLAIN_TASK: AiTask = { verb: 'Researching', steps: [], subject: (name: string) => name }

function isTaskKind(kind: string): kind is AiTaskKind {
  return Object.hasOwn(AI_TASKS, kind)
}

function taskOf(kind: AiWorkKind): AiTask {
  return isTaskKind(kind) ? AI_TASKS[kind] : PLAIN_TASK
}

/**
 * The sign and its list's title: "Running" (PLAN-V36 choice 19, from PLAN-V31's "AI working"),
 * because some jobs aren't AI, like "Copy HubSpot". The sign says it alone while only shared jobs
 * run, or while the list is open and nothing runs any more.
 */
export const RUNNING = 'Running'

/** "Running: 2": the sign while your own work runs. It counts only yours. */
export function runningWords(yours: number): string {
  return yours > 0 ? `${RUNNING}: ${String(yours)}` : RUNNING
}

/** The list's groups, in order: yours, the shared jobs, then for the Platform admin everyone's. */
export const YOURS = 'Yours'
export const RUNNING_FOR_EVERYONE = 'Running for everyone'
export const EVERYONES_WORK = "Everyone's work"
export const NOTHING_RUNNING = 'Nothing is running now.'

/** The Platform admin's way on, to Admin, Schedules. */
export const SEE_ALL_SCHEDULES = 'See all schedules'

/** Stop on your own run, where Stop exists today. */
export const STOP_WORK = 'Stop'
export const STOPPING_WORK = 'Stopping…'

/** "Stop Researching new leads in Perth": what a screen reader hears on a row's Stop. */
export function stopLabel(title: string): string {
  return `${STOP_WORK} ${title.charAt(0).toLowerCase()}${title.slice(1)}`
}

/** Who started someone else's task, for the Platform admin: "By Jo Sample". */
export function byWords(name: string | null | undefined): string | null {
  return name?.trim() ? `By ${name.trim()}` : null
}

/**
 * When a shared job started, never by whom: "Started by the schedule at 6:30 am", or "Started by
 * hand at 6:30 am" after Run now. A start on an earlier day gives its date too. With no start
 * known (it ran on from an earlier one), "Started by the schedule".
 */
export function sharedStartWords(
  startedAt: string | null,
  byHand: boolean,
  now: Date = new Date(),
): string {
  const who = byHand ? 'Started by hand' : 'Started by the schedule'
  if (startedAt === null || Number.isNaN(Date.parse(startedAt))) return who
  const today = melbourneDate(startedAt) === melbourneDate(now)
  return today ? `${who} at ${formatTime(startedAt)}` : `${who} on ${formatDateTime(startedAt)}`
}

/** A shared job that ended in the last 10 minutes. */
export const SHARED_ENDED = 'Finished'

/** The notice's button: it opens the task's page. */
export const OPEN_WORK = 'Open'

/** A running task, with its verb: "Reviewing Northwind's deal". */
export function runningTitle(kind: AiWorkKind, name: string): string {
  const task = taskOf(kind)
  return aiTitle('working', task.verb, task.subject(name.trim()))
}

/**
 * The step under way, when the server counts them: "Step 2 of 3: Checking HubSpot". `stage` is
 * how many steps are done. The step's name shows when the server's count matches the task's.
 */
export function stepWords(
  kind: AiWorkKind,
  stage: number | null,
  steps: number | null,
): string | null {
  if (stage === null || steps === null || !Number.isFinite(stage) || !Number.isFinite(steps)) {
    return null
  }
  const count = Math.floor(steps)
  if (count < 1) return null
  const at = Math.min(Math.max(Math.floor(stage), 0) + 1, count)
  const names = taskOf(kind).steps
  const name = names.length === count ? names[at - 1] : undefined
  const step = `Step ${String(at)} of ${String(count)}`
  return name ? `${step}: ${name}` : step
}

/** When it started, from "just now" or "3 minutes ago": "Started 3 minutes ago". */
export function startedWords(when: string): string {
  return `Started ${when}`
}

/** When it ended: "Ended 3 minutes ago". */
export function endedWords(when: string): string {
  return `Ended ${when}`
}

/** The notice, and the list's line for a task that ended: "Deal review ready: Northwind". */
export function doneWords(kind: AiWorkKind, status: 'ready' | 'failed', name: string): string {
  return `${AI_WORK_NAMES[kind]} ${status === 'ready' ? 'ready' : 'failed'}: ${name.trim()}`
}

/** Why a task failed: the server's plain words, else the general ones. */
export function failedWords(error: string | null | undefined): string {
  return error?.trim() || FAILED_FALLBACK
}
