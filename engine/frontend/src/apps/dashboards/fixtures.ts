/**
 * Made-up dashboards for the tests, in the server's shape (`DashboardsOut`, `DashboardOut`): the BD
 * pipeline with its four KPIs, its funnel with a list for each step, its side chart and Do next;
 * the Sales pipeline with its four KPIs, the money won against the pace, the stages and its deals;
 * and the Overview over both. Made-up names only: "Northwind", "Sample Logistics Pty Ltd", "Jo
 * Sample".
 */
import type {
  DashboardAction,
  DashboardBars,
  DashboardDeal,
  DashboardFunnel,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardPace,
  DashboardRow,
  DashboardsOut,
  DashboardStages,
} from '@/api/types'

export const COUNTED_AT = '2026-12-02T20:02:00Z' // 7:02 am on 3 Dec in Melbourne

const WEEK_ENDS = [
  '2026-10-15',
  '2026-10-22',
  '2026-10-29',
  '2026-11-05',
  '2026-11-12',
  '2026-11-19',
  '2026-11-26',
  '2026-12-03',
]

const WEEK_LABELS = ['15 Oct', '22 Oct', '29 Oct', '5 Nov', '12 Nov', '19 Nov', '26 Nov', '3 Dec']

function trend(values: (string | null)[]): DashboardKpi['trend'] {
  return WEEK_ENDS.map((day, index) => ({ day, value: values[index] ?? null }))
}

export const FIRST_MEETINGS: DashboardKpi = {
  key: 'first_meetings',
  name: 'First meetings booked',
  meaning: 'First meetings with new leads',
  period: 'Last 30 days',
  unit: 'count',
  value: '3',
  value_text: '3',
  target: '8',
  target_line: 'Target 8: 4 a rep a month, 2 reps',
  pace: null,
  pace_line: null,
  change: '1',
  change_line: 'Up 1 on the 30 days before',
  trend: trend(['1', '2', '2', '1', '3', '2', '2', '3']),
  status: 'behind',
  status_word: 'Behind',
  amber: true,
  note: 'Plus 1 booked for the weeks ahead.',
  headline: true,
  // PLAN-V31 choice 31: the furthest behind on the page (5 short of 8), and what is left.
  lit: true,
  to_go_line: '5 to go',
  target_hit: false,
}

export const CALLS_MADE: DashboardKpi = {
  ...FIRST_MEETINGS,
  key: 'calls_made',
  name: 'Calls made',
  meaning: 'Calls in HubSpot and Contour',
  period: 'Last 7 days',
  value: '26',
  value_text: '26',
  target: '28',
  target_line: 'Target 28: 14 a rep a week, 2 reps',
  change: '-4',
  change_line: 'Down 4 on the 7 days before',
  trend: trend(['20', '24', '22', '30', '28', '25', '30', '26']),
  status: 'watch',
  status_word: 'Watch',
  amber: false,
  note: 'Counts calls logged in Contour only: our HubSpot copy has no calls of its own in the last 30 days.',
  headline: false,
  lit: false,
  to_go_line: '2 to go',
}

export const CALL_TO_MEETING: DashboardKpi = {
  ...FIRST_MEETINGS,
  key: 'call_to_meeting',
  name: 'Call to meeting rate',
  meaning: 'Of the leads we called, the share that booked a meeting',
  period: 'Last 30 days',
  unit: 'percent',
  value: '37.5',
  value_text: '38%',
  target: '40',
  target_line: 'Target 40%',
  change: '-0.4',
  change_line: 'Same as the 30 days before',
  trend: trend([null, null, '33.3', '40.0', '42.9', '37.5', '36.4', '37.5']),
  status: 'watch',
  status_word: 'Watch',
  amber: false,
  note: '3 of 8 leads called booked a meeting.',
  headline: false,
  // A rate doesn't add up toward its target: nothing "to go".
  lit: false,
  to_go_line: null,
}

