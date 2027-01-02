/**
 * The rules behind the weekly report's page (PLAN-V35 T5-2, choice 33), in plain code with no
 * screen, so each can be tested on its own.
 *
 * - **The weeks** (`weeksOf`): this week and last week always have a place for someone who gets a
 *   report, with or without one, because either can still be started ("Draft it now" takes this
 *   week or last week, no other). Then every earlier week that has a report. Weeks are Monday to
 *   Sunday, Melbourne time, as the server counts them.
 * - **The week on screen** (`pickWeek`): the one the address asks for, else the server's pick
 *   (`opens_on`): last week's while its report isn't sent, else this week. AI fills this week's
 *   report in from Monday on (PLAN-V41 T3-6), so "the newest one not sent" would always be this
 *   week's, and last week's would be forgotten.
 * - **What a week's row says** (`weekStateOf`): not started, being written, not sent yet, or sent.
 * - **Who wrote an answer** (`answerBy`): AI, until the words differ from AI's lines; then the
 *   person. An answer AI never wrote has no mark. AI's daily lines count as its draft's do.
 * - **AI's lines beside an answer** (`waitingOf`): AI never writes in a box the person changed or
 *   cleared. Its newer lines wait beside it, until the person adds them.
 * - **The Draft button** (`draftOf`): "Draft it now" for a week with no report, and for one that
 *   holds only AI's daily lines; "Draft it again" only after a draft that failed, where the
 *   server's own words say to. A report that came back with no AI text and a reason (AI is switched
 *   off, at its limit, or nothing to read) has no Draft button: pressing it would give the same
 *   answer, so the person writes it themselves.
 * - **Send** (`sendBlockOf`): needs at least one answer, because a sent report can't be changed.
 *   Before its week's Friday at noon (`sentEarly`), the question says the week isn't over. It sends
 *   only the words this page showed (`editedAtToSend`), not ones typed since in another tab.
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
 * The week on screen: the one asked for, when it is on the page; else the one the server opens on
 * (`opensOn`: last week's while its report isn't sent, else this week); else this week; else the
 * newest week there is.
 */
export function pickWeek(
  entries: readonly WeekEntry[],
  asked: string | null,
  opensOn?: string,
): WeekEntry | null {
  const on = (start: string | null | undefined): WeekEntry | undefined =>
    entries.find((entry) => entry.start === start)
  return (
    on(asked) ??
    on(opensOn) ??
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

/** A line as it is compared, whatever its spaces and capitals, as the server compares them. */
function sameLine(line: string): string {
  return line.split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

/**
 * AI's lines that wait beside an answer's box, oldest first: the server's, less the ones that are
 * a line of the box already. So a line that was just added leaves at once, before it is saved.
 */
export function waitingOf(answer: Pick<WeeklyAnswer, 'waiting'>, text: string): string[] {
  const inBox = new Set(text.split('\n').map(sameLine))
  return (answer.waiting ?? []).filter((line) => !inBox.has(sameLine(line)))
}

/** An answer's words with one of AI's lines under them: what "Add" saves. */
export function withLine(text: string, line: string): string {
  const words = text.trimEnd()
  return words ? `${words}\n${line}` : line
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
 * report, or with only AI's daily lines, when the server says a draft would start. `again`: "Draft
 * it again", only after a draft that failed. Never for a Viewer, who starts nothing, and only for
 * this week or last week: the server starts no other.
 */
export function draftOf(
  entry: Pick<WeekEntry, 'which' | 'report'>,
  data: Pick<WeeklyReports, 'gets_report' | 'can_draft' | 'ai_enabled'>,
  canWrite: boolean,
): DraftKind | null {
  if (!canWrite || !data.gets_report || entry.which === 'earlier') return null
  const { report } = entry
  // No report yet: this week's own answer is the server's.
  if (report === null) return entry.which === 'this' && !data.can_draft ? null : 'first'
  if (!report.can_draft) return null
  if (report.status === 'failed') return 'again'
  // Only AI's daily lines so far (PLAN-V41 T3-6). With AI drafting switched off, a draft would hold
  // code's numbers alone, and they are there already.
  return report.daily_only === true && data.ai_enabled !== false ? 'first' : null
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

/** What the report on the page held as Send was pressed: its words, and when they last changed. */
export interface AskedReport {
  editedAt: string | null
  answers: readonly Pick<WeeklyAnswer, 'key' | 'text'>[]
}

type Saves = Partial<Record<WeeklyAnswerKey, Pick<WeeklyReport, 'edited_at' | 'answers'> | null>>

/**
 * The `edited_at` that Send gives the server (PLAN-V41 T3-9): when the words on this page were last
 * changed. It is the report's as Send was pressed, or the newest of this page's own saves since
 * (`saves`, each box's last). A save's answer is the whole report, so it may hold words typed in
 * another tab in the meantime, which nobody has seen here. Then it stays the older one: the server
 * sends nothing, and says why.
 */
export function editedAtToSend(asked: AskedReport, saves: Saves): string | null {
  const at = (when: string | null): number => Date.parse(when ?? '') || 0
  const textIn = (answers: AskedReport['answers'], key: WeeklyAnswerKey): string | undefined =>
    answers.find((answer) => answer.key === key)?.text
  const since = ANSWER_KEYS.flatMap((key) => {
    const save = saves[key]
    return save && at(save.edited_at) > at(asked.editedAt) ? [{ key, save }] : []
  })
  const last = since.toSorted((a, b) => at(b.save.edited_at) - at(a.save.edited_at))[0]?.save
  if (!last) return asked.editedAt
  const shown = last.answers.every(
    ({ key, text }) =>
      text === textIn(asked.answers, key) ||
      since.some((own) => own.key === key && textIn(own.save.answers, key) === text),
  )
  return shown ? last.edited_at : asked.editedAt
}

/**
 * True before the report is due, Friday at noon of its week (`due_at`, the server's): sending it
 * now leaves out the rest of the week. False when the server doesn't say.
 */
export function sentEarly(report: Pick<WeeklyReport, 'due_at'>, now: number = Date.now()): boolean {
  return report.due_at !== undefined && now < Date.parse(report.due_at)
}
