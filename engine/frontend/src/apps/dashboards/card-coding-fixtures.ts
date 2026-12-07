/**
 * Made-up samples of the Card coding report (PLAN-V35 T3-5), in the backend's own words and shapes
 * (`backend/apps/dashboards/card_coding.py`): November 2026's statement, counted on 3 Dec, due Mon
 * 7 Dec, with October still open. No real merchant, account or person.
 */
import type {
  DashboardBars,
  DashboardKpi,
  DashboardModule,
  DashboardOut,
  DashboardRow,
} from '@/api/types'
import { COUNTED_AT, FIRST_MEETINGS } from './fixtures'

const CARD = '/finance/card'

/** Finance's Card coding page, with the filter each number counts (the server's links). */
export const CARD_LINKS = {
  lines_to_code: `${CARD}?month=2026-11&status=to_code`,
  lines_to_export: `${CARD}?month=2026-11&status=coded`,
  missing_receipts: `${CARD}?month=2026-11&receipt=missing`,
  export_due: `${CARD}?month=2026-11`,
  exported: `${CARD}?month=2026-11&status=exported`,
  travel: `${CARD}?month=2026-11&account=6-1200`,
  october: `${CARD}?month=2026-10`,
} as const

/** A card as Card coding sends one: no pace, no change and no trend (Finance keeps no history). */
const PLAIN: DashboardKpi = {
  ...FIRST_MEETINGS,
  unit: 'count',
  period: 'November 2026',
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
  lit: false,
  to_go_line: null,
  target_hit: false,
}

export const LINES_TO_CODE: DashboardKpi = {
  ...PLAIN,
  key: 'lines_to_code',
  name: 'Lines left to code',
  meaning: 'Card lines of the month with no account yet',
  value: '37',
  value_text: '37 of 120',
  target: '0',
  target_line: 'None left by Mon 7 Dec',
  status: 'on_track',
  status_word: 'On track',
  headline: true,
  link: CARD_LINKS.lines_to_code,
}

export const LINES_TO_EXPORT: DashboardKpi = {
  ...PLAIN,
  key: 'lines_to_export',
  name: 'Ready to export',
  meaning: 'Coded, and not exported yet',
  value: '63',
  value_text: '63',
  link: CARD_LINKS.lines_to_export,
}

export const MISSING_RECEIPTS: DashboardKpi = {
  ...PLAIN,
  key: 'missing_receipts',
  name: 'Missing receipts',
  meaning: 'Spends of the month with no receipt attached',
  value: '5',
  value_text: '5',
  status: 'needs_you',
  status_word: 'Needs you',
  amber: true,
  link: CARD_LINKS.missing_receipts,
}

export const EXPORT_DUE: DashboardKpi = {
  ...PLAIN,
  key: 'export_due',
  name: 'Export due',
  meaning: "The day the month's export is due, and how far off it is",
  value: '4',
  value_text: 'Mon 7 Dec',
  note: 'Due in 4 days.',
  link: CARD_LINKS.export_due,
}

export const LINES_BY_STATUS: DashboardBars = {
  kind: 'bars',
  key: 'lines_by_status',
  title: 'Lines by step',
  how_to_read:
    "Each bar is the month's card lines at that step. A month is closed when every line is exported. Click a bar to open its lines in Finance.",
  bars: [
    {
      key: 'to_code',
      label: 'To code',
      value: '37',
      value_text: '37',
      target: null,
      status: null,
      link: CARD_LINKS.lines_to_code,
    },
    {
      key: 'coded',
      label: 'Coded',
      value: '63',
      value_text: '63',
      target: null,
      status: null,
      link: CARD_LINKS.lines_to_export,
    },
    {
      key: 'exported',
      label: 'Exported',
      value: '20',
      value_text: '20',
      target: null,
      status: null,
      link: CARD_LINKS.exported,
    },
  ],
  target: null,
  target_line: null,
  more: 0,
}

