/**
 * The Ops report's sample (PLAN-V35 T4-4), as the server counts it (`apps/dashboards/ops.py`): six
 * open jobs, four on time, one over budget, four variations waiting. Made-up names only. Kept
 * apart from `fixtures.ts`, which the other reports' tests share.
 *
 * A card's `value_text` is its number alone ("4", "A$12K"): "4 of 6" is the number and its target.
 * `OPS` is the report as someone who can open Jobs gets it; `opsForReader` makes the one the
 * server sends anyone else (`ops.for_reader`): no address into Ops, and no "Click ..." sentence.
 */
import type {
  DashboardBar,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardProgressBar,
  DashboardRow,
} from '@/api/types'
import { BD, COUNTED_AT, FIRST_MEETINGS, OVERVIEW, SALES, WON_QUARTER } from './fixtures'

/** A card as Ops sends it: no weekly history, so no change and no trend, and its list's address. */
function card(
  fields: Pick<
    DashboardKpi,
    'key' | 'name' | 'meaning' | 'unit' | 'value' | 'value_text' | 'link'
  > &
    Partial<DashboardKpi>,
): DashboardKpi {
  return {
    period: null,
    target: null,
    target_line: null,
    pace: null,
    pace_line: null,
    change: null,
    change_line: null,
    trend: [],
    status: null,
    status_word: null,
    amber: false,
    note: null,
    headline: false,
    module: null,
    why: null,
    risk_value: null,
    risk_line: null,
    lit: false,
    to_go_line: null,
    target_hit: false,
    ...fields,
  }
}

export const JOBS_ON_TIME: DashboardKpi = card({
  key: 'jobs_on_time',
  name: 'Jobs on time',
  meaning: 'Open jobs still expected by their agreed handover date',
  unit: 'count',
  value: '4',
  value_text: '4',
  target: '6',
  target_line: 'All 6 open jobs on time',
  status: 'behind',
  status_word: 'Behind',
  amber: true,
  note: '1 has no agreed handover date yet, so it counts as on time.',
  headline: true,
  lit: true,
  link: '/ops/jobs?open=true&late=false',
})

export const JOBS_OVER_BUDGET: DashboardKpi = card({
  key: 'jobs_over_budget',
  name: 'Jobs over budget',
  meaning: 'Open jobs that have spent more than their budget with the approved variations',
  unit: 'count',
  value: '1',
  value_text: '1',
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: 'A$20K over in all.',
  link: '/ops/jobs?open=true&over_budget=true',
})

export const VARIATIONS_WAITING: DashboardKpi = card({
  key: 'variations_waiting',
  name: 'Variations waiting',
  meaning: 'Sent to the client, and not approved or declined yet',
  unit: 'aud',
  value: '12000',
  value_text: 'A$12K',
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: '4 variations. The oldest has waited 27 days.',
  link: '/ops/jobs?variations_waiting=true',
})

export const HANDOVERS_MONTH: DashboardKpi = card({
  key: 'handovers_month',
  name: 'Handovers this month',
  meaning: 'Jobs handed over this month, out of those and the open jobs due this month',
  period: 'December 2026',
  unit: 'count',
  value: '1',
  value_text: '1',
  // Done, out of done or due this month. It has no status.
  target: '5',
  target_line: '5 this month: 1 done, 4 due',
  link: '/ops/jobs?handover_from=2026-12-01&handover_to=2026-12-31',
})

/** A stage's bar: how many open jobs are there, and the Jobs list with that stage picked. */
function stageBar(key: string, label: string, count: number): DashboardBar {
  return {
    key,
    label,
    value: count.toString(),
    value_text: count.toString(),
    target: null,
    status: null,
    you: false,
    rows: [],
    rows_total: 0,
    link: `/ops/jobs?stage=${key}`,
  }
}

/** The stages in the order a job goes through them, not by name. */
export const STAGE_BARS: DashboardBar[] = [
  stageBar('design_approvals', 'Design and approvals', 1),
  stageBar('ordering', 'Ordering', 1),
  stageBar('on_site', 'On site', 2),
  stageBar('handover', 'Handover', 2),
]