export const WAITING: DashboardKpi = {
  ...FIRST_MEETINGS,
  key: 'waiting',
  name: 'Waiting for a follow-up',
  meaning: 'Leads called with no meeting since and no later call',
  period: null,
  value: '2',
  value_text: '2',
  target: '0',
  target_line: 'Target: none',
  change: '1',
  change_line: 'Up 1 on a week ago',
  trend: trend(['0', '1', '1', '0', '2', '1', '1', '2']),
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: null,
  headline: false,
  // A count with no target is never lit: its Needs you mark shows it.
  lit: false,
  to_go_line: null,
}

const HUBSPOT = 'https://app.hubspot.com/contacts/12345/company/'

function action(
  key: DashboardAction['action'],
  label: string,
  reminder: DashboardAction['reminder'] = null,
): DashboardAction {
  return { action: key, label, reminder }
}

function row(
  kind: DashboardRow['kind'],
  id: string,
  name: string,
  line: string,
  actions: DashboardAction[],
  extra: Partial<DashboardRow> = {},
): DashboardRow {
  return {
    key: `${kind}:${id}`,
    kind,
    company: { hubspot_id: id, name, hubspot_url: `${HUBSPOT}${id}` },
    owner_id: '7001',
    owner: 'Jo Sample',
    line,
    at: '2026-11-24T00:00:00Z',
    meeting_id: null,
    contact_id: null,
    deal_id: null,
    form_id: null,
    actions,
    ...extra,
  }
}

const DUE = '2026-12-04'

export const CALL_ROW = row(
  'call',
  '305',
  'Sample Freight',
  'New lead 6 days ago. Not called yet.',
  [
    action('call_now', 'Call now'),
    action('set_reminder', 'Set a reminder', {
      subject: 'Call Sample Freight',
      due: DUE,
      kind: 'call',
    }),
  ],
)

export const FOLLOW_UP_ROW = row(
  'follow_up',
  '302',
  'Sample Logistics Pty Ltd',
  'Called 9 days ago. No meeting since.',
  [
    action('draft_follow_up', 'Draft a follow-up'),
    action('set_reminder', 'Set a reminder', {
      subject: 'Follow up with Sample Logistics Pty Ltd',
      due: DUE,
      kind: 'todo',
    }),
  ],
  { contact_id: '9101' },
)

export const FOLLOW_UP_ROWS: DashboardRow[] = [
  FOLLOW_UP_ROW,
  row('follow_up', '306', 'Northwind', 'Called 7 days ago. No meeting since.', [
    action('draft_follow_up', 'Draft a follow-up'),
  ]),
  row('follow_up', '307', 'Sample Systems', 'Called 4 days ago. No meeting since.', [
    action('draft_follow_up', 'Draft a follow-up'),
  ]),
]

export const PRE_READ_ROW = row(
  'pre_read',
  '304',
  'Bluegum Sample',
  'First meeting on Tue 8 Dec. No pre-read sent.',
  [action('draft_pre_read', 'Draft the pre-read')],
  { meeting_id: 'm-801', owner_id: '7002', owner: 'Sam Sample' },
)

export const OPEN_DEAL_ROW = row(
  'open_deal',
  '303',
  'Harbour Sample Co',
  'Met 3 days ago. Pre-read sent, no deal yet.',
  [action('open_deal', 'Open a deal')],
)

/** A first meeting with a deal opened since: on a bar's list, with nothing to do. */
export const MET_ROW = row(
  'met',
  '308',
  'Sample Harbour',
  'Met 9 days ago. Deal opened 2 days ago.',
  [],
  { meeting_id: 'm-805', deal_id: 'd-908' },
)

