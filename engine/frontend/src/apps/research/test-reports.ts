/**
 * Made-up reports for the Research tests (PLAN-V29 T3-3), in the server's own shapes (T3-2's
 * `ReportRow`, `ReportOut`, `ReportPage` and `CurrentReport`). Made-up names only: Northwind,
 * Sample Logistics Pty Ltd, Jo Sample, Dana Reid, Priya Nair. When a research ran is worked out
 * from now, so "3 days ago" reads true; what the research found keeps its own dates.
 *
 * PLAN-V32 T3-4: `companyReport` is a report saved with the brief's parts (who they are, the likely
 * project, the room, the boosters and dampeners, and the new facts and signs), and `reportOut` adds
 * the answer's side panel (who to call, Growth). `inHubSpot` is the same company in HubSpot, the
 * fullest page (the height check, `scripts/report-height.js`). `oldCompanyReport` was saved before
 * PLAN-V32: none of the new parts, and no `brief`.
 */
import type { SignIn } from '@/api/hooks/auth'
import type {
  CompanyReport,
  CurrentReport,
  GrowthSummary,
  MonthCount,
  ReportOut,
  ReportListRow,
  ReportPage,
  ReportRow,
  RunEvent,
  WhoToCall,
} from '@/api/types'
import type { Feature } from '@/auth/can'

const DAY_MS = 24 * 60 * 60 * 1000

export const REPORT_ID = '7b2f0c1e-1111-2222-3333-444444444444'
export const OTHER_ID = '7b2f0c1e-5555-6666-7777-888888888888'
export const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
export const LEAD_ID = '99999999-2222-3333-4444-555555555555'
/** The company's id in HubSpot, for `inHubSpot`. */
export const HUBSPOT_ID = '5550123'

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

