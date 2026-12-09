/**
 * Test spend on Admin's Runs and cost (PLAN-V34 T1-4's website half, choice 3): every total keeps
 * it, a line says this month's, and cost per good lead leaves it out, with the good leads of the
 * test set runs and the reset runs. The clock is Wednesday 11 Nov 2026, 9:00 am in Melbourne.
 * Then a test spend run's review bar and its own page. The Runs page's "Test spend" is in
 * `runs-page.test.tsx`.
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, RunSummary } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminRunsTab from '../admin/runs'
import { ReviewBar } from '../results/review-bar'
import RunPage from '../run'
import { barValue, dayLine, daysOf, monthTestSpend, statsOf } from '../admin/runs-stats'
import { testSpendLine } from './words'

const NOW = new Date('2026-11-10T22:00:00Z') // Wed 11 Nov, 9:00 am in Melbourne

/** Mon 9 Nov: a real run (US$26, 8 good leads) and a reset run (US$10, 2). Tue 10 Nov: US$30, 6. */
const SUMMARY: RunSummary = {
  since: '2026-10-02',
  days: [
    { date: '2026-11-09', cost_usd: '36.00', runs: 2, test_cost_usd: '10.00', test_runs: 1 },
    { date: '2026-11-10', cost_usd: '30.00', runs: 1, test_cost_usd: '0.00', test_runs: 0 },
  ],
  total_cost_usd: '66.00',
  total_runs: 3,
  total_test_cost_usd: '10.00',
  total_test_runs: 1,
}

function run(id: string, createdAt: string, cost: string, pass: number, testSpend: boolean): Run {
  return {
    id,
    app: 'lead_finder',
    mode: 'discovery',
    status: 'done',
    params: { cities: ['Perth'] },
    caps: {
      run_cap_usd: '150',
      max_companies: 100,
      company_cap_usd: '2.5',
      discovery_cap_usd: '60',
    },
    rules_version: 'v',
    prompt_versions: 'p',
    cost_usd: cost,
    web_searches: 3,
    claude_requests: 4,
    counts: {
      by_result: { pass, director_review: 0, watch: 1, drop: 0 },
    } as unknown as Run['counts'],
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    cancel_requested_at: null,
    waiting_ahead: null,
    created_at: createdAt,
    started_at: createdAt,
    finished_at: createdAt,
    goal_leads: null,
    good_leads: 0,
    leads_by_source: { web: 0, property_daily: 0, arealytics: 0 },
    reset_at: testSpend ? '2026-11-10T01:00:00Z' : null,
    reset_by_name: testSpend ? 'Jo Sample' : null,
    test_spend: testSpend,
  }
}

