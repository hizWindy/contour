/**
 * The rules behind the weekly report's page (PLAN-V35 T5-2, choice 33), in plain code with no
 * screen, so each can be tested on its own.
 *
 * - **The weeks** (`weeksOf`): this week and last week always have a place for someone who gets a
 *   report, with or without one, because either can still be started ("Draft it now" takes this
 *   week or last week, no other). Then every earlier week that has a report. Weeks are Monday to
 *   Sunday, Melbourne time, as the server counts them.
 * - **The week on screen** (`pickWeek`): the one the address asks for, else the newest of this
 *   week and last week whose report isn't sent yet (on a Monday that is last week's, the one
 *   Today's item is about), else this week.
 * - **What a week's row says** (`weekStateOf`): not started, being written, not sent yet, or sent.
 * - **Who wrote an answer** (`answerBy`): AI, until the words differ from AI's lines; then the
 *   person. An answer AI never wrote has no mark.
 * - **The Draft button** (`draftOf`): "Draft it now" for a week with no report; "Draft it again"
 *   only after a draft that failed, where the server's own words say to. A report that came back
 *   with no AI text and a reason (AI is switched off, at its limit, or nothing to read) has no
 *   Draft button: pressing it would give the same answer, so the person writes it themselves.
 * - **Send** (`sendBlockOf`): needs at least one answer, because a sent report can't be changed.
 */
import type {
  WeeklyAnswer,
  WeeklyAnswerKey,
  WeeklyReport,
  WeeklyReports,
} from '@/api/hooks/weekly-reports'

/** The three answers, in their order. */
export const ANSWER_KEYS: readonly WeeklyAnswerKey[] = ['wins', 'help', 'focus']

/** The most one answer may hold, as the server checks it (`ANSWER_MAX`). */
export const ANSWER_MAX_CHARS = 4000

/** The query parameter that names the week on screen, by its Monday: `?week=2026-11-30`. */
export const WEEK_PARAM = 'week'

/** The query of a week on the page: "?week=2026-11-30". */
export function weekSearch(start: string): string {
  return `?${WEEK_PARAM}=${start}`
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A calendar day moved by whole days: "2026-12-07" and -7 give "2026-11-30". */
export function addDays(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

export type WeekWhich = 'this' | 'last' | 'earlier'

export interface WeekEntry {
  /** The week's Monday. */
  start: string
  /** The week's Sunday. */
  end: string
  which: WeekWhich
  /** The week's report, or null: not started. */
  report: WeeklyReport | null
}

/** This week, last week or an earlier one, by the week's Monday. */
function whichOf(start: string, thisWeek: string): WeekWhich {
  if (start === thisWeek) return 'this'
  return start === addDays(thisWeek, -7) ? 'last' : 'earlier'
}

/**
 * The weeks on the page, the newest first. Someone who gets no weekly report has only the weeks
 * they already have a report for.
 */
export function weeksOf(data: WeeklyReports): WeekEntry[] {
  const thisWeek = data.week_start
  const entries: WeekEntry[] = data.reports.map((report) => ({
    start: report.week_start,
    end: report.week_end,
    which: whichOf(report.week_start, thisWeek),
    report,
  }))
  if (data.gets_report) {
    for (const start of [thisWeek, addDays(thisWeek, -7)]) {
      if (!entries.some((entry) => entry.start === start)) {
        entries.push({
          start,
          end: addDays(start, 6),
          which: whichOf(start, thisWeek),
          report: null,
        })
      }
    }
  }
  return entries.sort((a, b) => b.start.localeCompare(a.start))
}

/** The week the address asks for, when it is a day: anything else is no week at all. */
export function askedWeek(value: string | null): string | null {
  return value !== null && DAY.test(value) ? value : null
}

/**
 * The week on screen: the one asked for, when it is on the page; else the newest of this week
 * and last week with a report that isn't sent; else this week; else the newest week there is.
 */
export function pickWeek(entries: readonly WeekEntry[], asked: string | null): WeekEntry | null {
  const wanted = asked === null ? undefined : entries.find((entry) => entry.start === asked)
  if (wanted) return wanted
  const recent = entries.filter((entry) => entry.which !== 'earlier')
  return (
    recent.find((entry) => entry.report !== null && entry.report.status !== 'sent') ??
    entries.find((entry) => entry.which === 'this') ??
    entries[0] ??
    null
  )
}

export type WeekState = 'none' | 'drafting' | 'unsent' | 'sent'

/** What a week's row says: not started, being written, not sent yet, or sent. */
export function weekStateOf(report: WeeklyReport | null): WeekState {
  if (report === null) return 'none'
  if (report.status === 'drafting') return 'drafting'
  return report.status === 'sent' ? 'sent' : 'unsent'
}

/** AI's lines for an answer, as one text: what the box held when the draft came. */
export function aiTextOf(answer: Pick<WeeklyAnswer, 'ai_lines'>): string {
  return answer.ai_lines.join('\n')
}

/**
 * Who wrote the words in an answer's box: `ai` while they are AI's lines as they came, `you` once
 * they differ, and null when AI wrote nothing for it or the box is empty.
 */
export function answerBy(
  answer: Pick<WeeklyAnswer, 'ai_lines'>,
  text: string,
): 'ai' | 'you' | null {
  if (answer.ai_lines.length === 0 || text.trim() === '') return null
  return text.trim() === aiTextOf(answer).trim() ? 'ai' : 'you'
}

/** True while any answer still holds AI's own words: "Check it before you send it." */
export function hasAiWords(
  answers: readonly WeeklyAnswer[],
  texts: Readonly<Record<WeeklyAnswerKey, string>>,
): boolean {
  return answers.some((answer) => answerBy(answer, texts[answer.key]) === 'ai')
}

export type DraftKind = 'first' | 'again'

/**
 * The Draft button for a week, or null for none. `first`: "Draft it now", for a week with no
 * report, when the server says a draft would start. `again`: "Draft it again", only after a draft
 * that failed. Never for a Viewer, who starts nothing.
 */
export function draftOf(
  entry: Pick<WeekEntry, 'which' | 'report'>,
  data: Pick<WeeklyReports, 'gets_report' | 'can_draft'>,
  canWrite: boolean,
): DraftKind | null {
  if (!canWrite || !data.gets_report) return null
  const { report } = entry
  if (report === null) {
    // Only this week or last week can be started. This week's own answer is the server's.
    if (entry.which === 'earlier') return null
    return entry.which === 'this' && !data.can_draft ? null : 'first'
  }
  return report.status === 'failed' && report.can_draft && entry.which !== 'earlier'
    ? 'again'
    : null
}

export type SendBlock = 'empty' | 'too_long'

/**
 * Why "Send my report" can't be pressed, or null when it can: every answer is empty (a sent
 * report can't be changed, so an empty one is a mistake), or one is too long to save.
 */
export function sendBlockOf(texts: Readonly<Record<WeeklyAnswerKey, string>>): SendBlock | null {
  const all = ANSWER_KEYS.map((key) => texts[key].trim())
  if (all.some((text) => text.length > ANSWER_MAX_CHARS)) return 'too_long'
  return all.every((text) => text === '') ? 'empty' : null
}
