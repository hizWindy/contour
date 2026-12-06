/**
 * Reset and Delete's answers for the tests (PLAN-V34 T1-5), with made-up names only: Jo Sample,
 * Northwind Advisory and Sample Logistics. Only tests import it; the app never does.
 */
import type { LeadRow, Run } from '@/api/types'

export const RUN_A = 'aaaaaaaa-1111-2222-3333-444444444444'
export const RUN_B = 'bbbbbbbb-1111-2222-3333-444444444444'
export const RUN_C = 'cccccccc-1111-2222-3333-444444444444'
export const RUN_GOING = 'dddddddd-1111-2222-3333-444444444444'
export const RUN_DELETED = 'eeeeeeee-1111-2222-3333-444444444444'
/** 6 Dec 2026, 12:30 pm in Melbourne. */
export const RESET_AT = '2026-12-06T01:30:00Z'
export const DELETED_AT = '2026-12-06T02:00:00Z'

const COUNTS = {
  slices: 0,
  slices_done: 0,
  slices_failed: 0,
  candidates: 0,
  unique: 0,
  chosen: 0,
  researched: 15,
  skipped: 0,
  failed: 0,
  by_result: { pass: 2, director_review: 1, watch: 4 },
  resumes: 0,
  goal: null,
  good: 0,
  by_source: {},
  target: null,
  sweeps: 0,
  sweeps_done: 0,
  topped_up: 0,
}

/** A finished discovery run: US$3.60, 3 good leads. */
export function run(id: string, changes: Partial<Run> = {}): Run {
  return {
    id,
    app: 'lead_finder',
    mode: 'discovery',
    status: 'done',
    params: {},
    caps: {
      run_cap_usd: '20.00',
      max_companies: 20,
      company_cap_usd: '2.50',
      discovery_cap_usd: '8.00',
    },
    rules_version: 'r1',
    prompt_versions: 'p1',
    cost_usd: '3.60',
    web_searches: 0,
    claude_requests: 0,
    counts: COUNTS,
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    waiting_ahead: null,
    cancel_requested_at: null,
    created_at: '2026-12-01T04:00:00Z',
    started_at: '2026-12-01T04:00:01Z',
    finished_at: '2026-12-01T04:20:00Z',
    goal_leads: null,
    good_leads: 3,
    leads_by_source: { web: 0, property_daily: 0, arealytics: 0 },
    reset_at: null,
    reset_by_name: null,
    deleted_at: null,
    deleted_by_name: null,
    test_spend: false,
    ...changes,
  }
}

/** A lead row of a run: Northwind Advisory, Perth, B · 67, untouched. */
export function lead(id: string, changes: Partial<LeadRow> = {}): LeadRow {
  return {
    id,
    company: 'Northwind Advisory',
    result: 'pass',
    score: 67,
    score_checked: 90,
    band: 'research_first',
    city: 'Perth',
    suburb: null,
    industry: 'Professional services',
    staff_in_city: 120,
    office_m2: 1200,
    trigger_id: 'hot_industry_growth',
    trigger_label: 'Growing because its industry is booming',
    trigger_date: '2026-11-01',
    hubspot_status: 'new',
    hubspot_owner: null,
    status: 'new',
    origin: 'web',
    is_test: false,
    useful: null,
    note: null,
    cost_usd: '0.40',
    web_searches: 3,
    created_at: '2026-12-01T04:10:00Z',
    updated_at: '2026-12-01T04:10:00Z',
    run_id: RUN_A,
    contact_role: null,
    tier: 'B',
    confidence: 'high',
    excluded: null,
    has_property: false,
    reset_at: null,
    deleted_at: null,
    ...changes,
  } as LeadRow
}

export function signedIn(role: 'viewer' | 'staff' | 'admin', features: string[]) {
  return {
    auth_required: true,
    user: {
      id: 'u-1',
      email: 'jo@example.test',
      username: null,
      name: 'Jo Sample',
      position: null,
      role,
      apps: ['lead_finder'],
      features,
      hubspot_owner: null,
      active: true,
      last_signed_in_at: '2026-11-20T01:00:00Z',
      created_at: '2026-11-01T00:00:00Z',
    },
    session: { id: 'sess-1', current: true },
  }
}

export const STAFF = signedIn('staff', ['lead_finder.results', 'lead_finder.start_run'])
export const VIEWER = signedIn('viewer', ['lead_finder.results', 'lead_finder.start_run'])
export const ADMIN = signedIn('admin', [])

const RESET_NUMBERS = {
  runs: 1,
  runs_already_reset: 0,
  leads_reset: 12,
  leads_kept: 3,
  kept_in_hubspot: 2,
  kept_rejected: 1,
  kept_watched: 0,
  already_test: 0,
}

/** Choice 4's example: 12 leads reset, 3 kept (2 in HubSpot, 1 rejected), at up to US$2.50. */
export const RESET_PREVIEW = { ...RESET_NUMBERS, research_cap_usd: '2.50' }

export const RESET_DONE = { ...RESET_NUMBERS, reset_at: RESET_AT, run_ids: [RUN_A] }

/** A run and its 14 leads move to the recycle bin; its 2 leads in HubSpot stay. */
export const DELETE_PREVIEW = {
  runs: 1,
  runs_already_deleted: 0,
  leads: 14,
  leads_test: 0,
  leads_in_hubspot: 2,
}

export const RUNS_DELETED = { ...DELETE_PREVIEW, deleted_at: DELETED_AT, run_ids: [RUN_A] }