export const FUNNEL: DashboardFunnel = {
  kind: 'funnel',
  key: 'funnel',
  title: 'Where new leads stall, last 30 days',
  how_to_read:
    "Each step shows how many of the last 30 days' new leads got that far. Click a step to see who stopped there.",
  biggest_drop: 'called',
  draft_all: { action: 'draft_follow_up', label: 'Draft all 3', count: 3 },
  // PLAN-V31 choice 30: one line under the funnel.
  note: '9 days from first call to first meeting, the median of the last 90 days.',
  steps: [
    {
      key: 'new',
      label: 'New leads',
      count: 12,
      went_on: '66.7',
      went_on_line: '67% went on',
      stopped: 4,
      biggest_drop: false,
      rows: [CALL_ROW],
      rows_total: 4,
    },
    {
      key: 'called',
      label: 'Called',
      count: 8,
      went_on: '37.5',
      went_on_line: '38% went on',
      stopped: 5,
      biggest_drop: true,
      rows: FOLLOW_UP_ROWS,
      rows_total: 28,
    },
    {
      key: 'meeting',
      label: 'Meeting booked',
      count: 3,
      went_on: '66.7',
      went_on_line: '67% went on',
      stopped: 1,
      biggest_drop: false,
      rows: [PRE_READ_ROW],
      rows_total: 1,
    },
    {
      key: 'pre_read',
      label: 'Pre-read sent',
      count: 2,
      went_on: '50.0',
      went_on_line: '50% went on',
      stopped: 1,
      biggest_drop: false,
      rows: [OPEN_DEAL_ROW],
      rows_total: 1,
    },
    {
      key: 'deal',
      label: 'Deal opened',
      count: 1,
      went_on: null,
      went_on_line: null,
      stopped: 0,
      biggest_drop: false,
      rows: [],
      rows_total: 0,
    },
  ],
}

export const REPS: DashboardBars = {
  kind: 'bars',
  key: 'first_meetings_by_rep',
  title: 'First meetings by rep, last 30 days',
  how_to_read:
    "Each bar is one rep's first meetings with new leads. The line is each rep's target. Click a bar to see its meetings.",
  bars: [
    {
      key: '7001',
      label: 'Jo Sample',
      value: '2',
      value_text: '2',
      target: '4',
      status: 'behind',
      you: true,
      rows: [OPEN_DEAL_ROW, MET_ROW],
      rows_total: 2,
    },
    {
      key: '7002',
      label: 'Sam Sample',
      value: '1',
      value_text: '1',
      target: '4',
      status: 'behind',
      you: false,
      rows: [{ ...MET_ROW, key: 'met:309', company: { ...MET_ROW.company, name: 'Sample Ridge' } }],
      rows_total: 1,
    },
  ],
  target: '4',
  target_line: 'Target 4 a rep a month',
  more: 0,
}

export const MY_WEEKS: DashboardBars = {
  kind: 'bars',
  key: 'first_meetings_by_week',
  title: 'My first meetings, week by week',
  how_to_read:
    "Each bar is one week's first meetings with new leads, to the day under it. The line is a week's share of the monthly target. Click a bar to see its meetings.",
  bars: WEEK_ENDS.map((day, index) => ({
    key: day,
    label: WEEK_LABELS[index] ?? day,
    value: String(index % 3),
    value_text: String(index % 3),
    target: '0.9',
    status: null,
    you: false,
    rows: [OPEN_DEAL_ROW, MET_ROW].slice(0, index % 3),
    rows_total: index % 3,
  })),
  target: '0.9',
  target_line: 'Target 0.9 a week',
  more: 0,
}

export const NOTICE =
  "The BD team isn't set yet, so the whole team here is everyone who made a call or booked a meeting in the last 30 days: 2 people. The Platform admin sets the BD team in Admin settings."

