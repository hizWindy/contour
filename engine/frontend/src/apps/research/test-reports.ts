/**
 * Made-up reports for the Research tests (PLAN-V29 T3-3), in the server's own shapes (T3-2's
 * `ReportRow`, `ReportOut`, `ReportPage` and `CurrentReport`). Made-up names only: Northwind,
 * Sample Logistics Pty Ltd, Jo Sample. Dates are worked out from now, so "3 days ago" reads true.
 */
import type { SignIn } from '@/api/hooks/auth'
import type {
  CompanyReport,
  CurrentReport,
  ReportOut,
  ReportPage,
  ReportRow,
  RunEvent,
} from '@/api/types'
import type { Feature } from '@/auth/can'

const DAY_MS = 24 * 60 * 60 * 1000

export const REPORT_ID = '7b2f0c1e-1111-2222-3333-444444444444'
export const OTHER_ID = '7b2f0c1e-5555-6666-7777-888888888888'
export const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
export const LEAD_ID = '99999999-2222-3333-4444-555555555555'

/** A moment `days` ago, as the server writes it. */
export function daysAgo(days: number, minutes = 0): string {
  return new Date(Date.now() - days * DAY_MS - minutes * 60_000).toISOString()
}

export function reportRow(overrides: Partial<ReportRow> = {}): ReportRow {
  return {
    id: REPORT_ID,
    company: 'Northwind',
    city: 'Melbourne',
    domain: 'northwind.com.au',
    hubspot_id: null,
    status: 'done',
    style: 'standard',
    result: 'pass',
    tier: 'B',
    score: 68,
    cost_usd: '0.412000',
    error: null,
    started_by: 'Jo Sample',
    mine: false,
    fresh: true,
    run_id: RUN_ID,
    created_at: daysAgo(3, 5),
    finished_at: daysAgo(3),
    ...overrides,
  }
}

/** A research going now. */
export function runningRow(overrides: Partial<ReportRow> = {}): ReportRow {
  return reportRow({
    id: OTHER_ID,
    status: 'running',
    result: null,
    tier: null,
    score: null,
    cost_usd: '0',
    created_at: daysAgo(0, 2),
    finished_at: null,
    fresh: false,
    ...overrides,
  })
}

export function companyReport(overrides: Partial<CompanyReport> = {}): CompanyReport {
  return {
    lead_id: LEAD_ID,
    company: 'Northwind',
    domain: 'northwind.com.au',
    city: 'Melbourne',
    industry: 'Logistics',
    hubspot_id: null,
    result: 'pass',
    result_label: 'Pass',
    tier: 'B',
    score: 68,
    summary: 'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
    left_out: null,
    facts: [
      {
        key: 'staff_in_city',
        label: 'Staff in the city',
        value: '320',
        source: 'signalhire',
        source_url: null,
        source_date: null,
        certainty: 'estimated',
      },
      {
        key: 'office_m2',
        label: 'Office size',
        value: 'About 3,000 m²',
        source: 'web',
        source_url: 'https://news.example.com/northwind-office',
        source_date: '2026-10',
        certainty: 'confirmed',
      },
    ],
    signs: [
      {
        kind: 'lease_ending',
        label: 'Lease ending',
        what_happened: 'The lease on its Melbourne office ends in 2027.',
        date: '2027-06',
        strength: 'medium',
        points: 10,
        source: 'property_daily',
        source_url: null,
        checked: true,
      },
      {
        kind: 'fast_growth',
        label: 'Fast growth',
        what_happened: 'Northwind is hiring 40 staff in Melbourne this year.',
        date: '2026-10-12',
        strength: 'very_high',
        points: 25,
        source: 'web',
        source_url: 'https://news.example.com/northwind-hiring',
        checked: false,
      },
    ],
    why_now: {
      reason: 'It is growing fast, and its lease ends within two years.',
      likely_next: 'It looks for a bigger office in 2026.',
      ask: ['How are you fitting the new team in?'],
      when: 'Lease ends June 2027.',
      size: 'About 3,000 m², estimated.',
      confidence: 'medium',
      missing: ['Who runs the move'],
      links: ['https://news.example.com/northwind-hiring'],
    },
    findings: [
      {
        text: 'Northwind opened a second Melbourne office in 2025.',
        url: 'https://news.example.com/northwind-second-office',
        published: '2025-08-01',
        angle: 'property',
        from_memory: false,
      },
    ],
    researched_at: daysAgo(3),
    ...overrides,
  }
}

export function reportOut(overrides: Partial<ReportOut> = {}): ReportOut {
  return { ...reportRow(), report: companyReport(), ...overrides }
}

export function reportPage(items: ReportRow[], overrides: Partial<ReportPage> = {}): ReportPage {
  return { total: items.length, items, who: 'all', empty_reason: null, ...overrides }
}

export function currentReport(overrides: Partial<CurrentReport> = {}): CurrentReport {
  return {
    report: null,
    fresh: false,
    running: null,
    reuse_days: 30,
    cost_usd: '0.38',
    question: 'Research Northwind? About US$0.38.',
    ...overrides,
  }
}

/** A person signed in with these ticks. */
export function signedInAs(
  role: 'platform_admin' | 'admin' | 'staff' | 'viewer',
  features: Feature[],
): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
    },
    platformAdminName: 'Al Sample',
  }
}

/** What `GET /auth/me` answers for that person. */
export function meAnswer(
  role: 'platform_admin' | 'admin' | 'staff' | 'viewer',
  features: Feature[],
) {
  const signIn = signedInAs(role, features)
  return {
    auth_required: true,
    user: signIn.state === 'signed_in' ? signIn.user : null,
    session: null,
    platform_admin_name: 'Al Sample',
  }
}

/** What `GET /auth/me` answers while sign-in is off. */
export const SIGN_IN_OFF = { auth_required: false, user: null, session: null }

/** One event of a research's run, as the findings stream sends it. */
export function runEvent(seq: number, type: RunEvent['type'], data: Record<string, unknown>) {
  return { seq, type, created_at: daysAgo(0), data }
}