export const PROGRESS_BARS: DashboardProgressBar[] = [
  {
    key: 'a',
    label: 'Northwind',
    detail: 'Level 3, 1 Sample Street, Melbourne',
    spent_share: '80.0',
    spent_text: 'A$1M of A$1.25M',
    percent_done: 60,
    gap: '20.0',
    ahead: true,
    over_budget: false,
    line: '80% of the budget spent, 60% of the work done',
    link: '/ops/jobs?job=a',
  },
  {
    key: 'b',
    label: 'Sample Logistics Pty Ltd',
    detail: null,
    spent_share: '104.2',
    spent_text: 'A$500K of A$480K',
    percent_done: 95,
    gap: '9.2',
    ahead: true,
    over_budget: true,
    line: '104% of the budget spent, 95% of the work done',
    link: '/ops/jobs?job=b',
  },
  {
    key: 'f',
    label: 'Sample Bakery',
    detail: null,
    spent_share: '100.0',
    spent_text: 'A$100K of A$100K',
    percent_done: 100,
    gap: '0.0',
    ahead: false,
    over_budget: false,
    line: '100% of the budget spent, 100% of the work done',
    link: '/ops/jobs?job=f',
  },
  {
    key: 'd',
    label: 'Sample Legal',
    detail: null,
    spent_share: '0.0',
    spent_text: 'A$0 of A$200K',
    percent_done: 0,
    gap: '0.0',
    ahead: false,
    over_budget: false,
    line: '0% of the budget spent, 0% of the work done',
    link: '/ops/jobs?job=d',
  },
  {
    key: 'e',
    label: 'Sample Dental',
    detail: null,
    spent_share: '30.0',
    spent_text: 'A$90K of A$300K',
    percent_done: 50,
    gap: '-20.0',
    ahead: false,
    over_budget: false,
    line: '30% of the budget spent, 50% of the work done',
    link: '/ops/jobs?job=e',
  },
]

/** A job's row: named by its client, with its project manager, and its own page in Ops. */
function jobRow(
  key: string,
  client: string,
  line: string,
  jobId: string,
  manager: string | null = null,
  hubspotId = '',
): DashboardRow {
  const kind = key.split(':')[0] as DashboardRow['kind']
  return {
    key,
    kind,
    company: {
      hubspot_id: hubspotId,
      name: client,
      hubspot_url: null,
      link: `/ops/jobs?job=${jobId}`,
    },
    owner_id: null,
    owner: manager,
    line,
    at: null,
    meeting_id: null,
    contact_id: null,
    deal_id: null,
    form_id: null,
    actions: [],
    deal: null,
    module: null,
  }
}

export const OPS_ROWS: DashboardRow[] = [
  jobRow(
    'handover_due:b',
    'Sample Logistics Pty Ltd',
    'Handover due Fri 4 Dec. 95% done, at Handover.',
    'b',
    'Pat Sample',
  ),
  jobRow(
    'late_job:a',
    'Northwind',
    '5 days late. Agreed 18 Dec, now expected 23 Dec.',
    'a',
    'Jo Sample',
    '301',
  ),
  jobRow('variation_waiting:v4', 'Sample Vets', 'Variation waiting 27 days. A$2,000.', 'g'),
  jobRow('handover_due:f', 'Sample Bakery', 'Handover due Tue 8 Dec. 100% done, at Handover.', 'f'),
  jobRow('late_job:c', 'Sample Freight', '2 days late. Agreed 30 Nov, not handed over yet.', 'c'),
  jobRow(
    'variation_waiting:v1',
    'Northwind',
    'Variation waiting 22 days. A$12K.',
    'a',
    'Jo Sample',
    '301',
  ),
  jobRow(
    'variation_waiting:v2',
    'Northwind',
    'Variation waiting 4 days. A$3,000.',
    'a',
    'Jo Sample',
    '301',
  ),
  jobRow('variation_waiting:v3', 'Sample Dental', 'Variation waiting 1 day. -A$5,000.', 'e'),
]

/** How to read each chart, and how to open what it shows: the second only with the Ops tick. */
export const STAGES_READ = 'Each bar is the open jobs at that stage.'
export const PROGRESS_READ =
  'Each job has two bars: the share of its budget spent, and the share of the work done. Where the money runs ahead of the work, look at the job.'

export const OPS_NOTICE =
  "1 open job has no budget yet, so it can't be over budget and isn't on the budget chart. Add the budget in Ops."

export const OPS: DashboardOut = {
  key: 'ops',
  title: 'Ops',
  question: 'Are our jobs on time and on budget, and what needs us this week?',
  scope: 'team',
  // The whole team only: a job has a project manager, not a HubSpot owner.
  scopes: ['team'],
  answer: {
    verdict: 'Not yet',
    line: 'Not yet. 4 of 6 open jobs are on time. 1 is over budget. 2 handovers are due this week. 2 variations have waited 14 days or more.',
  },
  status: 'behind',
  status_word: 'Behind',
  amber: 3,
  kpis: [JOBS_ON_TIME, JOBS_OVER_BUDGET, VARIATIONS_WAITING, HANDOVERS_MONTH],
  charts: [
    {
      kind: 'bars',
      key: 'jobs_by_stage',
      title: 'Open jobs by stage',
      how_to_read: `${STAGES_READ} Click a bar to see them in Ops.`,
      bars: STAGE_BARS,
      target: null,
      target_line: null,
      more: 0,
    },
    {
      kind: 'progress',
      key: 'budget_against_work',
      title: 'Budget used against work done',
      how_to_read: `${PROGRESS_READ} Click a job to open it.`,
      bars: PROGRESS_BARS,
      more: 0,
    },
  ],
  do_next: OPS_ROWS,
  notices: [OPS_NOTICE],
  counted_at: COUNTED_AT,
}