export const BD: DashboardOut = {
  key: 'bd',
  title: 'BD pipeline',
  question: 'Are we booking enough first meetings, and where do leads stall?',
  scope: 'team',
  scopes: ['team', 'me'],
  answer: {
    verdict: 'Not yet',
    line: 'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
  },
  status: 'behind',
  status_word: 'Behind',
  amber: 2,
  kpis: [FIRST_MEETINGS, CALLS_MADE, CALL_TO_MEETING, WAITING],
  charts: [FUNNEL, REPS],
  do_next: [PRE_READ_ROW, FOLLOW_UP_ROW, OPEN_DEAL_ROW, CALL_ROW],
  notices: [NOTICE],
  counted_at: COUNTED_AT,
}

/** The BD pipeline for Just me: the side chart is my own weeks, and no team notice. */
export const BD_ME: DashboardOut = {
  ...BD,
  scope: 'me',
  answer: { verdict: 'Mostly', line: 'Mostly. 2 of 4 first meetings booked.' },
  charts: [FUNNEL, MY_WEEKS],
  notices: [],
}

export const BD_MODULE: DashboardModule = {
  key: 'bd',
  title: 'BD pipeline',
  question: BD.question,
  status: 'behind',
  status_word: 'Behind',
  amber: 2,
  starred: false,
  headline_name: 'First meetings booked',
  headline_value: '3',
}

export const OVERVIEW_MODULE: DashboardModule = {
  key: 'overview',
  title: 'Overview',
  question: 'Is the business on track, and where should I look first?',
  status: 'on_track',
  status_word: 'On track',
  amber: 0,
  starred: false,
  // The headline of the module to look at first (the backend's words).
  headline_name: 'First meetings booked',
  headline_value: '3',
}

export const SALES_MODULE: DashboardModule = {
  key: 'sales',
  title: 'Sales pipeline',
  question: "Will we hit this quarter's sales target, and which deals need a push?",
  status: 'watch',
  status_word: 'Watch',
  amber: 1,
  starred: false,
  headline_name: 'Won this quarter',
  headline_value: 'A$900K',
}

/** The list with BD only: one module, so no switcher. */
export function listOf(
  modules: DashboardModule[],
  extra: Partial<DashboardsOut> = {},
): DashboardsOut {
  const star = extra.star ?? null
  return {
    modules: modules.map((module) => ({ ...module, starred: module.key === star })),
    opens: star ?? modules[0]?.key ?? null,
    star,
    can_star: true,
    scope: 'team',
    just_me: true,
    just_me_note: null,
    ...extra,
  }
}

// --- The Sales pipeline ----------------------------------------------------------------------------

export const WON_QUARTER: DashboardKpi = {
  key: 'won_quarter',
  name: 'Won this quarter',
  meaning: 'Deals won since the quarter started',
  period: 'This quarter',
  unit: 'aud',
  value: '900000.00',
  value_text: 'A$900K',
  target: '1500000.00',
  target_line: 'Target A$1.5M',
  pace: '1027173.91',
  pace_line: 'Where we should be today: A$1.03M',
  change: '150000.00',
  change_line: 'Up A$150K on the same day last quarter',
  trend: trend([
    '0.00',
    '550000.00',
    '550000.00',
    '550000.00',
    '550000.00',
    '550000.00',
    '550000.00',
    '900000.00',
  ]),
  status: 'watch',
  status_word: 'Watch',
  amber: false,
  note: null,
  headline: true,
  lit: false,
  to_go_line: 'A$600K to go',
  target_hit: false,
}

export const PIPELINE_COVER: DashboardKpi = {
  ...WON_QUARTER,
  key: 'pipeline_cover',
  name: 'Pipeline cover',
  meaning: 'Open deals weighted by stage, divided by what is left to reach the target',
  unit: 'ratio',
  value: '1.05',
  value_text: '1.1x',
  target: '1.0',
  target_line: 'Target 1.0x',
  pace: null,
  pace_line: null,
  change: '0.10',
  change_line: 'Up 0.1x on a week ago',
  trend: trend([null, null, null, null, null, null, null, '1.05']),
  status: 'on_track',
  status_word: 'On track',
  note: 'A$630K weighted, from the open deals due by 31 Dec, against A$600K left to win.',
  headline: false,
  to_go_line: null,
}

