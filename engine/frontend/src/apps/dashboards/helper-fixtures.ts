/**
 * Made-up answers for Reporting's AI helpers in tests (PLAN-V35 T5-5, T5-6): Ask your numbers'
 * list and each status of an answer, and Leads that worked before and after it has enough months.
 * In the shapes and the words the backend sends (`apps/dashboards/ask.py`, `leads_worked.py`).
 */
import type {
  LeadsWorked,
  LeadsWorkedGroup,
  NumbersAnswer,
  NumbersAsk,
  NumbersList,
  NumbersQuestion,
} from '@/api/hooks/report-helpers'

export const QUESTIONS: NumbersQuestion[] = [
  {
    key: 'bd.answer',
    words: 'Are we booking enough first meetings, and where do leads stall?',
    report: 'BD pipeline',
  },
  {
    key: 'bd.first_meetings',
    words: 'How many first meetings have we booked?',
    report: 'BD pipeline',
  },
  { key: 'bd.calls_made', words: 'How many calls have we made?', report: 'BD pipeline' },
  {
    key: 'sales.won_quarter',
    words: 'How much have we won this quarter?',
    report: 'Sales pipeline',
  },
  { key: 'sales.pipeline_cover', words: 'What is our pipeline cover?', report: 'Sales pipeline' },
]

/** Switched on, for someone with a HubSpot user. */
export const NUMBERS_LIST: NumbersList = {
  title: 'Ask your numbers',
  lead: 'I can answer questions like…',
  enabled: true,
  note: null,
  questions: QUESTIONS,
  just_me: true,
  text_max: 300,
}

/** Switched off, as it starts: no questions, and why. */
export const NUMBERS_OFF: NumbersList = {
  ...NUMBERS_LIST,
  enabled: false,
  note: 'Ask your numbers is switched off. An admin can switch it on in Admin, Settings.',
  questions: [],
}

const NOTHING: NumbersAnswer = {
  status: 'failed',
  text: '',
  question: null,
  asked: null,
  name: null,
  value_text: null,
  period: null,
  scope: null,
  when: null,
  lines: [],
  report: null,
  link: null,
  can_answer: [],
  ai_picked: false,
}

/** A number picked from the list: code counted it, and AI was never asked. */
export const ANSWERED: NumbersAnswer = {
  ...NOTHING,
  status: 'answered',
  text: 'First meetings booked: 3. Last 30 days, for the whole team.',
  question: 'bd.first_meetings',
  asked: 'How many first meetings have we booked?',
  name: 'First meetings booked',
  value_text: '3',
  period: 'Last 30 days',
  scope: 'team',
  when: 'now',
  lines: ['Target 8: 4 a rep a month, 2 reps.', 'Up 3 on the 30 days before.', 'Behind.'],
  report: 'BD pipeline',
  link: '/reporting/bd',
  can_answer: QUESTIONS,
}

/** The same number for the asker alone, as it stood a week ago. */
export const ANSWERED_MINE_THEN: NumbersAnswer = {
  ...ANSWERED,
  text: 'First meetings booked a week ago: 1. Today: 2. For you.',
  value_text: '1',
  scope: 'me',
  when: 'week_ago',
  lines: [],
  link: '/reporting/bd?scope=me',
}

/** A typed question AI matched to one on the list. */
export const ANSWERED_BY_AI: NumbersAnswer = {
  ...ANSWERED,
  text: 'Calls made: 4. Last 7 days, for the whole team.',
  question: 'bd.calls_made',
  asked: 'How many calls have we made?',
  name: 'Calls made',
  value_text: '4',
  period: 'Last 7 days',
  lines: ['Target 28: 14 a rep a week, 2 reps.', 'Up 2 on the 7 days before.', 'Behind.'],
  ai_picked: true,
}

/** A report's own question: its answer line, with no number of its own. */
export const ANSWERED_LINE: NumbersAnswer = {
  ...ANSWERED,
  text: 'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
  question: 'bd.answer',
  asked: 'Are we booking enough first meetings, and where do leads stall?',
  name: null,
  value_text: null,
  period: null,
  lines: [],
}

export const NOT_ON_LIST: NumbersAnswer = {
  ...NOTHING,
  status: 'not_on_list',
  text: "I can't answer that yet. Pick one of the questions I can answer.",
  can_answer: QUESTIONS,
}

export const NO_ACCESS: NumbersAnswer = {
  ...NOTHING,
  status: 'no_access',
  text: "You don't have access to Reporting. A Platform admin can tick a report for you in People.",
}

export const OFF: NumbersAnswer = {
  ...NOTHING,
  status: 'off',
  text: 'Ask your numbers is switched off. An admin can switch it on in Admin, Settings.',
}

export const LIMIT: NumbersAnswer = {
  ...NOTHING,
  status: 'limit',
  text: 'That is a lot of questions at once. Wait a minute, or pick one below.',
  can_answer: QUESTIONS,
}