/** A report saved before PLAN-V32 (choice 30): its own parts only, and no `brief`. */
export function oldCompanyReport(overrides: Partial<CompanyReport> = {}): CompanyReport {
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

/** One leader or job title to call, as the side panel sends it. */
export function person(overrides: Partial<WhoToCall> = {}): WhoToCall {
  return {
    name: 'Dana Reid',
    title: 'Chief Executive Officer',
    source_url: 'https://news.example.com/northwind-new-ceo',
    hubspot_mark: 'not_in_hubspot',
    hubspot_matches: 0,
    hubspot_url: null,
    last_call_at: null,
    last_call_outcome: null,
    ...overrides,
  }
}

/** `counts` one a month, oldest first, ending in November 2026. */
function months(counts: readonly number[]): MonthCount[] {
  const end = 2026 * 12 + 10 // November 2026, January being 0
  return counts.map((count, index) => {
    const at = end - (counts.length - 1 - index)
    const month = String((at % 12) + 1).padStart(2, '0')
    return { month: `${String(Math.floor(at / 12))}-${month}-01`, count }
  })
}

/** Core Signal's saved numbers for Northwind, as the Growth part shows them (made up). */
export function growthNumbers(overrides: Partial<GrowthSummary> = {}): GrowthSummary {
  return {
    source: 'core_signal',
    source_name: 'Core Signal',
    read_at: '2026-11-27T01:00:00Z',
    read_on: '2026-11-27',
    headcount_now: 340,
    headcount_12m_ago: 300,
    headcount_change_12m: 13.3,
    headcount_au: 300,
    au_scope: 'australia',
    headcount_line: months(Array.from({ length: 24 }, (_, index) => 270 + index * 3)),
    open_jobs: 12,
    open_jobs_trend: 'up',
    open_jobs_line: months([6, 7, 8, 9, 11, 12]),
    words: '340 staff, up 13% in 12 months (Core Signal, 27 Nov)',
    ...overrides,
  }
}

/**
 * A report saved with the brief's parts (PLAN-V32 T3-1 and T3-2). Its findings keep their own
 * dates, from late 2026: a test that reads them fixes today (5 Dec 2026).
 */
export function companyReport(overrides: Partial<CompanyReport> = {}): CompanyReport {
  return {
    ...oldCompanyReport(),
    brief: true,
    summary: 'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
    who_they_are: [
      'A freight and logistics firm with its head office in Melbourne.',
      'About 340 staff in Melbourne, and smaller offices in Sydney and Brisbane.',
      'Growing through new contracts with national retailers.',
    ],
    facts: [
      {
        key: 'staff_in_city',
        label: 'Staff in the city',
        value: '340',
        source: 'signalhire',
        source_url: null,
        source_date: null,
        certainty: 'estimated',
      },
      {
        key: 'office_address',
        label: 'Office address',
        value: 'Level 4, 12 Sample Street, Melbourne',
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        source_date: '2026-10',
        certainty: 'confirmed',
      },
      {
        key: 'office_m2',
        label: 'Office size',
        value: '2,500',
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        source_date: '2026-10',
        certainty: 'confirmed',
      },
      {
        key: 'lease_end',
        label: 'Lease end',
        value: '2028-03',
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        source_date: '2026-10',
        certainty: 'confirmed',
      },
      {
        key: 'last_fitout',
        label: 'Last fit-out',
        value: '2018-03',
        source: 'web',
        source_url: 'https://news.example.com/northwind-fitout',
        source_date: '2018-03-20',
        certainty: 'confirmed',
      },
      {
        key: 'office_since',
        label: 'In its office since',
        value: '2015',
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        source_date: '2026-10',
        certainty: 'confirmed',
      },
      {
        key: 'open_roles',
        label: 'Open roles',
        value: '12 office roles in Melbourne',
        source: 'web',
        source_url: 'https://jobs.example.com/northwind',
        source_date: '2026-11-30',
        certainty: 'confirmed',
      },
      {
        key: 'tender_only',
        label: 'Buys only through tender portals',
        value: 'No',
        source: 'web',
        source_url: null,
        source_date: null,
        certainty: 'estimated',
      },
    ],
    signs: [
      {
        kind: 'fast_growth',
        label: 'Fast growth',
        what_happened: 'Hiring 40 staff in Melbourne this year.',
        date: '2026-10-12',
        strength: 'very_high',
        points: 25,
        source: 'web',
        source_url: 'https://news.example.com/northwind-hiring',
        checked: false,
      },
      {
        kind: 'new_leader',
        label: 'New leader',
        what_happened: 'New CEO, from a larger rival.',
        date: '2026-11-14',
        strength: 'high',
        points: 15,
        source: 'web',
        source_url: 'https://news.example.com/northwind-new-ceo',
        checked: true,
      },
      {
        kind: 'big_contract',
        label: 'Big new contract',
        what_happened: 'Won a national contract with a large retailer.',
        date: '2026-09-20',
        strength: 'high',
        points: 15,
        source: 'web',
        source_url: 'https://news.example.com/northwind-contract',
        checked: true,
      },
      {
        kind: 'lease_ending',
        label: 'Lease ending',
        what_happened: 'The lease on its Melbourne office ends in March 2028.',
        date: '2028-03',
        strength: 'medium',
        points: 10,
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        checked: true,
      },
      {
        kind: 'long_tenure',
        label: 'More than 5 years at one address',
        what_happened: 'In the same office since 2015.',
        date: null,
        strength: 'medium',
        points: 10,
        source: 'property_daily',
        source_url: 'https://property.example.com/northwind-lease',
        checked: true,
      },
      {
        kind: 'capital_raise',
        label: 'Raised money',
        what_happened: 'Raised A$20M from investors in August.',
        date: '2026-08-20',
        strength: 'medium',
        points: 5,
        source: 'web',
        source_url: 'https://news.example.com/northwind-raise',
        checked: true,
      },
      {
        kind: 'return_to_office',
        label: 'Back to the office',
        what_happened: 'Asked staff back to the office four days a week.',
        date: '2026-09-01',
        strength: 'low',
        points: 5,
        source: 'web',
        source_url: 'https://news.example.com/northwind-office-days',
        checked: true,
      },
    ],
    why_now: {
      reason:
        'Hiring 40 people in Melbourne, its lease ends in March 2028, and no new office or advisor is picked yet.',
      likely_next: 'It looks for a bigger office in 2027.',
      ask: ['How are you fitting the new team in?'],
      when: 'Lease ends March 2028.',
      size: 'About 3,400 m², about $5.1M fitout (estimated: 340 staff x 10 m² x $1,500 per m²).',
      confidence: 'medium',
      missing: ['No decision maker named'],
      links: ['https://news.example.com/northwind-hiring'],
    },
    size: {
      m2: 3400,
      estimated: true,
      fitout_aud: '5100000',
      basis: 'staff',
      staff: 340,
      m2_per_staff: 10,
      rate_per_m2_aud: '1500',
      needed_by: null,
      text: 'About 3,400 m², about $5.1M fitout (estimated: 340 staff x 10 m² x $1,500 per m²).',
      source_url: null,
    },
    room: { office_m2: 2500, staff: 340, m2_per_person: 7, estimated: true },
    boosters: [
      {
        id: 'buys_strategy',
        label:
          'Talks about culture, hybrid work or green-building ratings (NABERS, Green Star), and hires firms directly',
        evidence: 'Its careers page talks about culture and a 5 star NABERS rating.',
        source: 'web',
        source_url: 'https://news.example.com/northwind-culture',
      },
    ],
    dampeners: [
      {
        id: 'recent_fitout',
        label: 'A fitout or move in that city in the last 5 years',
        state: 'not_found',
        source: 'web',
      },
      { id: 'procurement', label: 'Procurement red flags', state: 'not_found', source: 'web' },
    ],
    ...overrides,
  }
}

/** Who to call at Northwind while it isn't in HubSpot: every leader is "Not in HubSpot yet". */
export function whoToCall(): WhoToCall[] {
  return [
    person(),
    person({
      name: 'Priya Nair',
      title: 'Head of Property',
      source_url: 'https://news.example.com/northwind-team',
    }),
    person({ name: null, title: 'Facilities manager', source_url: null, hubspot_mark: 'no_name' }),
  ]
}

export function reportOut(overrides: Partial<ReportOut> = {}): ReportOut {
  return {
    ...reportRow(),
    report: companyReport(),
    who_to_call: whoToCall(),
    hubspot: null,
    growth: { state: 'numbers', numbers: growthNumbers(), problem: null },
    ...overrides,
  }
}

/** The same report of Northwind once it is in HubSpot: the fullest page, with In HubSpot. */
export function inHubSpot(overrides: Partial<ReportOut> = {}): ReportOut {
  return reportOut({
    hubspot_id: HUBSPOT_ID,
    report: companyReport({ hubspot_id: HUBSPOT_ID }),
    who_to_call: [
      person(),
      person({
        name: 'Priya Nair',
        title: 'Head of Property',
        source_url: 'https://news.example.com/northwind-team',
        hubspot_mark: 'in_hubspot',
        hubspot_matches: 1,
        hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-1/77',
        last_call_at: '2026-11-03T00:30:00Z',
        last_call_outcome: 'No answer',
      }),
      person({
        name: null,
        title: 'Facilities manager',
        source_url: null,
        hubspot_mark: 'no_name',
      }),
    ],
    hubspot: {
      owner: 'Tom Hale',
      last_contacted: '2026-11-03',
      open_deals: 1,
      hubspot_url: `https://app.hubspot.com/contacts/1/company/${HUBSPOT_ID}`,
    },
    ...overrides,
  })
}

export function reportPage(
  items: ReportListRow[],
  overrides: Partial<ReportPage> = {},
): ReportPage {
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
