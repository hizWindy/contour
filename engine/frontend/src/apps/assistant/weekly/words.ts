/**
 * The weekly report's words (PLAN-V35 T5-2, choice 33, "Words on screen"), in one file: its page,
 * Home's card and Reporting's past weeks say a thing the same way. Plain, sentence case and no em
 * dash; the screen-words test reads them. The wording is Al-khair's to change.
 *
 * The plan's own words are kept as written: "Send my report" and "Written by AI. Check it before
 * you send it." (the shared AI-made mark). Home's "Your weekly report is ready to check" is with
 * the Home card's other words (`../today/words`).
 */
import { toApiProblem } from '@/api/client'
import type {
  TeamChange,
  TeamSummary,
  WeekChange,
  WeeklyAnswer,
  WeekNumbers,
} from '@/api/hooks/weekly-reports'
import { addDays } from '@/lib/due-date'
import {
  formatDateTime,
  formatNumber,
  formatShortDate,
  formatShortRange,
  formatTime,
  melbourneDate,
  pluralise,
} from '@/lib/format'
import type { DraftKind, SendBlock, WeekState, WeekWhich } from './rules'

// --- The page ------------------------------------------------------------------------------------

/** For a screen reader while the page's first read is on its way. Plain data, so "Loading". */
export const LOADING_REPORT = 'Loading your weekly report.'
export const REPORT_FAILED = "Your weekly report couldn't be loaded."

/** "7 Dec to 13 Dec": a week, Monday to Sunday. */
export function weekRange(start: string, end: string, today?: string): string {
  return formatShortRange(start, end, today)
}

