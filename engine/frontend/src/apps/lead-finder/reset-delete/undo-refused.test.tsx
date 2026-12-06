/**
 * An Undo the server refuses says why, in the server's own words (the PLAN-V34 T1-6 check): an
 * Undo is its maker's or an admin's (403 `admin_only`), and only for a while (409
 * `undo_too_late`). Then nothing changes, and the toast says what still works.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import ResultsPage from '../results'
import RunPage from '../run'
import RunsPage from '../run/list'
import {
  DELETE_PREVIEW,
  DELETED_AT,
  lead,
  RESET_DONE,
  RESET_PREVIEW,
  run,
  RUN_A,
  RUNS_DELETED,
  STAFF,
} from './fixtures'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})

afterEach(() => {
  toast.dismiss()
  vi.useRealTimers()
})

/** A refusal as the server sends it. */
function refused(status: number, title: string, detail: string, code: string): Response {
  return Response.json({ title, status, detail, code }, { status })
}

function undos(calls: Call[], path: string): Call[] {
  return calls.filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
}

describe('an Undo the server refuses', () => {
  it('a late Reset’s Undo on the Runs page says it is too late, and what still works', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': STAFF,
      '/api/v1/runs': { total: 1, items: [run(RUN_A)] },
      '/api/v1/lead-finder/runs/reset/preview': RESET_PREVIEW,
      '/api/v1/lead-finder/runs/reset': RESET_DONE,
      '/api/v1/lead-finder/runs/reset/undo': () =>
        refused(
          409,
          'Too late to undo',
          'Too late to undo. Restore the run from its page instead.',
          'undo_too_late',
        ),
    })
    const { user } = renderWithProviders(<RunsPage />, { route: '/runs' })
    await user.click(await screen.findByRole('checkbox', { name: /^Tick the run of/ }))
    await user.click(screen.getByRole('button', { name: 'Reset run' }))
    const box = await screen.findByRole('alertdialog', { name: 'Reset this run?' })
    await within(box).findByText(/12 leads become test leads/)
    await user.click(within(box).getByRole('button', { name: 'Reset run' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Too late to undo')).toBeInTheDocument()
    expect(
      screen.getByText('Too late to undo. Restore the run from its page instead.'),
    ).toBeInTheDocument()
    expect(undos(calls, '/lead-finder/runs/reset/undo')).toHaveLength(1)
  })

  it('someone else’s Delete on a run’s page: only its maker or an Admin can undo it', async () => {
    mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: run(RUN_A),
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
      '/api/v1/lead-finder/runs/delete/preview': DELETE_PREVIEW,
      '/api/v1/lead-finder/runs/delete': RUNS_DELETED,
      '/api/v1/lead-finder/runs/delete/undo': () =>
        refused(
          403,
          'Admins only',
          'Only the person who deleted this, or an Admin, can undo it.',
          'admin_only',
        ),
    })
    const { user } = renderWithProviders(
      <Routes>
        <Route path="/runs/:runId" element={<RunPage />} />
      </Routes>,
      { route: `/runs/${RUN_A}` },
    )
    await user.click(await screen.findByRole('button', { name: 'Delete run' }))
    const box = await screen.findByRole('alertdialog')
    await waitFor(() => {
      expect(within(box).getByRole('button', { name: 'Delete run' })).toBeEnabled()
    })
    await user.click(within(box).getByRole('button', { name: 'Delete run' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Admins only')).toBeInTheDocument()
    expect(
      screen.getByText('Only the person who deleted this, or an Admin, can undo it.'),
    ).toBeInTheDocument()
  })

  it('a late Undo of one lead’s Delete on Results says an Admin can restore it', async () => {
    const northwind = lead('10000000-0000-4000-8000-000000000001')
    mockApi({
      '/api/v1/auth/me': STAFF,
      '/api/v1/lead-finder/leads': { total: 1, items: [northwind] },
      [`/api/v1/lead-finder/review/${RUN_A}`]: {
        run_id: RUN_A,
        cities: ['Perth'],
        status: 'done',
        scheduled: false,
        good_leads: 1,
        watch: 0,
        drop: 0,
        cost_usd: '3.60',
        cost_per_good_lead_usd: '3.60',
        hubspot_write_enabled: true,
        hubspot_write_off: null,
        test_spend: false,
      },
      '/api/v1/lead-finder/leads/delete': {
        deleted: 1,
        in_hubspot: 0,
        already_deleted: 0,
        deleted_at: DELETED_AT,
        lead_ids: [northwind.id],
      },
      '/api/v1/lead-finder/leads/delete/undo': () =>
        refused(
          409,
          'Too late to undo',
          'Too late to undo. An Admin can restore it.',
          'undo_too_late',
        ),
    })
    asLaptop()
    const { user } = renderWithProviders(<ResultsPage />, {
      route: `/results?run_id=${RUN_A}`,
    })
    const bar = await screen.findByRole('region', { name: "Review this run's leads" })
    await user.click(await screen.findByRole('checkbox', { name: 'Tick Northwind Advisory' }))
    await user.click(within(bar).getByRole('button', { name: 'Delete' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Too late to undo')).toBeInTheDocument()
    expect(screen.getByText('Too late to undo. An Admin can restore it.')).toBeInTheDocument()
  })
})
