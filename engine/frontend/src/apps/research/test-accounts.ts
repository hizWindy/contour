/**
 * Made-up picks for the My accounts tests (PLAN-V29 T4-2), in the server's own shapes
 * (`AccountPicksPage`, `AccountPickOut`, `AccountReason` and `AccountScanOut`), with the server's
 * own sentences (`apps/companies/accounts/words.py`). Made-up names only: Northwind, Sample
 * Logistics Pty Ltd, Sample Freight. Web pages are on example.com. Only tests import it.
 */
import type { AccountPick, AccountPicksPage, AccountReason, AccountScan } from '@/api/types'
import { REPORT_ID } from './test-reports'

export const PICKS = '/api/v1/companies/accounts/picks'
/** November 2026, as the server sends a month: its first day. */
export const MONTH = '2026-11-01'

/** The server's sentences, as `words.py` has them. */
export const SERVER_WORDS = {
  namesOff:
    "Ranked from our own data only. The news isn't checked while HubSpot names may not go to Claude.",
  scanOff:
    'Your accounts are picked once a month, and the monthly scan is off for now. Your Platform admin can switch it on in Admin, Schedules.',
  noHubSpotUser: 'Your account has no HubSpot user, so it owns no HubSpot companies to pick from.',
} as const

export function reason(overrides: Partial<AccountReason> = {}): AccountReason {
  return {
    kind: 'growth',
    text: 'Northwind is hiring 40 people in Melbourne.',
    day: '2026-11-12',
    source: 'news.example.com',
    url: 'https://news.example.com/northwind-hiring',
    jump: false,
    ...overrides,
  }
}

export function pick(overrides: Partial<AccountPick> = {}): AccountPick {
  return {
    rank: 1,
    hubspot_id: '9001',
    company: 'Northwind',
    city: 'Melbourne',
    domain: 'northwind.example.com',
    staff: 120,
    last_activity: '2026-10-20',
    score: 88,
    jump: true,
    reasons: [
      reason({
        kind: 'leader',
        text: 'A new chief executive started on 3 Nov.',
        day: '2026-11-03',
        url: 'https://news.example.com/northwind-new-ceo',
        jump: true,
      }),
      reason({
        kind: 'report_sign',
        text: 'The research report found the Melbourne lease may end in 2027.',
        day: null,
        source: 'Research',
        url: `/research/${REPORT_ID}`,
      }),
    ],
    ...overrides,
  }
}

/** Three picks: Northwind to jump on now, then Sample Logistics Pty Ltd and Sample Freight. */
export const THREE_PICKS: readonly AccountPick[] = [
  pick(),
  pick({
    rank: 2,
    hubspot_id: '9002',
    company: 'Sample Logistics Pty Ltd',
    city: 'Perth',
    domain: null,
    staff: 300,
    last_activity: '2026-10-12',
    score: 61,
    jump: false,
    reasons: [
      reason({
        kind: 'lease_end',
        text: 'Property Daily: the Perth lease ends June 2027.',
        day: '2027-06-30',
        source: 'Property Daily',
        url: 'https://propertydaily.example.com/records/42',
      }),
    ],
  }),
  pick({
    rank: 3,
    hubspot_id: '9003',
    company: 'Sample Freight',
    city: null,
    domain: null,
    staff: null,
    last_activity: null,
    score: 40,
    jump: false,
    reasons: [
      reason({
        kind: 'office',
        text: 'Sample Freight is looking at a second office.',
        day: '2026-11-09',
        source: 'news.example.com',
        url: 'https://news.example.com/sample-freight-office',
      }),
    ],
  }),
]

export function scan(overrides: Partial<AccountScan> = {}): AccountScan {
  return {
    id: '5c1d2e3f-1111-2222-3333-444444444444',
    month: MONTH,
    status: 'done',
    news: 'checked',
    words: null,
    finished_at: '2026-11-02T20:00:00Z',
    ...overrides,
  }
}

export function picksPage(
  items: readonly AccountPick[] = THREE_PICKS,
  overrides: Partial<AccountPicksPage> = {},
): AccountPicksPage {
  return {
    month: MONTH,
    scan: scan(),
    scan_on: true,
    next_scan_on: '2026-12-07',
    total: items.length,
    items: [...items],
    empty_reason: null,
    ...overrides,
  }
}

/** No list: `reason` says why, in the server's words. */
export function noPicks(
  reason: string,
  overrides: Partial<AccountPicksPage> = {},
): AccountPicksPage {
  return picksPage([], {
    month: null,
    scan: null,
    total: 0,
    empty_reason: reason,
    ...overrides,
  })
}