/** The week's title over its report: "This week, 7 Dec to 13 Dec". */
export function weekHeading(which: WeekWhich, start: string, end: string, today?: string): string {
  const range = weekRange(start, end, today)
  if (which === 'this') return `This week, ${range}`
  return which === 'last' ? `Last week, ${range}` : `Week of ${range}`
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

/**
 * "the week of 7 December": the week as the top bar's AI work list names it (the server's own
 * subject), so the page and the list say the same task the same way.
 */
export function weekOfWords(start: string): string {
  const [, month, day] = start.split('-').map(Number)
  const name = month ? MONTHS[month - 1] : undefined
  return name && day ? `the week of ${String(day)} ${name}` : 'this week'
}

// --- The four numbers ----------------------------------------------------------------------------

export const NUMBERS_TITLE = 'Your week in numbers'

/** The four numbers, in the server's order, each with its name. */
export const NUMBER_NAMES: readonly { key: keyof WeekNumbers; label: string }[] = [
  { key: 'calls', label: 'Calls' },
  { key: 'first_meetings', label: 'First meetings' },
  { key: 'pre_reads_sent', label: 'Pre-reads sent' },
  { key: 'deals_moved', label: 'Deals moved' },
]

/** Where the numbers come from, in one plain sentence (DESIGN.md "Explain the numbers"). */
export const NUMBERS_NOTE =
  'Contour counts these from HubSpot and your call logs. AI never writes them.'

/** "Counted 7 Dec 2026, 9:02 am." */
export function countedWords(at: string | null): string | null {
  return at ? `Counted ${formatDateTime(at)}.` : null
}

/** Under an unsent report's numbers: they may still move. */
export const COUNTED_AGAIN = 'They are counted once more when you send it.'

/** The four numbers as one line: "12 calls, 2 first meetings, 1 pre-read sent, 3 deals moved". */
export function numbersLine(numbers: WeekNumbers): string {
  return [
    pluralise(numbers.calls, 'call'),
    pluralise(numbers.first_meetings, 'first meeting'),
    `${pluralise(numbers.pre_reads_sent, 'pre-read')} sent`,
    `${pluralise(numbers.deals_moved, 'deal')} moved`,
  ].join(', ')
}

// --- Against the week before (PLAN-V41 T3-2, choice 34) -------------------------------------------

/** The three numbers that can be compared. Our copy of HubSpot can't say when a deal moved twice. */
export type ComparedKey = Exclude<keyof WeekNumbers, 'deals_moved'>

/**
 * "up to this morning": the moment both weeks were counted to, which is our last copy of HubSpot.
 * Null for two whole weeks. Pass `today` (`YYYY-MM-DD`) in a test.
 */
export function upToWords(until: string | null, today: string = melbourneDate()): string | null {
  if (until === null) return null
  const time = formatTime(until)
  if (melbourneDate(until) !== today) return `up to ${formatShortDate(until, today)}, ${time}`
  return time.endsWith('am') ? 'up to this morning' : `up to ${time} today`
}

/** "8 more than last week, up to this morning." or "3 fewer than the week before." */
export function changeWords(by: number, until: string | null, today?: string): string {
  const than = until === null ? 'the week before' : 'last week'
  const upTo = upToWords(until, today)
  const words =
    by === 0
      ? `The same as ${than}`
      : `${formatNumber(Math.abs(by))} ${by > 0 ? 'more' : 'fewer'} than ${than}`
  return upTo === null ? `${words}.` : `${words}, ${upTo}.`
}

const COMPARED: readonly { key: keyof WeekChange & ComparedKey; one: string; many: string }[] = [
  { key: 'calls', one: 'call', many: 'calls' },
  { key: 'first_meetings', one: 'first meeting', many: 'first meetings' },
  { key: 'pre_reads_sent', one: 'pre-read sent', many: 'pre-reads sent' },
]

/**
 * The team's total in one line: "The team against last week, up to this morning: 8 more calls, 1
 * fewer first meeting, the same number of pre-reads sent." It never ranks people.
 */
export function teamChangeWords(change: TeamChange, today?: string): string {
  const upTo = upToWords(change.until, today)
  const parts = COMPARED.map(({ key, one, many }) => {
    const by = change[key]
    if (by === 0) return `the same number of ${many}`
    const size = Math.abs(by)
    return `${formatNumber(size)} ${by > 0 ? 'more' : 'fewer'} ${size === 1 ? one : many}`
  })
  const against = upTo === null ? 'the week before' : `last week, ${upTo}`
  return `The team against ${against}: ${parts.join(', ')}.`
}

/** For a screen reader while the comparison is on its way. */
export const LOADING_CHANGE = 'Comparing with the week before.'

// --- The three answers ---------------------------------------------------------------------------

export const ANSWERS_TITLE = 'Your answers'
export const ANSWER_PLACEHOLDER = 'Write your answer here.'
/** A sent report's answer that was left empty. */
export const NO_ANSWER = 'No answer.'
/** A question the report has no words for (an old report): the answer's place in the order. */
export const QUESTION_FALLBACKS = {
  wins: 'Wins this week',
  help: 'Where I need help',
  focus: "Next week's focus",
} as const

// AI fills the report in, a few lines each weekday (PLAN-V41 T3-6, choice 38).

/** "AI added 2 lines today.", or nothing on a day it added none. The plan's words. */
export function addedTodayWords(lines: number | undefined): string | null {
  return lines ? `AI added ${pluralise(lines, 'line')} today.` : null
}

/** Over the lines that wait beside a box the person changed or cleared, beside "Written by AI". */
export const WAITING_NOTE = 'Not in your answer yet.'
/** Puts one of those lines under the person's own words. The plan's word. */
export const ADD = 'Add'

/** The question as the report has it, else the answer's plain name (an old report). */
export function questionOf(answer: Pick<WeeklyAnswer, 'key' | 'question'>): string {
  return answer.question.trim() || QUESTION_FALLBACKS[answer.key]
}

/**
 * An answer whose save failed after the person left the page, for a toast, since the page that
 * would say so is gone: what wasn't saved, why, and where the words are. A report that was sent
 * from another tab or a phone takes no more words: they are there to copy (PLAN-V41 T3-9).
 */
export function leftNotSavedWords(
  what: string,
  error: unknown,
): { title: string; description: string } {
  const problem = toApiProblem(error)
  const why = problem.title.trim()
  const next = problem.code === 'weekly_report_sent' ? 'copy' : 'save'
  return {
    title: `"${what}" wasn't saved`,
    description: [
      why ? (/[.!?]$/.test(why) ? why : `${why}.`) : null,
      `Your words are kept in this browser. Open Weekly report to ${next} them.`,
    ]
      .filter(Boolean)
      .join(' '),
  }
}

// --- Drafting ------------------------------------------------------------------------------------

/** The Draft button, by what it does (`draftOf`). */
export const DRAFT_WORDS: Readonly<Record<DraftKind, string>> = {
  first: 'Draft it now',
  again: 'Draft it again',
}

/** What "Draft it now" does, under it, when the page doesn't know whether AI is switched on. */
export const DRAFT_NOTE =
  "Contour counts your week's numbers. AI drafts the three answers when it is switched on. You check them before you send."

/** With AI drafting switched on. */
export const DRAFT_NOTE_AI =
  "Contour counts your week's numbers, and AI drafts the three answers. You check them before you send."

/** With AI drafting switched off: the report starts with code's numbers only (PLAN-V35 T5-7). */
export const DRAFT_NOTE_NO_AI =
  "AI drafting is switched off. Contour counts your week's numbers, and you write the three answers."

/** On a report that holds only AI's daily lines: what its draft of the whole week changes. */
export const DRAFT_NOTE_DAILY =
  'AI reads your whole week and writes its lines again. What you wrote stays.'

/** What "Draft it now" does, by the server's word on AI drafting (`ai_enabled`). */
export function draftNote(aiEnabled: boolean | null | undefined): string {
  if (aiEnabled === true) return DRAFT_NOTE_AI
  if (aiEnabled === false) return DRAFT_NOTE_NO_AI
  return DRAFT_NOTE
}

/** A week with no report yet, in the serif voice. */
export function noReportWords(which: WeekWhich): string {
  return which === 'last' ? 'No report for last week yet.' : 'No report for this week yet.'
}

/** Under AI's work while it drafts: the page's own promise. */
export const CHECK_BEFORE_SENDING = 'Nothing is sent until you check it and press Send my report.'

// --- Sending -------------------------------------------------------------------------------------

/** The plan's words. */
export const SEND_MY_REPORT = 'Send my report'
export const SENDING = 'Sending…'
export const KEEP_EDITING = 'Keep editing'

/** The confirmation's title: "Send your report for 30 Nov to 6 Dec?" */
export function sendTitle(start: string, end: string, today?: string): string {
  return `Send your report for ${weekRange(start, end, today)}?`
}

/** What sending does, and that it can't be undone. */
export const SEND_DETAIL =
  "It shows under Reporting's BD pipeline, and Monday's email lists it as sent. A sent report can't be changed."

/** The title before the report's Friday at noon, in place of the one above. The plan's words. */
export const SEND_EARLY_TITLE = "The week isn't over. Send it now?"
/** What sending it early means, before `SEND_DETAIL`. */
export const SEND_EARLY_DETAIL = "The rest of your week won't be in it."

/** Why Send can't be pressed. */
export const SEND_BLOCKS: Readonly<Record<SendBlock, string>> = {
  empty: 'Write at least one answer before you send.',
  too_long: 'Shorten the answer that is too long before you send.',
}

/** An answer couldn't be saved, so the report wasn't sent. */
export const NOT_SENT_UNSAVED = "An answer couldn't be saved, so nothing was sent. Try again."

/** The toast after a send. */
export const REPORT_SENT = 'Report sent.'

/** "Sent 7 Dec 2026, 9:14 am." */
export function sentWords(at: string | null): string {
  return at ? `Sent ${formatDateTime(at)}.` : 'Sent.'
}

export const SENT_READ_ONLY = "A sent report can't be changed."

/**
 * Over words typed here that a sent report doesn't have (PLAN-V41 T3-9): it was sent from another
 * tab or a phone first. "Not in your report. It was sent 7 Dec 2026, 9:14 am, before these words
 * were saved." (TBC)
 */
export function notInReportWords(sentAt: string | null): string {
  const when = sentAt ? ` ${formatDateTime(sentAt)},` : ''
  return `Not in your report. It was sent${when} before these words were saved.`
}
export const COPY = 'Copy'

/** The report's badge. */
export const BADGE_WORDS = {
  draft: 'Draft',
  sent: 'Sent',
} as const

/** A Viewer reads the report and changes nothing. */
export const VIEWER_NOTE = "You can read this report. A Viewer can't change or send it."

// --- The weeks -----------------------------------------------------------------------------------

export const WEEKS_TITLE = 'Your weeks'
export const SHOW_EARLIER = 'Show earlier weeks'
export const LOADING_WEEKS = 'Loading earlier weeks.'

/** A week's row: "This week", "Last week", or its dates. */
export function weekName(which: WeekWhich, start: string, end: string, today?: string): string {
  if (which === 'this') return 'This week'
  return which === 'last' ? 'Last week' : weekRange(start, end, today)
}

/** What a week's row says about its report: "Sent 7 Dec". */
export function weekStateWords(state: WeekState, sentAt: string | null, today?: string): string {
  switch (state) {
    case 'none':
      return 'Not started'
    case 'drafting':
      return 'Being written'
    case 'unsent':
      return 'Not sent yet'
    case 'sent':
      return sentAt ? `Sent ${formatShortDate(sentAt, today)}` : 'Sent'
  }
}

/** The list is cut at a year of weeks. */
export function weeksCutWords(shown: number): string {
  return `Showing the newest ${formatNumber(shown)} weeks.`
}

// --- Not on the list -----------------------------------------------------------------------------

/** The server's own title for someone who gets no weekly report. */
export const NOT_FOR_YOU = "Weekly reports aren't set up for you"

// --- Reporting's past weeks (BD pipeline) --------------------------------------------------------

export const TEAM_TITLE = 'Weekly reports'
export const TEAM_HOW = "Each person's report, by week. Open a sent one to read its answers."
export const LOADING_TEAM = 'Loading the weekly reports.'
export const TEAM_FAILED = "The weekly reports couldn't be loaded."
/** No week has a report yet, in the serif voice, and what brings one. */
export const NO_TEAM_WEEKS = 'No weekly reports yet.'
export const NO_TEAM_WEEKS_NEXT = 'They show here from the first week someone has a report.'

/** "3 of 4 sent", beside a week's dates. */
export function sentOfWords(sent: number, people: number): string {
  return `${formatNumber(sent)} of ${formatNumber(people)} sent`
}

/** A person's report that isn't sent: said in words, and never shown as empty answers. */
export const NOT_SENT = 'Not sent'
/** The same before the week's Friday at noon: nobody is late yet. The plan's words (T3-6). */
export const NOT_DUE = 'Not due yet'

/** "Sent 11 Dec": when a person sent theirs. */
export function sentDayWords(at: string | null, today?: string): string {
  return at ? `Sent ${formatShortDate(at, today)}` : 'Sent'
}

/** The list is cut at half a year of weeks. */
export function teamCutWords(shown: number): string {
  return `Showing the newest ${formatNumber(shown)} weeks.`
}

// The team's summary of a week, which AI writes on the Monday after it (PLAN-V41 T3-7, choice 39).

export const TEAM_SUMMARY = 'Team summary'

/** "Team summary, 30 Nov to 6 Dec": the newest one, over the weeks. */
export function teamSummaryTitle(start: string, end: string, today?: string): string {
  return `${TEAM_SUMMARY}, ${weekRange(start, end, today)}`
}

/** "From 7 of 9 reports." The plan's words. */
export function fromReportsWords(
  summary: Pick<TeamSummary, 'from_reports' | 'of_reports'>,
): string {
  return `From ${formatNumber(summary.from_reports)} of ${pluralise(summary.of_reports, 'report')}.`
}

export type SummaryPart = 'wins' | 'help' | 'focus'

/**
 * A summary's three parts, in the plan's order. The focus is for the week after the reports', so
 * it is "This week's focus" while that is the week we are in, which it is when it is written.
 */
export function summaryParts(
  weekStart: string,
  today: string = melbourneDate(),
): { key: SummaryPart; title: string }[] {
  const now = today >= addDays(weekStart, 7) && today < addDays(weekStart, 14)
  return [
    { key: 'wins', title: 'Wins' },
    { key: 'help', title: 'Where people need help' },
    { key: 'focus', title: now ? "This week's focus" : 'Focus for the week after' },
  ]
}

/** A part, or a whole summary, with no line to show. */
export const NOTHING_TO_SHOW = 'Nothing to show.'

/** What there is to say about a summary itself: AI is at work on it, or the server's own line. */
export function summaryStateWords(
  summary: Pick<TeamSummary, 'writing' | 'written_at' | 'note'>,
): string | null {
  if (!summary.writing) return summary.note?.trim() || null
  return summary.written_at === null
    ? "AI is writing the team's summary."
    : 'AI is adding the newest reports.'
}