export const SPEND_BY_ACCOUNT: DashboardBars = {
  kind: 'bars',
  key: 'spend_by_account',
  title: 'Spend by account',
  how_to_read:
    "Each bar is what the month's coded lines add up to for an account, spends less refunds, beside the month before. A line that isn't coded yet has no account, so it isn't here. Click a bar to open its lines in Finance.",
  bars: [
    {
      key: '6-1200',
      label: '6-1200 Travel',
      value: '1840.50',
      value_text: 'A$1,841',
      target: null,
      status: null,
      link: CARD_LINKS.travel,
      previous: '1210.00',
      previous_text: 'A$1,210',
      rows_total: 2,
    },
    {
      key: '6-1410',
      label: '6-1410 Software',
      value: '960.00',
      value_text: 'A$960',
      target: null,
      status: null,
      link: `${CARD}?month=2026-11&account=6-1410`,
      previous: '960.00',
      previous_text: 'A$960',
      rows_total: 1,
    },
  ],
  target: null,
  target_line: null,
  more: 0,
  value_label: 'November',
  previous_label: 'October',
}

function monthRow(month: string, name: string, line: string): DashboardRow {
  return {
    key: `card_month:${month}`,
    kind: 'card_month',
    company: {
      hubspot_id: '',
      name,
      hubspot_url: null,
      link: `${CARD}?month=${month}`,
    },
    owner_id: null,
    owner: null,
    line,
    at: null,
    meeting_id: null,
    contact_id: null,
    deal_id: null,
    form_id: null,
    actions: [],
  }
}

export const OCTOBER_ROW = monthRow(
  '2026-10',
  'October 2026 card statement',
  '4 ready to export. Was due Fri 6 Nov.',
)

export const NOVEMBER_ROW = monthRow(
  '2026-11',
  'November 2026 card statement',
  '37 lines to code, 63 ready to export, 5 receipts missing. Due Mon 7 Dec.',
)

export const CARD_CODING: DashboardOut = {
  key: 'card_coding',
  title: 'Card coding',
  question: "Is this month's card statement coded and ready to close?",
  scope: 'team',
  scopes: ['team'],
  answer: {
    verdict: 'Mostly',
    line: 'Mostly. November 2026: 37 of 120 lines are left to code. 63 are ready to export. 5 receipts are missing. It is due Mon 7 Dec.',
  },
  status: 'on_track',
  status_word: 'On track',
  amber: 1,
  kpis: [LINES_TO_CODE, LINES_TO_EXPORT, MISSING_RECEIPTS, EXPORT_DUE],
  charts: [LINES_BY_STATUS, SPEND_BY_ACCOUNT],
  do_next: [OCTOBER_ROW, NOVEMBER_ROW],
  notices: ["1 earlier month still has lines that aren't exported: October 2026."],
  counted_at: COUNTED_AT,
}

const NO_STATEMENT = 'No statement'

/** Card coding with no statement loaded yet. */
export const CARD_CODING_EMPTY: DashboardOut = {
  ...CARD_CODING,
  answer: {
    verdict: null,
    line: 'No card statement is loaded yet. Load one in Finance, under Card coding.',
  },
  status: null,
  status_word: null,
  amber: 0,
  kpis: [LINES_TO_CODE, LINES_TO_EXPORT, MISSING_RECEIPTS, EXPORT_DUE].map((kpi) => ({
    ...kpi,
    period: null,
    value: null,
    value_text: NO_STATEMENT,
    target: null,
    target_line: null,
    status: null,
    status_word: null,
    amber: false,
    note: null,
    link: CARD,
  })),
  charts: [
    {
      ...LINES_BY_STATUS,
      bars: LINES_BY_STATUS.bars.map((bar) => ({
        ...bar,
        value: '0',
        value_text: '0',
        link: `${CARD}?status=${bar.key}`,
      })),
    },
    { ...SPEND_BY_ACCOUNT, bars: [], value_label: null, previous_label: null },
  ],
  do_next: [],
  notices: [],
}

export const CARD_CODING_MODULE: DashboardModule = {
  key: 'card_coding',
  title: 'Card coding',
  question: CARD_CODING.question,
  status: 'on_track',
  status_word: 'On track',
  amber: 1,
  starred: false,
  headline_name: 'Lines left to code',
  headline_value: '37 of 120',
}
