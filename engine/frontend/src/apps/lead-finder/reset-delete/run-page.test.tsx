/**
 * Reset and Delete on a run's own page (PLAN-V34 T1-5, choices 4, 5, 9, 10 and 13): Reset run and
 * Delete run once it has ended, each with its box and Undo; a reset run's label with Restore; a
 * deleted run's with Restore for admins; and "Show reset leads". A Viewer sees no button.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import RunPage from '../run'
import {
  ADMIN,
  DELETE_PREVIEW,
  DELETED_AT,
  lead,
  RESET_AT,
  RESET_DONE,
  RESET_PREVIEW,
  run,
  RUN_A,
  RUNS_DELETED,
  STAFF,
  VIEWER,
} from './fixtures'

beforeEach(() => {
  // 6 Dec 2026 in Melbourne, so "Reset 6 Dec by Jo Sample" leaves the year out in any year.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file, and shows a new page the ones still up.
  toast.dismiss()
  vi.useRealTimers()
})

const REAL_LEAD = lead('11111111-aaaa-bbbb-cccc-000000000001', { company: 'Sample Logistics' })
const RESET_LEAD = lead('11111111-aaaa-bbbb-cccc-000000000002', {
  is_test: true,
  reset_at: RESET_AT,
})

function serve(me: unknown, current: Run): Call[] {
  return mockApi({
    '/api/v1/auth/me': me,
    [`/api/v1/runs/${RUN_A}`]: current,
    '/api/v1/lead-finder/leads': (call: Call) =>
      Response.json(
        call.search.includes('include_tests=true')
          ? { total: 2, items: [REAL_LEAD, RESET_LEAD] }
          : { total: 1, items: [REAL_LEAD] },
      ),
    '/api/v1/lead-finder/runs/reset/preview': RESET_PREVIEW,
    '/api/v1/lead-finder/runs/reset': RESET_DONE,
    '/api/v1/lead-finder/runs/reset/undo': { runs: 1, restored: 12, stayed_test: 0 },
    '/api/v1/lead-finder/runs/reset/restore': { runs: 1, restored: 12, stayed_test: 1 },
    '/api/v1/lead-finder/runs/delete/preview': DELETE_PREVIEW,
    '/api/v1/lead-finder/runs/delete': RUNS_DELETED,
    '/api/v1/lead-finder/runs/delete/undo': { runs: 1, leads: 14 },
    '/api/v1/lead-finder/runs/delete/restore': { runs: 1, leads: 14 },
  })
}

function posts(calls: Call[], path: string): unknown[] {
  return calls
    .filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
    .map((call) => call.body)
}

function renderRun() {
  return renderWithProviders(
    <Routes>
      <Route path="/runs/:runId" element={<RunPage />} />
    </Routes>,
    { route: `/runs/${RUN_A}` },
  )
}

async function heading() {
  return screen.findByRole('heading', { level: 1, name: 'Run aaaaaaaa' })
}

type User = ReturnType<typeof renderRun>['user']

/** The run's companies are in their box's panel (PLAN-V36 T3-4). */
async function openCompanies(user: User): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Show all, Companies from this run' }))
  return screen.findByRole('dialog', { name: 'Companies from this run' })
}

describe('Reset run and Delete run on a run’s page', () => {
  it('Reset run asks first with the numbers, then Undo puts it back', async () => {
    const calls = serve(STAFF, run(RUN_A))
    const { user } = renderRun()
    await heading()
    await user.click(await screen.findByRole('button', { name: 'Reset run' }))
    const box = await screen.findByRole('alertdialog', { name: 'Reset this run?' })
    expect(
      await within(box).findByText(
        '12 leads become test leads, so the next runs can research these companies again, at up to US$2.50 each.',
      ),
    ).toBeInTheDocument()
    await user.click(within(box).getByRole('button', { name: 'Reset run' }))
    expect(await screen.findByText('Run reset. 12 leads are test leads now.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset')).toEqual([{ run_ids: [RUN_A] }])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/runs/reset/undo')).toEqual([
        { run_ids: [RUN_A], reset_at: RESET_AT },
      ])
    })
  })

  it('Delete run asks first with the numbers, then Undo brings it back', async () => {
    const calls = serve(STAFF, run(RUN_A))
    const { user } = renderRun()
    await heading()
    await user.click(await screen.findByRole('button', { name: 'Delete run' }))
    const box = await screen.findByRole('alertdialog', {
      name: 'Delete this run and its 14 leads?',
    })
    expect(within(box).getByText(/^They move to the recycle bin\./)).toBeInTheDocument()
    await user.click(within(box).getByRole('button', { name: 'Delete run' }))
    expect(await screen.findByText('Run deleted, with its 14 leads.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/runs/delete/undo')).toEqual([
        { run_ids: [RUN_A], deleted_at: DELETED_AT },
      ])
    })
  })

  it('a run still going has neither: it can be stopped first', async () => {
    serve(STAFF, run(RUN_A, { status: 'running', finished_at: null }))
    renderRun()
    await heading()
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset run' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete run' })).toBeNull()
  })

  it('a Viewer sees no button, and a reset run’s label without Restore', async () => {
    serve(VIEWER, run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }))
    renderRun()
    await heading()
    const notice = await screen.findByRole('region', { name: 'This run is reset' })
    expect(within(notice).getByText('Reset 6 Dec by Jo Sample.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset run' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete run' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull()
  })
})

