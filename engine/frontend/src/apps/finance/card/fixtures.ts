/**
 * Made-up card lines for Card coding's tests (PLAN-V35 T3-4): November 2026's statement, loaded by
 * Pat Sample, with Jo Sample's card on some lines. The merchants, the accounts and the people are
 * invented: no real company, bank or card.
 */
import type {
  CardAccount,
  CardAccountsPreview,
  CardForm,
  CardLine,
  CardStatementPreview,
} from '@/api/hooks/finance-card'
import { PAT } from '../fixtures'

export const STATEMENT_ID = 'cccccccc-0000-4000-8000-000000000001'
export const SECOND_STATEMENT_ID = 'cccccccc-0000-4000-8000-000000000002'
export const OCTOBER_STATEMENT_ID = 'cccccccc-0000-4000-8000-000000000003'

export const TAXI_ID = 'dddddddd-0000-4000-8000-000000000001'
export const CAFE_ID = 'dddddddd-0000-4000-8000-000000000002'
export const HARDWARE_ID = 'dddddddd-0000-4000-8000-000000000003'
export const SOFTWARE_ID = 'dddddddd-0000-4000-8000-000000000004'
export const FUEL_ID = 'dddddddd-0000-4000-8000-000000000005'
export const REFUND_ID = 'dddddddd-0000-4000-8000-000000000006'
export const PARKING_ID = 'dddddddd-0000-4000-8000-000000000007'

export const EXPORT_ID = 'eeeeeeee-0000-4000-8000-000000000001'

export const TRAVEL: CardAccount = { code: '6-1200', name: 'Travel', kind: 'Expense', active: true }
export const CLIENT_MEALS: CardAccount = {
  code: '6-1300',
  name: 'Client meals',
  kind: 'Expense',
  active: true,
}
export const STAFF_MEALS: CardAccount = {
  code: '6-1310',
  name: 'Staff meals',
  kind: 'Expense',
  active: true,
}
export const SOFTWARE: CardAccount = {
  code: '6-1410',
  name: 'Software',
  kind: 'Expense',
  active: true,
}
export const TOOLS: CardAccount = {
  code: '6-1500',
  name: 'Tools and hardware',
  kind: 'Expense',
  active: true,
}
export const ACCOUNTS: readonly CardAccount[] = [TRAVEL, CLIENT_MEALS, STAFF_MEALS, SOFTWARE, TOOLS]

export const FORM: CardForm = {
  accounts_active: ACCOUNTS.length,
  accounts_max_bytes: 1024 * 1024,
  ai_note: null,
  ai_on: true,
  can_code: true,
  export_layout: 'xero',
  export_working_day: 5,
  receipt_max_bytes: 2 * 1024 * 1024,
  receipt_types: ['image/jpeg', 'image/png', 'application/pdf'],
  statement_max_bytes: 5 * 1024 * 1024,
}

export function lineReceiptUrl(id: string): string {
  return `/api/v1/finance/card/lines/${id}/receipt`
}

/**
 * A line still To code, with a sure suggestion from its merchant's last code: the taxi. The fake
 * server sets `actions` and `missing_receipt` from the rest, as the real one does.
 */
export function line(over: Partial<CardLine> = {}): CardLine {
  return {
    id: TAXI_ID,
    statement_id: STATEMENT_ID,
    month: '2026-11-01',
    row: 2,
    spent_on: '2026-11-03',
    description: 'SAMPLE TAXI MELBOURNE',
    amount: '27.40',
    refund: false,
    card_holder: 'Jo Sample',
    status: 'to_code',
    status_word: 'To code',
    suggestion: { kind: 'sure', by: 'rule', account: TRAVEL, question: null, answers: [] },
    account: null,
    coded_by: null,
    coded_at: null,
    note: null,
    receipt: null,
    missing_receipt: true,
    export_id: null,
    actions: ['code', 'confirm', 'receipt'],
    version: 1,
    ...over,
  }
}

/** A sure suggestion from AI: the fuel. */
export function fuel(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: FUEL_ID,
    row: 6,
    spent_on: '2026-11-12',
    description: 'SAMPLE FUEL RICHMOND',
    amount: '88.10',
    card_holder: 'Pat Sample',
    suggestion: { kind: 'sure', by: 'ai', account: TRAVEL, question: null, answers: [] },
    ...over,
  })
}

/** A question with two answers: the cafe. */
export function cafe(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: CAFE_ID,
    row: 3,
    spent_on: '2026-11-05',
    description: 'SAMPLE CAFE CARLTON',
    amount: '46.00',
    suggestion: {
      kind: 'question',
      by: 'ai',
      account: null,
      question: 'Was this a meal with a client, or for staff?',
      answers: [CLIENT_MEALS, STAFF_MEALS],
    },
    ...over,
  })
}