export const WIN_RATE: DashboardKpi = {
  ...WON_QUARTER,
  key: 'win_rate',
  name: 'Win rate',
  meaning: 'Won, divided by won or lost',
  period: 'Last 90 days',
  unit: 'percent',
  value: '30.0',
  value_text: '30%',
  target: '35',
  target_line: 'Target 35%',
  pace: null,
  pace_line: null,
  change: '-5.0',
  change_line: 'Down 5 points on the 90 days before',
  trend: trend(['40.0', '40.0', '37.5', '33.3', '33.3', '30.0', '30.0', '30.0']),
  status: 'watch',
  status_word: 'Watch',
  note: '6 of 20 deals won or lost were won.',
  headline: false,
  // The furthest behind on the page: 30% against 35% (0.14), the money won 0.12 behind its pace.
  lit: true,
  to_go_line: null,
}

export const QUIET_DEALS: DashboardKpi = {
  ...WON_QUARTER,
  key: 'quiet_deals',
  name: 'Deals gone quiet',
  meaning: 'Open deals with no contact for 14 days or more',
  period: null,
  unit: 'count',
  value: '1',
  value_text: '1',
  target: '0',
  target_line: 'Target: none',
  pace: null,
  pace_line: null,
  change: '1',
  change_line: 'Up 1 on a week ago',
  trend: trend([null, null, null, null, null, null, null, '1']),
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  note: 'Worth A$600K in all.',
  headline: false,
  to_go_line: null,
  // PLAN-V31 choice 30: the quiet deal and the overdue one, each once.
  risk_value: '1050000.00',
  risk_line: 'A$1.05M at risk in 2 quiet or overdue deals',
}

/** Just me: the quarter's target is the team's, so no target line, pace, cover or status. */
export const WON_QUARTER_ME: DashboardKpi = {
  ...WON_QUARTER,
  target: null,
  target_line: null,
  pace: null,
  pace_line: null,
  status: null,
  status_word: null,
  note: "The quarter's target is the team's, so Just me has no target line.",
  to_go_line: null,
}

export const PIPELINE_COVER_ME: DashboardKpi = {
  ...PIPELINE_COVER,
  value: null,
  value_text: 'No target',
  target: null,
  target_line: null,
  change: null,
  change_line: null,
  trend: trend([]),
  status: null,
  status_word: null,
  note: "Cover needs a target, and the quarter's target is the team's. Your open deals due by 31 Dec count A$630K toward the forecast.",
}

const DEALS = 'https://app.hubspot.com/contacts/12345/deal/'

function deal(id: string, name: string, stage: string, amount: string): DashboardDeal {
  return {
    hubspot_deal_id: id,
    name,
    pipeline: 'Sales Pipeline',
    stage,
    amount,
    amount_text: null,
    close_date: '2026-12-20',
    counts: '0.00',
    hubspot_url: `${DEALS}${id}`,
  }
}

function dealRow(
  kind: DashboardRow['kind'],
  dealRef: DashboardDeal,
  company: { id: string; name: string },
  line: string,
  actions: DashboardAction[],
): DashboardRow {
  return {
    ...row(kind, company.id, company.name, line, actions),
    key: `${kind}:${dealRef.hubspot_deal_id}`,
    deal_id: dealRef.hubspot_deal_id,
    deal: dealRef,
  }
}

export const LATE_ROW = dealRow(
  'late_deal',
  deal('d-901', 'Northwind - Fitout', 'Qualified Deal', '450000.00'),
  { id: '301', name: 'Northwind' },
  'Close date passed 5 days ago. Qualified Deal, A$450K.',
  [action('move_date', 'Move the date'), action('draft_nudge', 'Draft a nudge')],
)