describe('a reset run’s page (choices 5 and 13)', () => {
  it('says who reset it, restores it, and Show reset leads lists its test leads', async () => {
    const calls = serve(
      STAFF,
      run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }),
    )
    const { user } = renderRun()
    await heading()
    const notice = await screen.findByRole('region', { name: 'This run is reset' })
    expect(within(notice).getByText('Reset 6 Dec by Jo Sample.')).toBeInTheDocument()
    // It's reset already: Reset run gives way to Restore.
    expect(screen.queryByRole('button', { name: 'Reset run' })).toBeNull()

    const panel = within(await openCompanies(user))
    const companies = panel.getByRole('switch', { name: 'Show reset leads' })
    expect(companies).not.toBeChecked()
    expect(await panel.findByText('Sample Logistics')).toBeInTheDocument()
    expect(panel.queryByText('Northwind Advisory')).toBeNull()
    await user.click(companies)
    expect(await panel.findByText('Northwind Advisory')).toBeInTheDocument()
    const reset = panel.getByText('Northwind Advisory').closest('tr')
    expect(reset && within(reset).getByText('Reset')).toBeInTheDocument()
    expect(
      calls.some(
        (call) =>
          call.path === '/api/v1/lead-finder/leads' && call.search.includes('include_tests=true'),
      ),
    ).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await user.click(
      within(notice).getByRole('button', { name: 'Restore this run from its Reset' }),
    )
    expect(
      await screen.findByText(
        'Restored 12 leads. 1 stayed a test lead, because its company has a newer lead.',
      ),
    ).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset/restore')).toEqual([{ run_ids: [RUN_A] }])
  })

  it('a real run has no Show reset leads', async () => {
    serve(STAFF, run(RUN_A))
    const { user } = renderRun()
    await heading()
    const panel = within(await openCompanies(user))
    expect(await panel.findByText('Sample Logistics')).toBeInTheDocument()
    expect(panel.queryByRole('switch', { name: 'Show reset leads' })).toBeNull()
  })
})

describe('a deleted run’s page (choices 8 and 10)', () => {
  const deleted = run(RUN_A, { deleted_at: DELETED_AT, deleted_by_name: 'Jo Sample' })

  it('an admin restores it', async () => {
    const calls = serve(ADMIN, deleted)
    const { user } = renderRun()
    await heading()
    const notice = await screen.findByRole('region', { name: 'This run is deleted' })
    expect(within(notice).getByText('Deleted 6 Dec by Jo Sample.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete run' })).toBeNull()
    await user.click(
      within(notice).getByRole('button', { name: 'Restore this run from the recycle bin' }),
    )
    expect(await screen.findByText('Run restored, with its 14 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/delete/restore')).toEqual([{ run_ids: [RUN_A] }])
  })

  it('Staff read that only an admin can restore it', async () => {
    serve(STAFF, deleted)
    renderRun()
    await heading()
    const notice = await screen.findByRole('region', { name: 'This run is deleted' })
    expect(within(notice).getByText('Only an admin can restore it.')).toBeInTheDocument()
    expect(within(notice).queryByRole('button')).toBeNull()
  })
})

