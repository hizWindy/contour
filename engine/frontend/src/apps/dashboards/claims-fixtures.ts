/**
 * Made-up samples of the Claims report (PLAN-V35 T2-5), in the backend's own words and shapes
 * (`backend/apps/dashboards/claims.py`), and an Overview that gathers Claims and Ops too. Jo and
 * Sam Sample send the claims; no real person, company or bank.
 */
import type {
  DashboardBars,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardRow,
} from '@/api/types'
import { COUNTED_AT, FIRST_MEETINGS, OVERVIEW } from './fixtures'

export const CLAIM_ID = 'aaaaaaaa-0000-4000-8000-000000000001'
export const SECOND_CLAIM_ID = 'aaaaaaaa-0000-4000-8000-000000000002'

const APPROVE = '/finance/approve'

/** Finance's list for the approvers, with the filter each number counts (the server's links). */
export const CLAIM_LINKS = {
  days_to_repay: `${APPROVE}?status=paid&paid_days=30`,
  money_waiting: `${APPROVE}?status=sent&status=approved`,
  paid_this_month: `${APPROVE}?status=paid&paid_month=2026-12`,
  problems_to_check: `${APPROVE}?flag=any&status=sent&status=approved`,
  late: `${APPROVE}?status=sent&status=approved&age=8%2B`,
  travel: `${APPROVE}?category=travel&month=2026-12&status=sent&status=approved&status=paid`,
} as const

const NO_TREND: DashboardKpi['trend'] = FIRST_MEETINGS.trend.map((point) => ({
  day: point.day,
  value: null,
}))

/** A card with no target: a number, never a status. */
const PLAIN: DashboardKpi = {
  ...FIRST_MEETINGS,
  target: null,
  target_line: null,
  pace: null,
  pace_line: null,
  change: null,
  change_line: null,
  trend: NO_TREND,
  status: null,
  status_word: null,
  amber: false,
  note: null,
  headline: false,
  lit: false,
  to_go_line: null,
  target_hit: false,
}

export const DAYS_TO_REPAY: DashboardKpi = {
  ...PLAIN,
  key: 'days_to_repay',
  name: 'Days to repay',
  meaning: 'From sending a claim to being paid, the median',
  period: 'Last 30 days',
  unit: 'count',
  value: '4',
  value_text: '4 days',
  target: '7',
  target_line: 'Goal: 7 days or fewer',
  change: '-1',
  change_line: 'Down 1 on the 30 days before',
  status: 'on_track',
  status_word: 'On track',
  note: 'From 9 claims paid.',
  headline: true,
  // At or under its goal: the server marks it reached (fewer is better).
  target_hit: true,
  link: CLAIM_LINKS.days_to_repay,
}

export const MONEY_WAITING: DashboardKpi = {
  ...PLAIN,
  key: 'money_waiting',
  name: 'Money waiting',
  meaning: 'Claims sent or approved, and not paid yet',
  period: null,
  unit: 'aud',
  value: '1240.00',
  value_text: 'A$1,240',
  note: '12 claims: 8 to approve, 4 approved and not paid.',
  link: CLAIM_LINKS.money_waiting,
}

export const PAID_THIS_MONTH: DashboardKpi = {
  ...PLAIN,
  key: 'paid_this_month',
  name: 'Paid this month',
  meaning: 'Claims paid, by their pay date',
  period: 'This month',
  unit: 'aud',
  value: '310.00',
  value_text: 'A$310',
  change: '120.00',
  change_line: 'Up A$120 on the same point last month',
  note: '2 claims.',
  link: CLAIM_LINKS.paid_this_month,
}

export const PROBLEMS_TO_CHECK: DashboardKpi = {
  ...PLAIN,
  key: 'problems_to_check',
  name: 'Problems to check',
  meaning: 'Not paid yet, with no receipt, over A$500, or waiting 8 days or more',
  period: null,
  unit: 'count',
  value: '3',
  value_text: '3',
  // A count of problems: its target is none (the backend's `problems` rule).
  target: '0',
  target_line: 'Target: none',
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: '2 no receipt, 1 waiting 8 days.',
  link: CLAIM_LINKS.problems_to_check,
}

export const WAITING_BY_AGE: DashboardBars = {
  kind: 'bars',
  key: 'waiting_by_age',
  title: 'Money waiting, by how long',
  how_to_read:
    'Each bar is the money in claims that are sent or approved and not paid yet, by the days since each was sent. The last bar should be empty: those have waited 8 days or more. Click a bar to open its claims in Finance.',
  bars: [
    {
      key: '0-2',
      label: '0 to 2 days',
      value: '640.00',
      value_text: 'A$640',
      target: null,
      status: null,
      rows_total: 7,
      link: `${APPROVE}?status=sent&status=approved&age=0-2`,
    },
    {
      key: '3-7',
      label: '3 to 7 days',
      value: '420.00',
      value_text: 'A$420',
      target: null,
      status: null,
      rows_total: 4,
      link: `${APPROVE}?status=sent&status=approved&age=3-7`,
    },
    {
      key: '8+',
      label: '8 days or more',
      value: '180.00',
      value_text: 'A$180',
      target: null,
      status: 'needs_you',
      rows_total: 1,
      link: CLAIM_LINKS.late,
    },
  ],
  target: null,
  target_line: null,
  more: 0,
}

