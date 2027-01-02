/**
 * Made-up weekly reports for the tests and the browser check (PLAN-V35 T5-2). No real company or
 * person: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample. The test week runs from
 * Monday 7 December to Sunday 13 December 2026.
 */
import type {
  TeamReport,
  TeamSummary,
  TeamWeek,
  TeamWeeks,
  WeeklyAnswer,
  WeeklyAnswerKey,
  WeeklyReport,
  WeeklyReports,
  WeekNumbers,
  WeekNumbersNow,
} from '@/api/hooks/weekly-reports'

export const THIS_WEEK = '2026-12-07'
export const LAST_WEEK = '2026-11-30'

export const QUESTIONS: Readonly<Record<WeeklyAnswerKey, string>> = {
  wins: 'What went well this week?',
  help: 'Where do you need help?',
  focus: 'What is your focus next week?',
}

export const AI_LINES: Readonly<Record<WeeklyAnswerKey, string[]>> = {
  wins: ['Northwind agreed to a first meeting.', 'Sample Logistics Pty Ltd asked for a pre-read.'],
  help: ['A second voice on the Northwind call.'],
  focus: ['Follow up the two first meetings.'],
}

const KEYS: readonly WeeklyAnswerKey[] = ['wins', 'help', 'focus']

/** A day of a week, by its Monday: 6 is its Sunday. */
function dayOf(monday: string, days: number): string {
  const at = new Date(`${monday}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

function sundayOf(monday: string): string {
  return dayOf(monday, 6)
}

/** When a week's reports are due: its Friday at noon, in Melbourne's summer time. */
export function dueAt(monday: string): string {
  return `${dayOf(monday, 4)}T01:00:00Z`
}

/** A stable made-up id for a week's report. */
export function reportId(weekStart: string): string {
  return `00000000-0000-4000-8000-${weekStart.replaceAll('-', '').padStart(12, '0')}`
}

export function numbers(over: Partial<WeekNumbers> = {}): WeekNumbers {
  return { calls: 12, first_meetings: 2, pre_reads_sent: 1, deals_moved: 3, ...over }
}

/** The three answers: `texts` are the words in the boxes; `ai` marks the ones AI wrote. */
export function answers(
  texts: Partial<Record<WeeklyAnswerKey, string>> = {},
  ai: readonly WeeklyAnswerKey[] = [],
): WeeklyAnswer[] {
  return KEYS.map((key) => ({
    key,
    question: QUESTIONS[key],
    text: texts[key] ?? '',
    ai_lines: ai.includes(key) ? AI_LINES[key] : [],
    waiting: [],
  }))
}

/** The answers as AI drafted them, unchanged. */
export function aiAnswers(): WeeklyAnswer[] {
  return KEYS.map((key) => ({
    key,
    question: QUESTIONS[key],
    text: AI_LINES[key].join('\n'),
    ai_lines: AI_LINES[key],
    waiting: [],
  }))
}

/** A report AI drafted, ready to check: the usual one. */
export function report(over: Partial<WeeklyReport> = {}): WeeklyReport {
  const weekStart = over.week_start ?? THIS_WEEK
  return {
    id: reportId(weekStart),
    week_start: weekStart,
    week_end: sundayOf(weekStart),
    due_at: dueAt(weekStart),
    status: 'ready',
    stage: 2,
    steps: 2,
    numbers: numbers(),
    counted_at: '2026-12-10T22:02:00Z',
    answers: aiAnswers(),
    ai_written: true,
    daily_only: false,
    added_today: 0,
    ai_at: '2026-12-10T22:02:30Z',
    note: null,
    can_edit: true,
    can_send: true,
    can_draft: true,
    drafted_at: '2026-12-10T22:02:30Z',
    edited_at: null,
    sent_at: null,
    nudged_at: null,
    ...over,
  }
}

/** A report while AI writes it: the numbers are counted, the answers are empty. */
export function draftingReport(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return report({
    status: 'drafting',
    stage: 1,
    answers: answers(),
    ai_written: false,
    ai_at: null,
    can_edit: false,
    can_send: false,
    can_draft: false,
    drafted_at: null,
    ...over,
  })
}

/** A report with no AI text: AI is switched off, so the person writes it. */
export function aiOffReport(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return report({
    answers: answers(),
    ai_written: false,
    ai_at: null,
    note: 'AI drafting is switched off, so write the three answers yourself.',
    ...over,
  })
}

/** A draft that failed: code's numbers stay, and the server says what to do. */
export function failedReport(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return report({
    status: 'failed',
    stage: 1,
    answers: answers(),
    ai_written: false,
    ai_at: null,
    note: "AI couldn't write the draft. Draft it again, or write the answers yourself.",
    ...over,
  })
}

/** AI's two lines for Wednesday: one in a box it may write in, one beside a box it may not. */
export const LATER_LINES = {
  wins: 'Sample Labs asked for a floor plan.',
  help: 'Ask Priya for the Sample Health drawings.',
} as const

/**
 * A report AI fills in during the week (PLAN-V41 T3-6), on a Wednesday evening: two of its boxes
 * hold AI's own lines. In the third the person wrote their own, so AI's line waits beside it.
 */
export function dailyReport(over: Partial<WeeklyReport> = {}): WeeklyReport {
  const wins = ['Northwind agreed to a first meeting.', LATER_LINES.wins]
  return report({
    answers: [
      {
        key: 'wins',
        question: QUESTIONS.wins,
        text: wins.join('\n'),
        ai_lines: wins,
        waiting: [],
      },
      {
        key: 'help',
        question: QUESTIONS.help,
        text: 'A price for the Perth floor.',
        ai_lines: [],
        waiting: [LATER_LINES.help],
      },
      {
        key: 'focus',
        question: QUESTIONS.focus,
        text: AI_LINES.focus.join('\n'),
        ai_lines: AI_LINES.focus,
        waiting: [],
      },
    ],
    daily_only: true,
    added_today: 2,
    ai_at: '2026-12-09T06:00:20Z',
    counted_at: '2026-12-09T06:00:05Z',
    drafted_at: null,
    edited_at: '2026-12-08T03:00:00Z',
    ...over,
  })
}

/** A sent report: read-only, with when it was sent. */
export function sentReport(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return report({
    status: 'sent',
    can_edit: false,
    can_send: false,
    can_draft: false,
    edited_at: '2026-12-11T03:10:00Z',
    sent_at: '2026-12-11T03:14:00Z',
    ...over,
  })
}

/** The week the page opens on, as the server picks it: last week's while it isn't sent. */
export function opensOn(reports: readonly WeeklyReport[]): string {
  const last = reports.find((one) => one.week_start === LAST_WEEK)
  return last && last.status !== 'sent' ? LAST_WEEK : THIS_WEEK
}

/** My weeks: this week's report by default. */
export function weeks(over: Partial<WeeklyReports> = {}): WeeklyReports {
  const reports = over.reports ?? [report()]
  return {
    week_start: THIS_WEEK,
    week_end: sundayOf(THIS_WEEK),
    opens_on: opensOn(reports),
    gets_report: true,
    why_not: null,
    can_draft: true,
    reports,
    total: reports.length,
    limit: 10,
    offset: 0,
    ...over,
  }
}

/** A week in numbers, counted now: on Friday, against last week up to this morning's copy. */
export function weekNumbersNow(over: Partial<WeekNumbersNow> = {}): WeekNumbersNow {
  const weekStart = over.week_start ?? THIS_WEEK
  return {
    week_start: weekStart,
    week_end: sundayOf(weekStart),
    numbers: numbers(),
    change: { calls: 8, first_meetings: 0, pre_reads_sent: -1, until: '2026-12-10T19:04:00Z' },
    ...over,
  }
}

/** Someone the weekly report is switched off for. */
export function notOnList(over: Partial<WeeklyReports> = {}): WeeklyReports {
  return weeks({
    gets_report: false,
    why_not: 'Your weekly report is switched off. The Platform admin can switch it on.',
    can_draft: false,
    reports: [],
    ...over,
  })
}

// --- Reporting's past weeks ----------------------------------------------------------------------

export function teamReport(over: Partial<TeamReport> = {}): TeamReport {
  const sent = over.sent ?? true
  return {
    id: reportId(THIS_WEEK),
    person: 'Jo Sample',
    sent,
    sent_at: sent ? '2026-12-11T03:14:00Z' : null,
    numbers: numbers(),
    answers: sent
      ? KEYS.map((key) => ({
          key,
          question: QUESTIONS[key],
          text: AI_LINES[key].join('\n'),
        }))
      : [],
    ...over,
  }
}

/** The ids of the two people's reports in `teamWeek`, as a summary's lines name them. */
const JO = '00000000-0000-4000-8000-0000000000a1'
const PAT = '00000000-0000-4000-8000-0000000000a2'

/** The team's summary of a week (PLAN-V41 T3-7), written on the Monday after the tests' week. */
export function teamSummary(over: Partial<TeamSummary> = {}): TeamSummary {
  return {
    wins: [
      { text: 'Northwind agreed to a first meeting.', reports: [JO], people: ['Jo Sample'] },
      {
        text: 'Sample Labs and Sample Health both asked for a floor plan.',
        reports: [JO, PAT],
        people: ['Jo Sample', 'Pat Sample'],
      },
    ],
    help: [
      {
        text: 'A price guide for small floors is missing.',
        reports: [PAT],
        people: ['Pat Sample'],
      },
    ],
    focus: [
      { text: 'Send Sample Labs its floor plan.', reports: [PAT], people: ['Pat Sample'] },
      { text: 'Book the Northwind site visit.', reports: [JO], people: ['Jo Sample'] },
    ],
    from_reports: 7,
    of_reports: 9,
    written_at: '2026-12-13T23:56:00Z',
    writing: false,
    note: null,
    ...over,
  }
}

/** A week's summary before AI has written one: no lines, and the server's line on why. */
export function noSummary(note: string | null, over: Partial<TeamSummary> = {}): TeamSummary {
  return teamSummary({
    wins: [],
    help: [],
    focus: [],
    from_reports: 0,
    written_at: null,
    note,
    ...over,
  })
}

export function teamWeek(over: Partial<TeamWeek> = {}): TeamWeek {
  const weekStart = over.week_start ?? THIS_WEEK
  const reports = over.reports ?? [
    teamReport({ id: JO }),
    teamReport({
      id: PAT,
      person: 'Pat Sample',
      sent: false,
      numbers: numbers({ calls: 4, first_meetings: 0, pre_reads_sent: 0, deals_moved: 1 }),
    }),
  ]
  return {
    week_start: weekStart,
    week_end: sundayOf(weekStart),
    due_at: dueAt(weekStart),
    people: reports.length,
    sent: reports.filter((one) => one.sent).length,
    change: null,
    summary: null,
    reports,
    ...over,
  }
}

export function teamWeeks(over: Partial<TeamWeeks> = {}): TeamWeeks {
  const all = over.weeks ?? [teamWeek(), teamWeek({ week_start: LAST_WEEK })]
  return { weeks: all, total: all.length, limit: 4, offset: 0, ...over }
}
