/**
 * Made-up dashboards for the tests, in the server's shape (`DashboardsOut`, `DashboardOut`): the BD
 * pipeline with its four KPIs, its funnel with a list for each step, its side chart and Do next.
 * Made-up names only: "Northwind", "Sample Logistics Pty Ltd", "Jo Sample".
 */
import type {
  DashboardAction,
  DashboardBars,
  DashboardFunnel,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardRow,
  DashboardsOut,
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

export const FUNNEL: DashboardFunnel = {
  kind: 'funnel',
  key: 'funnel',
  title: 'Where new leads stall, last 30 days',
  how_to_read:
    "Each step shows how many of the last 30 days' new leads got that far. Click a step to see who stopped there.",
  biggest_drop: 'called',
  draft_all: { action: 'draft_follow_up', label: 'Draft all 3', count: 3 },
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
    "Each bar is one rep's first meetings with new leads. The line is each rep's target.",
  bars: [
    { key: '7001', label: 'Jo Sample', value: '2', value_text: '2', target: '4', status: 'behind' },
    {
      key: '7002',
      label: 'Sam Sample',
      value: '1',
      value_text: '1',
      target: '4',
      status: 'behind',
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
    "Each bar is one week's first meetings with new leads, to the day under it. The line is a week's share of the monthly target.",
  bars: WEEK_ENDS.map((day, index) => ({
    key: day,
    label: WEEK_LABELS[index] ?? day,
    value: String(index % 3),
    value_text: String(index % 3),
    target: '0.9',
    status: null,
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
}

export const OVERVIEW_MODULE: DashboardModule = {
  key: 'overview',
  title: 'Overview',
  question: 'Is the business on track, and where should I look first?',
  status: 'on_track',
  status_word: 'On track',
  amber: 0,
  starred: false,
}

export const SALES_MODULE: DashboardModule = {
  key: 'sales',
  title: 'Sales pipeline',
  question: "Will we hit this quarter's sales target, and which deals need a push?",
  status: 'watch',
  status_word: 'Watch',
  amber: 1,
  starred: false,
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