export const SPEND_BY_CATEGORY: DashboardBars = {
  kind: 'bars',
  key: 'spend_by_category',
  title: 'Spend by category',
  how_to_read:
    'Each bar is what was spent in a category this month, by the day of the spend, beside last month. It counts claims that are sent, approved or paid. Click a bar to open its claims in Finance.',
  bars: [
    {
      key: 'travel',
      label: 'Travel and parking',
      value: '820.00',
      value_text: 'A$820',
      target: null,
      status: null,
      rows_total: 6,
      link: CLAIM_LINKS.travel,
      previous: '610.00',
      previous_text: 'A$610',
    },
    {
      key: 'meals',
      label: 'Meals and entertainment',
      value: '240.00',
      value_text: 'A$240',
      target: null,
      status: null,
      rows_total: 3,
      link: `${APPROVE}?category=meals&month=2026-12&status=sent&status=approved&status=paid`,
      previous: '0.00',
      previous_text: 'A$0',
    },
  ],
  target: null,
  target_line: null,
  more: 0,
  value_label: 'December',
  previous_label: 'November',
}

function claimRow(id: string, name: string, personId: string, line: string): DashboardRow {
  return {
    key: `claim:${id}`,
    kind: 'claim',
    company: { hubspot_id: '', name, hubspot_url: null, link: `${APPROVE}?claim=${id}` },
    owner_id: null,
    owner: null,
    line,
    at: '2026-11-24T00:00:00Z',
    meeting_id: null,
    contact_id: null,
    deal_id: null,
    form_id: null,
    actions: [],
    person_id: personId,
  }
}

export const LATE_CLAIM_ROW = claimRow(
  CLAIM_ID,
  'Jo Sample',
  '11111111-2222-3333-4444-555555555555',
  'A$180.00 for Travel and parking, sent 9 days ago. Waiting 8 days.',
)

export const NEW_CLAIM_ROW = claimRow(
  SECOND_CLAIM_ID,
  'Sam Sample',
  '33333333-4444-5555-6666-777777777777',
  'A$84.50 for Meals and entertainment, sent yesterday.',
)

export const CLAIMS: DashboardOut = {
  key: 'claims',
  title: 'Claims',
  question: 'Are staff paid back quickly, and is the spending within policy?',
  scope: 'team',
  scopes: ['team'],
  answer: {
    verdict: 'Mostly',
    line: 'Mostly. Claims paid in the last 30 days took 4 days, against a goal of 7. A$1,240 is waiting in 12 claims. 3 claims need a check.',
  },
  status: 'on_track',
  status_word: 'On track',
  amber: 1,
  kpis: [DAYS_TO_REPAY, MONEY_WAITING, PAID_THIS_MONTH, PROBLEMS_TO_CHECK],
  charts: [WAITING_BY_AGE, SPEND_BY_CATEGORY],
  do_next: [LATE_CLAIM_ROW, NEW_CLAIM_ROW],
  notices: [],
  counted_at: COUNTED_AT,
}

/** Claims with nothing to count yet: no claim sent, none paid. */
export const CLAIMS_EMPTY: DashboardOut = {
  ...CLAIMS,
  answer: {
    verdict: null,
    line: 'No claim was paid in the last 30 days. No claim is waiting.',
  },
  status: null,
  status_word: null,
  amber: 0,
  kpis: [
    {
      ...DAYS_TO_REPAY,
      value: null,
      value_text: 'None yet',
      target_hit: false,
      change: null,
      change_line: null,
      status: null,
      status_word: null,
      note: 'No claim was paid in the last 30 days.',
    },
    { ...MONEY_WAITING, value: '0.00', value_text: 'A$0', note: 'No claim is waiting.' },
    {
      ...PAID_THIS_MONTH,
      value: '0.00',
      value_text: 'A$0',
      change: null,
      change_line: null,
      note: null,
    },
    {
      ...PROBLEMS_TO_CHECK,
      value: '0',
      value_text: '0',
      status: 'on_track',
      status_word: 'On track',
      amber: false,
      note: null,
    },
  ],
  charts: [
    {
      ...WAITING_BY_AGE,
      bars: WAITING_BY_AGE.bars.map((bar) => ({
        ...bar,
        value: '0.00',
        value_text: 'A$0',
        status: null,
        rows_total: 0,
      })),
    },
    { ...SPEND_BY_CATEGORY, bars: [] },
  ],
  do_next: [],
}

export const CLAIMS_MODULE: DashboardModule = {
  key: 'claims',
  title: 'Claims',
  question: CLAIMS.question,
  status: 'on_track',
  status_word: 'On track',
  amber: 1,
  starred: false,
  headline_name: 'Days to repay',
  headline_value: '4 days',
}

/** Ops' line in the list of reports: its own view comes with the Ops tab (PLAN-V35 Part 4). */
export const OPS_MODULE: DashboardModule = {
  key: 'ops',
  title: 'Ops',
  question: 'Are the jobs on time, and which one needs a hand?',
  status: 'watch',
  status_word: 'Watch',
  amber: 1,
  starred: false,
  headline_name: 'Jobs on time',
  headline_value: '7 of 9',
}

const JOBS_ON_TIME: DashboardKpi = {
  ...PLAIN,
  key: 'jobs_on_time',
  name: 'Jobs on time',
  meaning: 'Jobs under way that are on or ahead of their dates',
  period: null,
  unit: 'count',
  value: '7',
  value_text: '7 of 9',
  status: 'watch',
  status_word: 'Watch',
  amber: true,
}

/** The Overview for someone with the Claims and Ops ticks too: a card for each, after BD and Sales. */
export const OVERVIEW_WITH_CLAIMS: DashboardOut = {
  ...OVERVIEW,
  kpis: [
    ...OVERVIEW.kpis,
    { ...JOBS_ON_TIME, module: 'ops', why: 'Mostly. 7 of 9 jobs are on time.', headline: false },
    { ...DAYS_TO_REPAY, module: 'claims', why: CLAIMS.answer.line, headline: false },
  ],
}