export const FAILED: NumbersAnswer = {
  ...NOTHING,
  status: 'failed',
  text: "I couldn't count that just now. Try again in a minute, or open the report.",
  report: 'BD pipeline',
  link: '/reporting/bd',
}

/** What the fake server answers for Reporting's helpers. */
export interface HelperAnswers {
  /** `GET /dashboards/ask`. Left out: switched off. */
  list?: NumbersList | Response
  /**
   * `POST /dashboards/ask`. `stall`: it never answers, to see the wait. A function gets what was
   * asked. Left out: a picked question is answered, and typed words aren't on the list.
   */
  answer?: NumbersAnswer | Response | 'stall' | ((asked: NumbersAsk) => NumbersAnswer | Response)
  /** `GET /dashboards/bd/leads-worked`. Left out: not enough months yet. */
  leadsWorked?: LeadsWorked | Response
}

/** One question's answer, as the fake server gives it. */
export function answerFor(
  helpers: HelperAnswers,
  body: unknown,
): NumbersAnswer | Response | Promise<Response> {
  const asked = (body ?? {}) as NumbersAsk
  const { answer } = helpers
  if (answer === 'stall') return new Promise<Response>(() => undefined)
  if (typeof answer === 'function') return answer(asked)
  if (answer !== undefined) return answer
  if (!asked.question) return NOT_ON_LIST
  const question = QUESTIONS.find((one) => one.key === asked.question)
  return question
    ? {
        ...ANSWERED,
        question: question.key,
        asked: question.words,
        report: question.report,
        scope: asked.scope ?? 'team',
        when: asked.when ?? 'now',
      }
    : NOT_ON_LIST
}

function group(
  key: string,
  label: string,
  sent: number,
  met: number,
  deals: number,
  extra: Partial<LeadsWorkedGroup> = {},
): LeadsWorkedGroup {
  const enough = sent >= 5
  const share = enough ? Math.round((met / sent) * 100) : null
  return {
    key,
    label,
    sent,
    met,
    deals,
    enough,
    met_share: share === null ? null : share.toFixed(1),
    met_share_text: share === null ? null : `${share.toString()}%`,
    note: enough ? null : `Only ${sent.toString()} leads: too few to judge.`,
    best: false,
    ...extra,
  }
}

const HOW =
  'Counts the leads the Lead Finder sent to HubSpot, by what found them. A lead worked when its company had a meeting, or a deal opened, within 4 weeks of being sent. Each month counts the leads sent two months before, so each has had its 4 weeks. A group with fewer than 5 leads is too few to judge.'

/** Four months saved: the counts, AI's three lines, and what to look for more. */
export const LEADS_READY: LeadsWorked = {
  title: 'Leads that worked',
  status: 'ready',
  status_words: null,
  months: 4,
  months_needed: 3,
  first_month: '2026-07-01',
  last_month: '2026-10-01',
  period_words: 'July 2026 to October 2026',
  sent: 56,
  met: 15,
  deals: 3,
  lines: [
    '56 leads went to HubSpot in July 2026 to October 2026: 15 had a meeting within 4 weeks, and 3 a deal.',
    'Fast growth and Web search brought the most meetings.',
    'Look for more companies that are growing fast, and read the small groups with care.',
  ],
  ai_written: true,
  reason: null,
  made_at: '2026-12-01T07:15:00+11:00',
  by_source: [
    group('web', 'Web search', 30, 12, 3, { best: true }),
    group('property_daily', 'Property Daily', 21, 3, 0),
    group('newsletter', 'Newsletters', 3, 0, 0),
  ],
  by_sign: [
    group('fast_growth', 'Fast growth', 23, 11, 3, { best: true }),
    group('lease_ending', 'Lease ending', 21, 4, 0),
    group('new_ceo', 'New CEO', 2, 2, 0),
  ],
  by_industry: [],
  look_for: [
    { by: 'sign', key: 'fast_growth', label: 'Fast growth' },
    { by: 'source', key: 'web', label: 'Web search' },
  ],
  how: HOW,
  min_leads: 5,
  within_days: 28,
  link: '/reporting/bd',
}

/** One month saved of the three it needs: nothing is ranked yet. */
export const LEADS_NOT_ENOUGH: LeadsWorked = {
  ...LEADS_READY,
  status: 'not_enough',
  status_words: 'Not enough data yet',
  months: 1,
  first_month: '2026-10-01',
  period_words: 'October 2026',
  sent: 9,
  met: 2,
  deals: 0,
  lines: ['Not enough data yet: 1 of the 3 months it needs is counted.'],
  ai_written: false,
  by_source: [group('web', 'Web search', 9, 2, 0)],
  by_sign: [],
  by_industry: [],
  look_for: [],
}