export const QUIET_ROW = dealRow(
  'quiet_deal',
  deal('d-902', 'Harbour Sample Co - Relocation', 'Proposal Submitted', '600000.00'),
  { id: '303', name: 'Harbour Sample Co' },
  'No contact for 21 days. Proposal Submitted, A$600K.',
  [
    action('draft_nudge', 'Draft a nudge'),
    action('set_reminder', 'Set a reminder', {
      subject: 'Nudge Harbour Sample Co',
      due: DUE,
      kind: 'todo',
    }),
  ],
)

export const PROPOSAL_ROW = dealRow(
  'proposal',
  deal('d-903', 'Level 12 refit', 'Proposal Requested', '300000.00'),
  { id: '306', name: 'Sample Systems' },
  'Proposal asked for 3 days ago. Proposal Requested, A$300K.',
  [
    action('send_proposal', 'Send the proposal'),
    action('set_reminder', 'Set a reminder', {
      subject: 'Send the proposal to Sample Systems',
      due: DUE,
      kind: 'todo',
    }),
  ],
)

export const DEAL_FOLLOW_UP_ROW = dealRow(
  'deal_follow_up',
  deal('d-904', 'Bluegum Sample - Office', 'Proposal Submitted', '250000.00'),
  { id: '304', name: 'Bluegum Sample' },
  'Proposal in, no contact for 9 days. Proposal Submitted, A$250K.',
  [
    action('draft_follow_up', 'Draft a follow-up'),
    action('set_reminder', 'Set a reminder', {
      subject: 'Follow up with Bluegum Sample',
      due: DUE,
      kind: 'todo',
    }),
  ],
)

export const WON_ROW = dealRow(
  'won_deal',
  deal('d-905', 'Sample Freight - Fitout', 'Closed Won', '350000.00'),
  { id: '305', name: 'Sample Freight' },
  'Won 2 days ago. A$350K.',
  [
    action('hand_over', 'Hand over to Ops', {
      subject: 'Hand over Sample Freight - Fitout to Ops',
      due: DUE,
      kind: 'todo',
    }),
  ],
)

export const OLD_WON_ROW = dealRow(
  'won_deal',
  deal('d-906', 'Sample Logistics - Stage 1', 'Closed Won', '550000.00'),
  { id: '302', name: 'Sample Logistics Pty Ltd' },
  'Won 40 days ago. A$550K.',
  [],
)

export const OPEN_ROW = dealRow(
  'deal',
  deal('d-907', 'Northwind - Stage 2', 'Qualified Deal', '200000.00'),
  { id: '301', name: 'Northwind' },
  'Qualified Deal, A$200K. Last contact 3 days ago.',
  [],
)

