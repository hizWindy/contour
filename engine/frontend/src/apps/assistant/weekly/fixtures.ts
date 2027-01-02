/**
 * Made-up weekly reports for the tests and the browser check (PLAN-V35 T5-2). No real company or
 * person: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample. The test week runs from
 * Monday 7 December to Sunday 13 December 2026.
 */
import type {
  TeamReport,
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

/** The Sunday of a week, by its Monday. */
function sundayOf(monday: string): string {
  const at = new Date(`${monday}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + 6)
  return at.toISOString().slice(0, 10)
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
  }))
}

/** The answers as AI drafted them, unchanged. */
export function aiAnswers(): WeeklyAnswer[] {
  return KEYS.map((key) => ({
    key,
    question: QUESTIONS[key],
    text: AI_LINES[key].join('\n'),
    ai_lines: AI_LINES[key],
  }))
}

/** A report AI drafted, ready to check: the usual one. */
export function report(over: Partial<WeeklyReport> = {}): WeeklyReport {
  const weekStart = over.week_start ?? THIS_WEEK
  return {
    id: reportId(weekStart),
    week_start: weekStart,
    week_end: sundayOf(weekStart),
    status: 'ready',
    stage: 2,
    steps: 2,
    numbers: numbers(),
    counted_at: '2026-12-10T22:02:00Z',
    answers: aiAnswers(),
    ai_written: true,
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
    note: 'AI drafting is switched off, so write the three answers yourself.',
    drafted_at: null,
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
    note: "AI couldn't write the draft. Draft it again, or write the answers yourself.",
    drafted_at: null,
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

/** My weeks: this week's report by default. */
export function weeks(over: Partial<WeeklyReports> = {}): WeeklyReports {
  const reports = over.reports ?? [report()]
  return {
    week_start: THIS_WEEK,
    week_end: sundayOf(THIS_WEEK),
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

export function teamWeek(over: Partial<TeamWeek> = {}): TeamWeek {
  const weekStart = over.week_start ?? THIS_WEEK
  const reports = over.reports ?? [
    teamReport({ id: '00000000-0000-4000-8000-0000000000a1' }),
    teamReport({
      id: '00000000-0000-4000-8000-0000000000a2',
      person: 'Pat Sample',
      sent: false,
      numbers: numbers({ calls: 4, first_meetings: 0, pre_reads_sent: 0, deals_moved: 1 }),
    }),
  ]
  return {
    week_start: weekStart,
    week_end: sundayOf(weekStart),
    people: reports.length,
    sent: reports.filter((one) => one.sent).length,
    change: null,
    reports,
    ...over,
  }
}

export function teamWeeks(over: Partial<TeamWeeks> = {}): TeamWeeks {
  const all = over.weeks ?? [teamWeek(), teamWeek({ week_start: LAST_WEEK })]
  return { weeks: all, total: all.length, limit: 4, offset: 0, ...over }
}
