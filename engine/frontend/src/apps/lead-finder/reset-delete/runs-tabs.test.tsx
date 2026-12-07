/**
 * The Runs page's additions of 7 Dec 2026 (Al-khair's ask): the "Reset runs" tab with its count in
 * a badge, a Reset button on each row, and the Reset tab's batch Restore.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import RunsPage from '../run/list'
import {
  RESET_AT,
  RESET_DONE,
  RESET_PREVIEW,
  run,
  RUN_A,
  RUN_B,
  RUN_C,
  STAFF,
  VIEWER,
} from './fixtures'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})

afterEach(() => {
  toast.dismiss()
  vi.useRealTimers()
})

const RESET_ONES = [
  run(RUN_B, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }),
  run(RUN_C, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }),
]

/** Every run on All runs, the reset ones alone with `reset_only`, and the count on both. */
function serve(me: unknown, every: Run[] = [run(RUN_A), ...RESET_ONES]): Call[] {
  return mockApi({
    '/api/v1/auth/me': me,
    '/api/v1/runs': (call: Call) => {
      const reset = every.filter((item) => item.reset_at)
      const items = call.search.includes('reset_only=true') ? reset : every
      return Response.json({ total: items.length, items, reset_total: reset.length })
    },
    '/api/v1/lead-finder/runs/reset/preview': RESET_PREVIEW,
    '/api/v1/lead-finder/runs/reset': RESET_DONE,
    '/api/v1/lead-finder/runs/reset/restore': { runs: 2, restored: 20, stayed_test: 0 },
  })
}

function posts(calls: Call[], path: string): unknown[] {
  return calls
    .filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
    .map((call) => call.body)
}

function renderRuns(route = '/runs') {
  return renderWithProviders(<RunsPage />, { route })
}

async function rowsOf(name: string) {
  const table = await screen.findByRole('table', { name })
  await within(table).findAllByRole('row')
  return table
}

describe('The Reset runs tab', () => {
  it('shows how many runs are reset, and lists them alone', async () => {
    const calls = serve(STAFF)
    const { user } = renderRuns()
    await rowsOf('Runs')
    const tab = screen.getByRole('tab', { name: /Reset runs/ })
    expect(await within(tab).findByLabelText('2 reset runs')).toHaveTextContent('2')

    await user.click(tab)
    const table = await rowsOf('Reset runs')
    await waitFor(() => {
      expect(within(table).getAllByText('Reset 6 Dec by Jo Sample')).toHaveLength(2)
    })
    expect(calls.some((call) => call.search.includes('reset_only=true'))).toBe(true)
  })

  it('has no badge when no run is reset', async () => {
    serve(STAFF, [run(RUN_A)])
    renderRuns()
    await rowsOf('Runs')
    expect(screen.getByRole('tab', { name: 'Reset runs' })).toBeInTheDocument()
  })

  it('restores the ticked reset runs in one go, after asking', async () => {
    const calls = serve(STAFF)
    const { user } = renderRuns('/runs?view=reset')
    const table = await rowsOf('Reset runs')
    await user.click(within(table).getByRole('checkbox', { name: 'Tick every run on this page' }))
    const bar = screen.getByRole('group', { name: 'Restore the ticked runs' })
    expect(within(bar).getByText('2 runs ticked')).toBeInTheDocument()
    await user.click(within(bar).getByRole('button', { name: 'Restore 2 runs' }))

    const box = await screen.findByRole('alertdialog', { name: 'Restore 2 runs from their Reset?' })
    expect(posts(calls, '/lead-finder/runs/reset/restore')).toEqual([])
    await user.click(within(box).getByRole('button', { name: 'Restore 2 runs' }))
    expect(await screen.findByText('Restored 20 leads.')).toBeInTheDocument()
    const [sent] = posts(calls, '/lead-finder/runs/reset/restore') as { run_ids: string[] }[]
    expect([...(sent?.run_ids ?? [])].sort()).toEqual([RUN_B, RUN_C])
    await waitFor(() => {
      expect(within(bar).getByText('Tick reset runs to restore them.')).toBeInTheDocument()
    })
  })
})

describe('A row’s own Reset', () => {
  it('opens the Reset box for that run alone, and only on a run that isn’t reset', async () => {
    const calls = serve(STAFF)
    const { user } = renderRuns()
    const table = await rowsOf('Runs')
    const buttons = within(table).getAllByRole('button', { name: /^Reset the run of / })
    expect(buttons).toHaveLength(1) // the two reset runs have Restore instead
    const [button] = buttons
    if (!button) throw new Error('no Reset button')
    await user.click(button)

    const box = await screen.findByRole('alertdialog', { name: 'Reset this run?' })
    expect(posts(calls, '/lead-finder/runs/reset/preview')).toEqual([{ run_ids: [RUN_A] }])
    await user.click(await within(box).findByRole('button', { name: 'Reset run' }))
    expect(await screen.findByText('Run reset. 12 leads are test leads now.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset')).toEqual([{ run_ids: [RUN_A] }])
  })

  it('isn’t there for a Viewer', async () => {
    serve(VIEWER)
    renderRuns()
    const table = await rowsOf('Runs')
    expect(within(table).queryByRole('button', { name: /^Reset the run of / })).toBeNull()
  })
})