const RUNS: Run[] = [
  run('11111111-2222-3333-4444-000000000003', '2026-11-09T22:00:00Z', '30.00', 6, false),
  run('11111111-2222-3333-4444-000000000002', '2026-11-08T22:00:00Z', '10.00', 2, true),
  run('11111111-2222-3333-4444-000000000001', '2026-11-08T21:00:00Z', '26.00', 8, false),
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('test spend in the stats (choice 3)', () => {
  const days = daysOf(SUMMARY, RUNS, '2026-10-02', '2026-11-11')

  it('keeps every total, and leaves test spend out of cost per good lead', () => {
    const [, month, perGood] = statsOf(undefined, days, '2026-11-11')
    // This month is everything spent: US$66, 3 runs and all 16 good leads.
    expect(month).toMatchObject({ value: '66.00', detail: '3 runs, 16 good leads' })
    // Cost per good lead: US$56 (without the US$10 of test spend) over 14 good leads.
    expect(perGood).toMatchObject({ value: '4', detail: 'This month, 14 good leads' })
  })

  it('the day of a reset run: its bar and its line', () => {
    const ninth = days.find((day) => day.date === '2026-11-09')
    expect(ninth).toMatchObject({ cost: 36, good: 10, testCost: 10, testRuns: 1, realGood: 8 })
    expect(ninth ? barValue(ninth, 'month') : null).toBe(36)
    expect(ninth ? barValue(ninth, 'per-good') : null).toBe(3.25)
    expect(ninth ? dayLine(ninth, 'per-good') : '').toBe(
      'Mon 9 Nov: US$3.25 a good lead (8 good leads, US$26.00, without US$10.00 of test spend).',
    )
    expect(ninth ? dayLine(ninth, 'month') : '').toBe('Mon 9 Nov: 2 runs, US$36.00.')
  })

  it('this month’s line', () => {
    expect(monthTestSpend(days, '2026-11-11')).toEqual({ cost: '10.00', runs: 1 })
    expect(testSpendLine('10.00', 1)).toBe(
      "Test spend this month: US$10.00, from 1 test set or reset run. It's in every total, but not in the cost per good lead.",
    )
    expect(testSpendLine('0.00', 0)).toBe('No test spend this month.')
  })
})

describe('Admin, Runs and cost, with test spend', () => {
  it('says this month’s test spend, and the stats keep their totals', async () => {
    mockApi({
      '/api/v1/runs/summary': SUMMARY,
      '/api/v1/runs': { total: RUNS.length, items: RUNS },
      '/api/v1/lead-finder/leads/reject-reasons': { days: 90, total: 0, reasons: [] },
    })
    const { user } = renderWithProviders(<AdminRunsTab />)
    const tabs = await screen.findByRole('tablist', { name: 'What to show' })
    expect(
      screen.getByText(
        "Test spend this month: US$10.00, from 1 test set or reset run. It's in every total, but not in the cost per good lead.",
      ),
    ).toBeInTheDocument()
    expect(within(tabs).getByRole('tab', { name: /^This month/ })).toHaveTextContent('US$66.00')
    const perGood = within(tabs).getByRole('tab', { name: /Cost per good lead/ })
    await user.click(perGood)
    expect(perGood).toHaveTextContent('US$4.00')
  })
})

describe('a test spend run’s cost per good lead, on its review bar and its page', () => {
  const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'

  it('the review bar says it is test spend', async () => {
    mockApi({
      [`/api/v1/lead-finder/review/${RUN_ID}`]: {
        run_id: RUN_ID,
        cities: ['Perth'],
        status: 'done',
        scheduled: false,
        good_leads: 3,
        watch: 4,
        drop: 5,
        cost_usd: '3.60',
        cost_per_good_lead_usd: null,
        hubspot_write_enabled: true,
        hubspot_write_off: null,
        test_spend: true,
      },
    })
    const tick = {
      selected: new Set<string>(),
      pageIds: [],
      onToggle: vi.fn(),
      onTogglePage: vi.fn(),
    }
    renderWithProviders(<ReviewBar runId={RUN_ID} tick={tick} onDone={vi.fn()} />)
    const bar = await screen.findByRole('region', { name: "Review this run's leads" })
    expect(
      await within(bar).findByText(/It's test spend, so it has no cost per good lead\.$/),
    ).toBeInTheDocument()
    expect(within(bar).queryByText(/No good leads yet/)).toBeNull()
  })

  it('the run’s page counts its good leads, with no cost for each', async () => {
    mockApi({
      [`/api/v1/runs/${RUN_ID}`]: run(RUN_ID, '2026-11-09T22:00:00Z', '3.60', 3, true),
    })
    renderWithProviders(
      <Routes>
        <Route path="/runs/:runId" element={<RunPage />} />
      </Routes>,
      { route: `/runs/${RUN_ID}` },
    )
    // The cost and each good lead sit in the run's story (design 2C, 9 Dec 2026)
    const cost = await screen.findByRole('region', { name: 'How the run went' })
    expect(
      await within(cost).findByText(/^Good leads \(Pass or Director review\):/),
    ).toHaveTextContent('Good leads (Pass or Director review): 3')
    expect(
      within(cost).getByText("It's test spend, so it has no cost per good lead."),
    ).toBeInTheDocument()
    expect(within(cost).queryByText(/each$/)).toBeNull()
  })
})
