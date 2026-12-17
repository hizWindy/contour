/**
 * The Strategy meeting report's sample (PLAN-V38 T7-1), as the server counts it
 * (`apps/dashboards/strategy.py`, from its test's made-up meetings): this quarter's key projects add
 * up to A$3.3M, down A$300K since the meeting on 15 Dec; 2 dates slipped since then, 1 out of this
 * quarter; 6 of 8 actions from the last 4 meetings were done on time; 7 of 9 updates were ready at
 * the last meeting. Made-up names only. Kept apart from `fixtures.ts`, which the other reports'
 * tests share.
 *
 * `STRATEGY` is the report as someone who can open the Strategy meeting tab gets it;
 * `strategyForReader` makes the one the server sends anyone else (`strategy.for_reader`): no
 * address into the tab, and no "Click ..." sentence.
 */
import type {
  DashboardBar,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardRow,
} from '@/api/types'
import { BD, COUNTED_AT, FIRST_MEETINGS, OVERVIEW, SALES, WON_QUARTER } from './fixtures'

/** A card as the report sends it: the meetings keep no weekly history, so no trend. */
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

export const QUARTER_TOTAL: DashboardKpi = card({
  key: 'quarter_total',
  name: 'This quarter, BD and CR',
  meaning:
    "The key projects' value, Business development and Client relations together, as Key projects adds it up",
  period: 'Oct to Dec 2026',
  unit: 'aud',
  value: '3300000',
  value_text: 'A$3.3M',
  change: '-300000',
  change_line: 'Down A$300K since 15 Dec',
  note: '3 projects, 1 with no value.',
  headline: true,
  link: '/strategy-meeting',
})

export const DATES_SLIPPED: DashboardKpi = card({
  key: 'dates_slipped',
  name: 'Dates slipped',
  meaning: 'Key projects whose date moved later',
  period: 'Since 15 Dec',
  unit: 'count',
  value: '2',
  value_text: '2',
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: '1 of them left this quarter.',
  link: '/strategy-meeting?changed=1',
})

export const ACTIONS_ON_TIME: DashboardKpi = card({
  key: 'actions_on_time',
  name: 'Actions done on time',
  meaning: 'Actions done by their day, out of those done or past their day',
  period: 'Last 4 meetings',
  unit: 'count',
  value: '6',
  value_text: '6',
  target: '8',
  target_line: 'All 8 done on time',
  status: 'behind',
  status_word: 'Behind',
  amber: true,
  note: '2 are open and past their day.',
  lit: true,
  link: '/strategy-meeting/actions?view=everyone',
})

export const UPDATES_READY: DashboardKpi = card({
  key: 'updates_ready',
  name: 'Updates ready',
  meaning: 'Key projects whose update was ready at the start',
  period: 'Meeting on 15 Dec',
  unit: 'count',
  value: '7',
  value_text: '7',
  target: '9',
  target_line: 'All 9 ready',
  status: 'behind',
  status_word: 'Behind',
  amber: true,
  link: '/strategy-meeting/updates?tab=team',
})

/** A bar that opens a page of the tab. */
function bar(key: string, label: string, value: string, valueText: string, link: string) {
  return {
    key,
    label,
    value,
    value_text: valueText,
    target: null,
    status: null,
    you: false,
    rows: [],
    rows_total: 0,
    link,
    previous: null,
    previous_text: null,
  } satisfies DashboardBar
}

export const SECTION_BARS: DashboardBar[] = [
  bar('bd_now', 'BD · handover/strategy this quarter', '2100000', 'A$2.1M', '/strategy-meeting'),
  bar('bd_next', 'BD · handover/strategy next quarter', '0', 'A$0', '/strategy-meeting'),
  bar('bd_focus', 'BD · focus follow-up', '3000000', 'A$3M', '/strategy-meeting'),
  bar('cr_now', 'CR · contract this quarter', '1200000', 'A$1.2M', '/strategy-meeting?tab=cr'),
  bar('cr_next', 'CR · contract next quarter', '850000', 'A$850K', '/strategy-meeting?tab=cr'),
]