/** No suggestion: the hardware shop. */
export function hardware(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: HARDWARE_ID,
    row: 4,
    spent_on: '2026-11-07',
    description: 'SAMPLE HARDWARE PTY LTD',
    amount: '1284.95',
    card_holder: null,
    suggestion: null,
    ...over,
  })
}

/** Coded by Pat, with its receipt: the software. */
export function software(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: SOFTWARE_ID,
    row: 5,
    spent_on: '2026-11-09',
    description: 'SAMPLE SOFTWARE SUBSCRIPTION',
    amount: '960.00',
    card_holder: 'Pat Sample',
    status: 'coded',
    status_word: 'Coded',
    suggestion: null,
    account: SOFTWARE,
    coded_by: PAT,
    coded_at: '2026-12-02T01:00:00Z',
    receipt: {
      content_type: 'application/pdf',
      size_bytes: 48_000,
      added_at: '2026-12-02T01:05:00Z',
      url: lineReceiptUrl(SOFTWARE_ID),
    },
    ...over,
  })
}

/** A refund: below zero, and it needs no receipt. */
export function refund(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: REFUND_ID,
    row: 7,
    spent_on: '2026-11-14',
    description: 'SAMPLE HARDWARE PTY LTD REFUND',
    amount: '-54.00',
    refund: true,
    card_holder: null,
    suggestion: null,
    ...over,
  })
}

/** Exported already, so locked: the parking. */
export function parking(over: Partial<CardLine> = {}): CardLine {
  return line({
    id: PARKING_ID,
    row: 8,
    spent_on: '2026-11-16',
    description: 'SAMPLE PARKING DOCKLANDS',
    amount: '18.00',
    status: 'exported',
    status_word: 'Exported',
    suggestion: null,
    account: TRAVEL,
    coded_by: PAT,
    coded_at: '2026-12-01T01:00:00Z',
    export_id: EXPORT_ID,
    ...over,
  })
}

/** What a new bank's file looks like before its columns are picked. */
export const PREVIEW_NEEDS_COLUMNS: CardStatementPreview = {
  header: ['Posted', 'Details', 'Debit', 'Cardholder'],
  has_header: true,
  columns: {},
  remembered: false,
  needs_columns: true,
  spends_are: 'positive',
  month: null,
  month_label: null,
  rows: 3,
  ready: 0,
  already_loaded: 0,
  total: '0.00',
  first_day: null,
  last_day: null,
  problems: [],
  problems_total: 0,
  sample: [],
  sample_raw: [
    ['03/11/2026', 'SAMPLE TAXI MELBOURNE', '27.40', 'Jo Sample'],
    ['05/11/2026', 'SAMPLE CAFE CARLTON', '46.00', 'Jo Sample'],
    ['not a date', 'SAMPLE PARKING', '18.00', 'Jo Sample'],
  ],
}

/** The same file once its columns are known: two lines ready, and one row that can't be read. */
export const PREVIEW_READY: CardStatementPreview = {
  ...PREVIEW_NEEDS_COLUMNS,
  columns: { date: 'Posted', description: 'Details', amount: 'Debit', card_holder: 'Cardholder' },
  needs_columns: false,
  month: '2026-11-01',
  month_label: 'November 2026',
  ready: 2,
  total: '73.40',
  first_day: '2026-11-03',
  last_day: '2026-11-05',
  problems: [{ row: 4, reason: "The date can't be read: not a date." }],
  problems_total: 1,
  sample: [
    {
      row: 2,
      spent_on: '2026-11-03',
      description: 'SAMPLE TAXI MELBOURNE',
      amount: '27.40',
      card_holder: 'Jo Sample',
      already_loaded: false,
    },
    {
      row: 3,
      spent_on: '2026-11-05',
      description: 'SAMPLE CAFE CARLTON',
      amount: '46.00',
      card_holder: 'Jo Sample',
      already_loaded: false,
    },
  ],
}

/** An account list file from Xero: one new account, one renamed, one gone from the file. */
export const ACCOUNTS_PREVIEW: CardAccountsPreview = {
  layout: 'xero',
  rows: 6,
  new: 1,
  changed: 1,
  unchanged: 3,
  switched_off: 1,
  problems: [{ row: 7, reason: 'The row has no code.' }],
  problems_total: 1,
  sample: [TRAVEL, CLIENT_MEALS, { code: '6-1600', name: 'Freight', kind: 'Expense', active: true }],
}

/** A CSV file of this many bytes, with made-up rows. */
export function csvFile(name = 'statement.csv', size = 0): File {
  const text = 'Posted,Details,Debit,Cardholder\n03/11/2026,SAMPLE TAXI MELBOURNE,27.40,Jo Sample\n'
  const padding = size > text.length ? ' '.repeat(size - text.length) : ''
  return new File([text, padding], name, { type: 'text/csv' })
}