describe('Resume on a run’s page (the T1-6 check)', () => {
  it('a failed run has Resume, with its own icon, apart from Reset run’s', async () => {
    serve(STAFF, run(RUN_A, { status: 'failed' }))
    renderRun()
    const resume = await screen.findByRole('button', { name: 'Resume' })
    expect(resume.querySelector('svg.lucide-play')).not.toBeNull()
    const reset = screen.getByRole('button', { name: 'Reset run' })
    expect(reset.querySelector('svg.lucide-rotate-ccw')).not.toBeNull()
    expect(resume.querySelector('svg.lucide-rotate-ccw')).toBeNull()
  })

  it('a reset run has no Resume: it is restored first', async () => {
    serve(
      STAFF,
      run(RUN_A, {
        status: 'failed',
        reset_at: RESET_AT,
        reset_by_name: 'Jo Sample',
        test_spend: true,
      }),
    )
    renderRun()
    await screen.findByRole('region', { name: 'This run is reset' })
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull()
  })

  it('a deleted run has no Resume, and neither Reset run nor Delete run', async () => {
    serve(
      ADMIN,
      run(RUN_A, { status: 'interrupted', deleted_at: DELETED_AT, deleted_by_name: 'Jo Sample' }),
    )
    renderRun()
    await screen.findByRole('region', { name: 'This run is deleted' })
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset run' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete run' })).toBeNull()
  })

  it('shows the server’s words when it says no, as it does for a run reset meanwhile', async () => {
    mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: run(RUN_A, { status: 'failed' }),
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
      [`/api/v1/runs/${RUN_A}/resume`]: () =>
        Response.json(
          {
            title: "This run can't be resumed",
            status: 409,
            detail: 'This run was reset. Restore it first, or start a new run.',
            code: 'run_not_resumable',
          },
          { status: 409 },
        ),
    })
    const { user } = renderRun()
    await user.click(await screen.findByRole('button', { name: 'Resume' }))
    expect(await screen.findByText("This run can't be resumed")).toBeInTheDocument()
    expect(
      screen.getByText(/This run was reset\. Restore it first, or start a new run\./),
    ).toBeInTheDocument()
  })
})

describe('a deleted run’s leads (the T1-6 check)', () => {
  const MOVED = lead('11111111-aaaa-bbbb-cccc-000000000003', {
    company: 'Sample Duplicate',
    deleted_at: DELETED_AT,
  })
  const SENT = lead('11111111-aaaa-bbbb-cccc-000000000004', {
    company: 'Sample Freight',
    status: 'sent',
    hubspot_status: 'in_hubspot',
  })

  function serveDeleted(me: unknown): Call[] {
    return mockApi({
      '/api/v1/auth/me': me,
      [`/api/v1/runs/${RUN_A}`]: run(RUN_A, {
        deleted_at: DELETED_AT,
        deleted_by_name: 'Jo Sample',
      }),
      // Its lead in HubSpot stays in every list; the ones it moved only with include_deleted.
      '/api/v1/lead-finder/leads': (call: Call) =>
        Response.json(
          call.search.includes('include_deleted=true')
            ? { total: 2, items: [SENT, MOVED] }
            : { total: 1, items: [SENT] },
        ),
    })
  }

  function leadsAsked(calls: Call[]): string[] {
    return calls
      .filter((call) => call.path === '/api/v1/lead-finder/leads')
      .map((call) => call.search)
  }

  it('an admin sees the leads its Restore brings back, each marked Deleted', async () => {
    const calls = serveDeleted(ADMIN)
    const { user } = renderRun()
    await heading()
    const panel = within(await openCompanies(user))
    const row = (await panel.findByText('Sample Duplicate')).closest('tr')
    if (!row) throw new Error('no row')
    expect(within(row).getByText('Deleted')).toBeInTheDocument()
    const sent = panel.getByText('Sample Freight').closest('tr')
    expect(sent && within(sent).queryByText('Deleted')).toBeNull()
    expect(leadsAsked(calls).every((search) => search.includes('include_deleted=true'))).toBe(true)
  })

  it('Staff see its leads in HubSpot alone, and never ask for the deleted ones', async () => {
    const calls = serveDeleted(STAFF)
    const { user } = renderRun()
    await heading()
    const panel = within(await openCompanies(user))
    expect(await panel.findByText('Sample Freight')).toBeInTheDocument()
    expect(panel.queryByText('Sample Duplicate')).toBeNull()
    expect(leadsAsked(calls).some((search) => search.includes('include_deleted'))).toBe(false)
  })

  it('with none left in the lists, Staff read where its leads are', async () => {
    mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: run(RUN_A, {
        deleted_at: DELETED_AT,
        deleted_by_name: 'Jo Sample',
      }),
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
    })
    const { user } = renderRun()
    await heading()
    const panel = within(await openCompanies(user))
    expect(await panel.findByText('Its leads are in the recycle bin with it.')).toBeInTheDocument()
    expect(panel.queryByText('No company researched yet.')).toBeNull()
  })
})