export const SLIPPED_BARS: DashboardBar[] = [
  bar('p11', 'Northwind store', '57', '57 days later', '/strategy-meeting?project=p11&tab=cr'),
  bar('p9', 'Northwind fit-out', '10', '10 days later', '/strategy-meeting?project=p9'),
]

/** A row: named by its project, with its owner, opening its project or everyone's Actions. */
function row(key: string, name: string, line: string, link: string, owner: string): DashboardRow {
  const kind = key.split(':')[0] as DashboardRow['kind']
  return {
    key,
    kind,
    company: { hubspot_id: '', name, hubspot_url: null, link },
    owner_id: null,
    owner,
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

export const STRATEGY_ROWS: DashboardRow[] = [
  row(
    'slipped_project:p11',
    'Northwind store',
    'Date moved from 20 Dec to 15 Feb: 57 days later. It left this quarter.',
    '/strategy-meeting?project=p11&tab=cr',
    'Sam Sample',
  ),
  row(
    'late_action:a1',
    'Northwind warehouse',
    'Agreed 1 Dec, due 4 Dec. 13 days late.',
    '/strategy-meeting/actions?view=everyone',
    'Sam Sample',
  ),
  row(
    'slipped_project:p9',
    'Northwind fit-out',
    'Date moved from 12 Dec to 22 Dec: 10 days later.',
    '/strategy-meeting?project=p9',
    'Jo Sample',
  ),
  row(
    'late_action:a2',
    'Northwind fit-out',
    'Agreed 15 Dec, due 16 Dec. 1 day late.',
    '/strategy-meeting/actions?view=everyone',
    'Jo Sample',
  ),
]

/** How to read each chart, and how to open what it shows: the second only with a tick. */
export const SECTIONS_READ = "Each bar is a section's total, as Key projects adds it up."
export const SLIPPED_READ =
  'Each bar is a key project whose date moved later since the last meeting, by how many days.'

export const STRATEGY: DashboardOut = {
  key: 'strategy',
  title: 'Strategy meeting',
  question: 'Are the key projects on track this quarter?',
  scope: 'team',
  // The whole team only: the key projects and their meetings are the team's.
  scopes: ['team'],
  answer: {
    verdict: 'Not yet',
    line: "Not yet. This quarter's key projects add up to A$3.3M, down A$300K since 15 Dec. 2 dates slipped since 15 Dec, 1 out of this quarter. 6 of 8 actions from the last 4 meetings were done on time. 7 of 9 updates were ready at the last meeting.",
  },
  status: 'needs_you',
  status_word: 'Needs you',
  amber: 3,
  kpis: [QUARTER_TOTAL, DATES_SLIPPED, ACTIONS_ON_TIME, UPDATES_READY],
  charts: [
    {
      kind: 'bars',
      key: 'value_by_section',
      title: 'Key projects by section',
      how_to_read: `${SECTIONS_READ} Click a bar to see its projects.`,
      bars: SECTION_BARS,
      target: null,
      target_line: null,
      more: 0,
    },
    {
      kind: 'bars',
      key: 'dates_slipped',
      title: 'Dates slipped since 15 Dec',
      how_to_read: `${SLIPPED_READ} Click one to open it.`,
      bars: SLIPPED_BARS,
      target: null,
      target_line: null,
      more: 0,
    },
  ],
  do_next: STRATEGY_ROWS,
  notices: [],
  counted_at: COUNTED_AT,
}

const NOT_ENOUGH = 'Not enough meetings yet'

/** Before the first meeting ends: the total, and "Not enough meetings yet" for the rest. */
export const STRATEGY_FIRST: DashboardOut = {
  ...STRATEGY,
  answer: {
    verdict: null,
    line: "Not enough meetings yet. This quarter's key projects add up to A$3.3M.",
  },
  status: null,
  status_word: null,
  amber: 0,
  kpis: [
    { ...QUARTER_TOTAL, change: null, change_line: null },
    // With no period, each meaning says which meetings. Nothing has changed since a meeting yet,
    // so Dates slipped opens Key projects as it is.
    ...(
      [
        [
          { ...DATES_SLIPPED, link: '/strategy-meeting' },
          'Key projects whose date moved later since the last meeting',
        ],
        [
          ACTIONS_ON_TIME,
          'Actions from the last 4 meetings done by their day, out of those done or past their day',
        ],
        [UPDATES_READY, 'Key projects whose update was ready when the last meeting started'],
      ] as const
    ).map(([one, meaning]) =>
      card({
        ...one,
        meaning,
        period: null,
        value: null,
        value_text: NOT_ENOUGH,
        target: null,
        target_line: null,
        status: null,
        status_word: null,
        amber: false,
        note: null,
        lit: false,
      }),
    ),
  ],
  charts: STRATEGY.charts.map((chart, index) =>
    index === 1 && chart.kind === 'bars' ? { ...chart, title: 'Dates slipped', bars: [] } : chart,
  ),
  do_next: [],
}

export const STRATEGY_MODULE: DashboardModule = {
  key: 'strategy',
  title: 'Strategy meeting',
  question: STRATEGY.question,
  status: 'needs_you',
  status_word: 'Needs you',
  amber: 3,
  starred: false,
  headline_name: 'This quarter, BD and CR',
  headline_value: 'A$3.3M',
}

/** True for an address into the Strategy meeting tab. */
function opensTab(link: string | null | undefined): boolean {
  return (
    link === '/strategy-meeting' ||
    (link?.startsWith('/strategy-meeting?') ?? false) ||
    (link?.startsWith('/strategy-meeting/') ?? false)
  )
}

/**
 * A report as the server sends it to someone who can't open the Strategy meeting tab (neither of
 * its ticks; `strategy.for_reader` in `apps/dashboards/strategy.py`): the same numbers, with no
 * address into the tab on a card, a bar or a row, and each chart read without its "Click ..."
 * sentence. It fits the Overview's card and row too.
 */
export function strategyForReader(dashboard: DashboardOut): DashboardOut {
  const read: Record<string, string> = {
    value_by_section: SECTIONS_READ,
    dates_slipped: SLIPPED_READ,
  }
  return {
    ...dashboard,
    kpis: dashboard.kpis.map((kpi) => (opensTab(kpi.link) ? { ...kpi, link: null } : kpi)),
    charts: dashboard.charts.map((chart) => {
      const howToRead = read[chart.key]
      if (howToRead === undefined || chart.kind !== 'bars' || dashboard.key !== 'strategy') {
        return chart
      }
      return {
        ...chart,
        how_to_read: howToRead,
        bars: chart.bars.map((one) => ({ ...one, link: null })),
      }
    }),
    do_next: dashboard.do_next.map((one) =>
      opensTab(one.company.link) ? { ...one, company: { ...one.company, link: null } } : one,
    ),
  }
}

/** The report for someone with its tick and neither of the tab's: what the server sends them. */
export const STRATEGY_REPORT_ONLY: DashboardOut = strategyForReader(STRATEGY)

/**
 * The Overview for someone with BD, Sales and the Strategy meeting report: one card for each, the
 * report's headline (this quarter's total) as the third, with its answer as the card's why.
 */
export const OVERVIEW_WITH_STRATEGY: DashboardOut = {
  ...OVERVIEW,
  scopes: ['team', 'me'],
  kpis: [
    { ...FIRST_MEETINGS, module: 'bd', why: BD.answer.line, headline: true },
    { ...WON_QUARTER, module: 'sales', why: SALES.answer.line, headline: false },
    { ...QUARTER_TOTAL, module: 'strategy', why: STRATEGY.answer.line, headline: false },
  ],
}
