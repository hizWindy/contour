/**
 * Sample jobs for the Ops tests (PLAN-V35 T4-3), in the API's shapes. Made-up names only. Today
 * here is 7 Dec 2026 (`TODAY`): a test that reads dates sets the clock to it.
 */
import type {
  Job,
  JobClient,
  JobCsvPreview,
  JobPerson,
  JobRow,
  JobStageOut,
  JobVariation,
} from '@/api/hooks/ops'

export const TODAY = '2026-12-07'
/** Noon in Melbourne on `TODAY`. */
export const NOW = new Date('2026-12-07T01:00:00Z')

export const JO: JobPerson = { id: '21111111-2222-4333-8444-555555555551', name: 'Jo Sample' }
export const PAT: JobPerson = { id: '21111111-2222-4333-8444-555555555552', name: 'Pat Sample' }
export const MANAGERS: JobPerson[] = [JO, PAT]

export const STAGES: JobStageOut[] = [
  { key: 'design_approvals', label: 'Design and approvals', open: true },
  { key: 'ordering', label: 'Ordering', open: true },
  { key: 'on_site', label: 'On site', open: true },
  { key: 'handover', label: 'Handover', open: true },
  { key: 'done', label: 'Done', open: false },
]

export const CLIENTS: JobClient[] = [
  { hubspot_company_id: '9001', name: 'Northwind', city: 'Melbourne' },
  { hubspot_company_id: '9002', name: 'Northwind Sample Holdings', city: null },
]

export const NORTHWIND_ID = '70000000-0000-4000-8000-000000000001'
export const LOGISTICS_ID = '70000000-0000-4000-8000-000000000002'
export const SOUTHWIND_ID = '70000000-0000-4000-8000-000000000003'
export const EASTWIND_ID = '70000000-0000-4000-8000-000000000004'
export const VARIATION_ID = '71000000-0000-4000-8000-000000000001'

export function variation(changes: Partial<JobVariation> = {}): JobVariation {
  return {
    id: VARIATION_ID,
    job_id: NORTHWIND_ID,
    description: 'Extra meeting room on level 4',
    amount_cents: 1_200_000,
    sent_on: '2026-11-23',
    status: 'waiting',
    status_label: 'Waiting',
    decided_on: null,
    days_waiting: 14,
    created_at: '2026-11-23T02:00:00Z',
    updated_at: '2026-11-23T02:00:00Z',
    ...changes,
  }
}

export function job(changes: Partial<Job> = {}): Job {
  return {
    id: NORTHWIND_ID,
    client_name: 'Northwind',
    site_address: 'Level 4, 12 Sample Street, Melbourne',
    hubspot_company_id: '9001',
    hubspot_deal_id: '8001',
    deal_name: 'Northwind fit-out',
    source: 'deal',
    stage: 'on_site',
    stage_label: 'On site',
    status_label: 'On time',
    manager: JO,
    start_on: '2026-10-05',
    agreed_handover: '2026-12-10',
    expected_handover: '2026-12-10',
    handed_over_on: null,
    handover_day: '2026-12-10',
    late: false,
    on_time: true,
    days_late: 0,
    budget_cents: 125_000_000,
    approved_variations_cents: 0,
    budget_with_variations_cents: 125_000_000,
    spent_cents: 100_000_000,
    over_budget: false,
    percent_done: 60,
    variations: [variation()],
    variations_waiting: 1,
    variations_waiting_cents: 1_200_000,
    oldest_variation_sent_on: '2026-11-23',
    note: 'Client wants the boardroom first.',
    history: [
      {
        id: '72000000-0000-4000-8000-000000000002',
        at: '2026-11-16T03:00:00Z',
        by: JO,
        field: 'stage',
        from_value: 'ordering',
        to_value: 'on_site',
        line: 'Stage: Ordering to On site',
      },
      {
        id: '72000000-0000-4000-8000-000000000001',
        at: '2026-10-01T03:00:00Z',
        by: null,
        field: 'created',
        from_value: null,
        to_value: null,
        line: 'Job made from the won deal',
      },
    ],
    version: 3,
    deleted_at: null,
    created_at: '2026-10-01T03:00:00Z',
    updated_at: '2026-11-23T02:00:00Z',
    ...changes,
  }
}

export const NORTHWIND = job()