/** No open jobs at all: nothing to count, and nothing needs anyone. */
export const OPS_EMPTY: DashboardOut = {
  ...OPS,
  answer: { verdict: null, line: 'No open jobs yet. A won deal makes one, or add a job in Ops.' },
  status: null,
  status_word: null,
  amber: 0,
  kpis: [
    card({
      ...JOBS_ON_TIME,
      value: null,
      value_text: 'No open jobs',
      target: null,
      target_line: null,
      status: null,
      status_word: null,
      amber: false,
      note: null,
      lit: false,
    }),
    card({
      ...JOBS_OVER_BUDGET,
      value: '0',
      value_text: '0',
      status: 'on_track',
      status_word: 'On track',
      amber: false,
      note: null,
    }),
    card({
      ...VARIATIONS_WAITING,
      value: '0',
      value_text: 'A$0',
      status: 'on_track',
      status_word: 'On track',
      amber: false,
      note: 'No variation is waiting.',
    }),
    card({
      ...HANDOVERS_MONTH,
      value: '0',
      value_text: '0',
      target: null,
      target_line: null,
      note: 'No handover is done or due this month.',
    }),
  ],
  charts: OPS.charts.map((chart) => ({ ...chart, bars: [] }) as DashboardOut['charts'][number]),
  do_next: [],
  notices: [],
}

export const OPS_MODULE: DashboardModule = {
  key: 'ops',
  title: 'Ops',
  question: OPS.question,
  status: 'behind',
  status_word: 'Behind',
  amber: 3,
  starred: false,
  headline_name: 'Jobs on time',
  headline_value: '4',
}

/** True for an address into Ops' Jobs: the list, or one job. */
function opensJobs(link: string | null | undefined): boolean {
  return link === '/ops/jobs' || (link?.startsWith('/ops/jobs?') ?? false)
}

/**
 * A report as the server sends it to someone who can't open Jobs (no Ops tick; `ops.for_reader`
 * in `apps/dashboards/ops.py`): the same numbers, with no address into Ops on a card, a bar, a
 * job or a row (nor the row's company id, so its name opens nothing), and each Ops chart read
 * without its "Click ..." sentence. It fits the Overview's Ops card and row too.
 */
export function opsForReader(dashboard: DashboardOut): DashboardOut {
  const read: Record<string, string> = {
    jobs_by_stage: STAGES_READ,
    budget_against_work: PROGRESS_READ,
  }
  return {
    ...dashboard,
    kpis: dashboard.kpis.map((kpi) => (opensJobs(kpi.link) ? { ...kpi, link: null } : kpi)),
    charts: dashboard.charts.map((chart) => {
      const howToRead = read[chart.key]
      if (howToRead === undefined) return chart
      if (chart.kind === 'bars') {
        return {
          ...chart,
          how_to_read: howToRead,
          bars: chart.bars.map((bar) => ({ ...bar, link: null })),
        }
      }
      if (chart.kind === 'progress') {
        return {
          ...chart,
          how_to_read: howToRead,
          bars: chart.bars.map((bar) => ({ ...bar, link: null })),
        }
      }
      return chart
    }),
    do_next: dashboard.do_next.map((row) =>
      opensJobs(row.company.link)
        ? { ...row, company: { ...row.company, link: null, hubspot_id: '' } }
        : row,
    ),
  }
}

/** The Ops report for someone with its tick and no Ops: what `GET /dashboards/ops` sends them. */
export const OPS_REPORT_ONLY: DashboardOut = opsForReader(OPS)

/** The Overview for someone with BD, Sales and Ops: one card for each, Ops' as the third. */
export const OVERVIEW_WITH_OPS: DashboardOut = {
  ...OVERVIEW,
  scopes: ['team', 'me'],
  kpis: [
    { ...FIRST_MEETINGS, module: 'bd', why: BD.answer.line, headline: true },
    { ...WON_QUARTER, module: 'sales', why: SALES.answer.line, headline: false },
    // One number is lit across the cards: BD's, the furthest behind.
    { ...JOBS_ON_TIME, module: 'ops', why: OPS.answer.line, headline: false, lit: false },
  ],
}
