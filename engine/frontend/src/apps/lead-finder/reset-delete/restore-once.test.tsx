/**
 * Restore sends once at a time (the PLAN-V34 T1-6 check: a double click on Restore sent two, and
 * the second said "0 runs restored."). Each Restore is disabled from the click until its answer,
 * on a run's page, on the Runs page and on Results. A Restore that finds nothing to do says so.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import ResultsPage from '../results'
import RunPage from '../run'
import RunsPage from '../run/list'
import { ADMIN, DELETED_AT, lead, RESET_AT, run, RUN_A, RUN_DELETED, STAFF } from './fixtures'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})

afterEach(() => {
  toast.dismiss()
  vi.useRealTimers()
})

function posts(calls: Call[], path: string): unknown[] {
  return calls.filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
}

/** Two clicks with nothing between them, faster than any answer. */
function doubleClick(button: HTMLElement): void {
  fireEvent.click(button)
  fireEvent.click(button)
}

const RESET_RUN = run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true })

function renderRun() {
  return renderWithProviders(
    <Routes>
      <Route path="/runs/:runId" element={<RunPage />} />
    </Routes>,
    { route: `/runs/${RUN_A}` },
  )
}

describe('Restore on a reset run’s page', () => {
  it('sends once for a double click, and waits for its answer', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: RESET_RUN,
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
      '/api/v1/lead-finder/runs/reset/restore': { runs: 1, restored: 12, stayed_test: 0 },
    })
    renderRun()
    const notice = await screen.findByRole('region', { name: 'This run is reset' })
    const restore = within(notice).getByRole('button', { name: 'Restore this run from its Reset' })
    doubleClick(restore)
    expect(restore).toBeDisabled()
    expect(await screen.findByText('Restored 12 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset/restore')).toHaveLength(1)
    await waitFor(() => {
      expect(restore).toBeEnabled()
    })
  })

  it('says nothing changed when someone restored it first', async () => {
    mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: RESET_RUN,
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
      '/api/v1/lead-finder/runs/reset/restore': { runs: 0, restored: 0, stayed_test: 0 },
    })
    const { user } = renderRun()
    const notice = await screen.findByRole('region', { name: 'This run is reset' })
    await user.click(
      within(notice).getByRole('button', { name: 'Restore this run from its Reset' }),
    )
    expect(
      await screen.findByText("Nothing changed: this run isn't reset any more."),
    ).toBeInTheDocument()
    expect(screen.queryByText('0 runs restored.')).toBeNull()
  })
})

describe('Restore on the Runs page', () => {
  it('a reset run’s Restore sends once for a double click', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': STAFF,
      '/api/v1/runs': { total: 1, items: [RESET_RUN] },
      '/api/v1/lead-finder/runs/reset/restore': { runs: 1, restored: 12, stayed_test: 0 },
    })
    renderWithProviders(<RunsPage />, { route: '/runs' })
    const restore = await screen.findByRole('button', { name: /from its Reset$/ })
    doubleClick(restore)
    expect(restore).toBeDisabled()
    expect(await screen.findByText('Restored 12 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset/restore')).toHaveLength(1)
  })

  it('an admin’s Restore of a deleted run sends once for a double click', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': ADMIN,
      '/api/v1/runs': (call: Call) =>
        Response.json(
          call.search.includes('include_deleted=true')
            ? {
                total: 1,
                items: [run(RUN_DELETED, { deleted_at: DELETED_AT, deleted_by_name: 'Jo Sample' })],
              }
            : { total: 0, items: [] },
        ),
      '/api/v1/lead-finder/runs/delete/restore': { runs: 1, leads: 14 },
    })
    const { user } = renderWithProviders(<RunsPage />, { route: '/runs' })
    await user.click(await screen.findByRole('switch', { name: 'Show deleted' }))
    const restore = await screen.findByRole('button', { name: /from the recycle bin$/ })
    doubleClick(restore)
    expect(await screen.findByText('Run restored, with its 14 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/delete/restore')).toHaveLength(1)
  })
})

describe('Restore on Results', () => {
  it('an admin’s Restore of a deleted lead sends once for a double click', async () => {
    const gone = lead('10000000-0000-4000-8000-000000000005', {
      company: 'Sample Duplicate',
      deleted_at: DELETED_AT,
    })
    const calls = mockApi({
      '/api/v1/auth/me': ADMIN,
      '/api/v1/lead-finder/leads': { total: 1, items: [gone] },
      '/api/v1/lead-finder/leads/delete/restore': { restored: 1 },
    })
    asLaptop()
    renderWithProviders(<ResultsPage />, { route: '/results?include_deleted=true' })
    const restore = await screen.findByRole('button', {
      name: 'Restore Sample Duplicate from the recycle bin',
    })
    doubleClick(restore)
    expect(restore).toBeDisabled()
    expect(await screen.findByText('Lead restored.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/leads/delete/restore')).toHaveLength(1)
  })
})