/** Late by 5 days, over budget, added by hand. */
export const LOGISTICS = job({
  id: LOGISTICS_ID,
  client_name: 'Sample Logistics Pty Ltd',
  site_address: '40 Sample Road, Sydney',
  hubspot_company_id: null,
  hubspot_deal_id: null,
  deal_name: null,
  source: 'hand',
  stage: 'ordering',
  stage_label: 'Ordering',
  status_label: 'Late 5 days',
  manager: PAT,
  agreed_handover: '2026-12-02',
  expected_handover: '2026-12-02',
  handover_day: '2026-12-02',
  late: true,
  on_time: false,
  days_late: 5,
  budget_cents: 40_000_000,
  budget_with_variations_cents: 40_000_000,
  spent_cents: 42_000_050,
  over_budget: true,
  percent_done: 35,
  variations: [],
  variations_waiting: 0,
  variations_waiting_cents: 0,
  oldest_variation_sent_on: null,
  note: '',
  history: [],
  version: 1,
})

/** Done, handed over on 20 Nov. */
export const SOUTHWIND = job({
  id: SOUTHWIND_ID,
  client_name: 'Southwind Sample Co',
  site_address: '',
  hubspot_company_id: '9003',
  hubspot_deal_id: '8003',
  deal_name: 'Southwind refresh',
  stage: 'done',
  stage_label: 'Done',
  status_label: 'Done',
  manager: JO,
  agreed_handover: '2026-11-20',
  expected_handover: '2026-11-20',
  handed_over_on: '2026-11-20',
  handover_day: '2026-11-20',
  on_time: false,
  budget_cents: 20_000_000,
  budget_with_variations_cents: 20_000_000,
  spent_cents: 19_500_000,
  percent_done: 100,
  variations: [],
  variations_waiting: 0,
  variations_waiting_cents: 0,
  oldest_variation_sent_on: null,
  note: '',
  history: [],
  version: 7,
})

/** New: no project manager, no dates, no budget. */
export const EASTWIND = job({
  id: EASTWIND_ID,
  client_name: 'Eastwind Sample Group',
  site_address: '',
  hubspot_company_id: null,
  hubspot_deal_id: null,
  deal_name: null,
  source: 'csv',
  stage: 'design_approvals',
  stage_label: 'Design and approvals',
  status_label: 'No date yet',
  manager: null,
  start_on: null,
  agreed_handover: null,
  expected_handover: null,
  handover_day: null,
  on_time: false,
  budget_cents: null,
  budget_with_variations_cents: null,
  spent_cents: 0,
  percent_done: 0,
  variations: [],
  variations_waiting: 0,
  variations_waiting_cents: 0,
  oldest_variation_sent_on: null,
  note: '',
  history: [],
  version: 1,
})

export const JOBS: Job[] = [LOGISTICS, NORTHWIND, EASTWIND, SOUTHWIND]

/** A list row: the job without its variations, history and note. */
export function rowOf(one: Job): JobRow {
  const row: Partial<Job> = { ...one }
  delete row.variations
  delete row.history
  delete row.note
  return row as JobRow
}

export function csvPreview(changes: Partial<JobCsvPreview> = {}): JobCsvPreview {
  return {
    header: ['Customer', 'Address', 'Status', 'PM', 'Budget'],
    columns: {
      client: 'Customer',
      site: 'Address',
      stage: 'Status',
      manager: 'PM',
      budget: 'Budget',
    },
    remembered: false,
    needs_columns: false,
    rows: 4,
    ready: 2,
    already_loaded: 1,
    problems: [{ row: 5, reason: "The budget isn't an amount: 'lots'." }],
    problems_total: 1,
    sample: [
      {
        row: 2,
        client_name: 'Westwind Sample Ltd',
        site_address: '8 Sample Lane, Perth',
        stage: 'ordering',
        stage_label: 'Ordering',
        manager: PAT,
        start_on: null,
        agreed_handover: '2027-02-01',
        expected_handover: null,
        budget_cents: 30_000_000,
        spent_cents: 0,
        percent_done: 0,
        already_loaded: false,
      },
      {
        row: 3,
        client_name: 'Eastwind Sample Group',
        site_address: '',
        stage: 'design_approvals',
        stage_label: 'Design and approvals',
        manager: null,
        start_on: null,
        agreed_handover: null,
        expected_handover: null,
        budget_cents: null,
        spent_cents: 0,
        percent_done: 0,
        already_loaded: true,
      },
    ],
    ...changes,
  }
}