/** Each day's money won, from the quarter's first day to today: A$550K on 24 Oct, A$350K on 1 Dec. */
function wonByDay(): DashboardPace['points'] {
  const points: DashboardPace['points'] = []
  const day = new Date('2026-10-01T00:00:00Z')
  let won = 0
  while (day.toISOString().slice(0, 10) <= '2026-12-03') {
    const date = day.toISOString().slice(0, 10)
    if (date === '2026-10-24') won += 550_000
    if (date === '2026-12-01') won += 350_000
    points.push({ day: date, won: won.toFixed(2) })
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return points
}

export const PACE: DashboardPace = {
  kind: 'pace',
  key: 'won_against_pace',
  title: "Won this quarter against the target's pace",
  how_to_read:
    "The rising line is the money won so far. The straight line is where we should be each day to reach the target. After Today, the forecast: won plus the weighted open deals due by the quarter's end. Click to see the deals won.",
  starts: '2026-10-01',
  ends: '2026-12-31',
  today: '2026-12-03',
  days_gone: 63,
  days: 92,
  points: wonByDay(),
  won: '900000.00',
  won_text: 'A$900K',
  target: '1500000.00',
  target_line: 'Target A$1.5M by 31 Dec',
  pace: '1027173.91',
  pace_line: 'Where we should be today: A$1.03M',
  forecast: '1530000.00',
  forecast_text: 'A$1.53M',
  forecast_line: 'Forecast by 31 Dec: A$1.53M, won plus the weighted open deals due by then',
  rows: [WON_ROW, OLD_WON_ROW],
  rows_total: 2,
}

/** Just me: no target, so no pace line. */
export const PACE_ME: DashboardPace = {
  ...PACE,
  target: null,
  target_line: null,
  pace: null,
  pace_line: null,
}

export const STAGES: DashboardStages = {
  kind: 'stages',
  key: 'open_by_stage',
  title: 'Open deals by stage',
  how_to_read:
    "Each bar is the open deals at those stages, in dollars. The darker part is what they count in this quarter's forecast: their stage's share of the deals due by 31 Dec. Click a bar to see its deals, the quiet ones first.",
  bars: [
    {
      key: 'early',
      label: 'Early stages',
      weight: '20',
      weight_line: 'Counts 20% of a deal due by 31 Dec',
      deals: 2,
      value: '650000.00',
      value_text: 'A$650K',
      counts: '130000.00',
      counts_text: 'A$130K',
      quiet: 0,
      stages: [
        {
          pipeline: 'Sales Pipeline',
          stage: 'Qualified Deal',
          deals: 2,
          value: '650000.00',
          value_text: 'A$650K',
        },
      ],
      rows: [LATE_ROW, OPEN_ROW],
      rows_total: 2,
    },
    {
      key: 'proposal',
      label: 'Proposal',
      weight: '50',
      weight_line: 'Counts 50% of a deal due by 31 Dec',
      deals: 3,
      value: '1150000.00',
      value_text: 'A$1.15M',
      counts: '500000.00',
      counts_text: 'A$500K',
      quiet: 1,
      stages: [
        {
          pipeline: 'Sales Pipeline',
          stage: 'Proposal Requested',
          deals: 1,
          value: '300000.00',
          value_text: 'A$300K',
        },
        {
          pipeline: 'Whales Pipeline',
          stage: 'Proposal Submitted',
          deals: 2,
          value: '850000.00',
          value_text: 'A$850K',
        },
      ],
      rows: [QUIET_ROW, PROPOSAL_ROW, DEAL_FOLLOW_UP_ROW],
      rows_total: 30,
    },
    {
      key: 'negotiation',
      label: 'Negotiation',
      weight: '80',
      weight_line: 'Counts 80% of a deal due by 31 Dec',
      deals: 0,
      value: '0.00',
      value_text: 'A$0',
      counts: '0.00',
      counts_text: 'A$0',
      quiet: 0,
      stages: [],
      rows: [],
      rows_total: 0,
    },
    {
      key: 'on_hold',
      label: 'On hold',
      weight: '0',
      weight_line: "Counts nothing: a deal on hold isn't expected to close",
      deals: 1,
      value: '400000.00',
      value_text: 'A$400K',
      counts: '0.00',
      counts_text: 'A$0',
      quiet: 0,
      stages: [
        {
          pipeline: 'Sales Pipeline',
          stage: 'On Hold',
          deals: 1,
          value: '400000.00',
          value_text: 'A$400K',
        },
      ],
      rows: [],
      rows_total: 1,
    },
  ],
  value: '2200000.00',
  value_text: 'A$2.2M',
  counts: '630000.00',
  counts_text: 'A$630K',
}

export const SALES: DashboardOut = {
  key: 'sales',
  title: 'Sales pipeline',
  question: "Will we hit this quarter's sales target, and which deals need a push?",
  scope: 'team',
  scopes: ['team', 'me'],
  answer: {
    verdict: 'Probably',
    line: 'Probably. A$900K won of A$1.5M this quarter. Forecast A$1.53M by 31 Dec. 1 deal has gone quiet.',
  },
  status: 'watch',
  status_word: 'Watch',
  amber: 1,
  kpis: [WON_QUARTER, PIPELINE_COVER, WIN_RATE, QUIET_DEALS],
  charts: [PACE, STAGES],
  do_next: [LATE_ROW, QUIET_ROW, PROPOSAL_ROW, DEAL_FOLLOW_UP_ROW, WON_ROW],
  notices: [],
  counted_at: COUNTED_AT,
}

/** The Sales pipeline for Just me: my own deals, with no target of their own. */
export const SALES_ME: DashboardOut = {
  ...SALES,
  scope: 'me',
  answer: {
    verdict: null,
    line: 'A$900K won this quarter. Forecast A$1.53M by 31 Dec. 1 deal has gone quiet.',
  },
  status: null,
  status_word: null,
  amber: 1,
  kpis: [WON_QUARTER_ME, PIPELINE_COVER_ME, WIN_RATE, QUIET_DEALS],
  charts: [PACE_ME, STAGES],
}

// --- The Overview ----------------------------------------------------------------------------------

/** A lead the Lead Finder found, not in HubSpot yet: its card is its own page here. */
export const LEAD_LINK = '/leads/3f2b9c1d-0000-4000-8000-000000000000'

/**
 * Core Signal's newest big move, as the server ends Needs you today with it (choice 15): no module,
 * and Call now at a HubSpot company.
 */
export const BIG_MOVE_ROW: DashboardRow = row(
  'big_move',
  '305',
  'Sample Freight',
  'Jump on this now: a new COO. Found by Core Signal on 27 Nov.',
  [action('call_now', 'Call now')],
  { key: 'big_move:41', at: '2026-11-27T01:00:00Z' },
)

/** The same at a lead not in HubSpot yet: no HubSpot id, its own page, no owner and no button. */
export const LEAD_MOVE_ROW: DashboardRow = row(
  'big_move',
  '',
  'Sample Raising',
  'Jump on this now: a capital raise (Series B, A$12M). Found by Core Signal on 26 Nov.',
  [],
  {
    key: 'big_move:42',
    company: { hubspot_id: '', name: 'Sample Raising', hubspot_url: null, link: LEAD_LINK },
    owner_id: null,
    owner: null,
    at: '2026-11-26T01:00:00Z',
  },
)

export const OVERVIEW: DashboardOut = {
  key: 'overview',
  title: 'Overview',
  question: 'Is the business on track, and where should I look first?',
  scope: 'team',
  scopes: ['team', 'me'],
  answer: {
    verdict: 'Not yet',
    line: 'Not yet. Look first at BD pipeline: 3 of 8 first meetings booked. Leads stall after the first call. Sales pipeline: Probably.',
  },
  status: 'behind',
  status_word: 'Behind',
  amber: 1,
  kpis: [
    { ...FIRST_MEETINGS, module: 'bd', why: BD.answer.line, headline: true },
    { ...WON_QUARTER, module: 'sales', why: SALES.answer.line, headline: false },
  ],
  charts: [],
  do_next: [
    { ...PRE_READ_ROW, key: `bd:${PRE_READ_ROW.key}`, module: 'bd' },
    { ...LATE_ROW, key: `sales:${LATE_ROW.key}`, module: 'sales' },
    BIG_MOVE_ROW,
  ],
  notices: [],
  counted_at: COUNTED_AT,
}

/** The Overview with the Overview tick alone: nothing else to gather. */
export const OVERVIEW_NOTHING: DashboardOut = {
  ...OVERVIEW,
  answer: {
    verdict: null,
    line: 'Nothing to show yet. The Overview gathers the other reports you can see, and none is open to you yet.',
  },
  status: null,
  status_word: null,
  amber: 0,
  kpis: [],
  do_next: [],
  notices: ['A Platform admin can tick BD pipeline or Sales pipeline for you in People.'],
}
