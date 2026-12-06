/**
 * Where the focus goes after Reset, Delete, Restore and Undo (the PLAN-V34 T1-6 check found it on
 * the page's body after every box, change and Undo): back to the button that opened a box after
 * Esc, and after a change to where the change is seen. By keyboard, as the check did. The fake
 * server keeps what changed, so each page draws the change as the real one would.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LeadRow, Run } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import ResultsPage from '../results'
import RunPage from '../run'
import RunsPage from '../run/list'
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
  RUN_B,
  RUN_C,
  RUN_DELETED,
  RUNS_DELETED,
  STAFF,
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

type User = ReturnType<typeof renderWithProviders>['user']

/** Presses Enter on `button`, as the keyboard does, once it has the focus. */
async function enterOn(user: User, button: HTMLElement): Promise<void> {
  act(() => {
    button.focus()
  })
  await user.keyboard('{Enter}')
}

/** Tabs from the box's Cancel, which has the focus as it opens, to its button, and presses it. */
async function pressInBox(user: User, box: HTMLElement, name: string): Promise<void> {
  const button = within(box).getByRole('button', { name })
  await waitFor(() => {
    expect(button).toBeEnabled()
  })
  await user.tab()
  expect(document.activeElement).toBe(button)
  await user.keyboard('{Enter}')
}

async function focusIsOn(element: HTMLElement): Promise<void> {
  await waitFor(() => {
    expect(document.activeElement).toBe(element)
  })
}

/** The toast's Undo by keyboard: the toast takes the focus, then Enter. */
async function undoByKeyboard(user: User): Promise<void> {
  await enterOn(user, await screen.findByRole('button', { name: 'Undo' }))
}

describe('the Runs page', () => {
  function serve(items: Run[]): Call[] {
    const deleted = run(RUN_DELETED, {
      created_at: '2026-11-30T04:00:00Z',
      deleted_at: DELETED_AT,
      deleted_by_name: 'Jo Sample',
    })
    return mockApi({
      '/api/v1/auth/me': STAFF,
      '/api/v1/runs': (call: Call) =>
        Response.json(
          call.search.includes('include_deleted=true')
            ? { total: items.length + 1, items: [...items, deleted] }
            : { total: items.length, items },
        ),
      '/api/v1/lead-finder/runs/reset/preview': RESET_PREVIEW,
      '/api/v1/lead-finder/runs/reset': RESET_DONE,
      '/api/v1/lead-finder/runs/delete/preview': DELETE_PREVIEW,
      '/api/v1/lead-finder/runs/delete': RUNS_DELETED,
      '/api/v1/lead-finder/runs/delete/undo': { runs: 1, leads: 14 },
    })
  }

  async function tickEveryRun(user: User) {
    const runs = await screen.findByRole('table', { name: 'Runs' })
    await within(runs).findAllByRole('checkbox', { name: /^Tick the run of/ })
    await user.click(within(runs).getByRole('checkbox', { name: 'Tick every run on this page' }))
  }

  function bar() {
    return screen.getByRole('group', { name: 'Reset or delete the ticked runs' })
  }

  it('Esc gives the focus back to "Reset 3 runs", and the Reset to the bar’s line', async () => {
    serve([run(RUN_A), run(RUN_B), run(RUN_C)])
    const { user } = renderWithProviders(<RunsPage />, { route: '/runs' })
    await tickEveryRun(user)
    const reset = within(bar()).getByRole('button', { name: 'Reset 3 runs' })
    await enterOn(user, reset)
    expect(await screen.findByRole('alertdialog', { name: 'Reset 3 runs?' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await focusIsOn(reset)

    await user.keyboard('{Enter}')
    await pressInBox(user, await screen.findByRole('alertdialog'), 'Reset 3 runs')
    expect(await screen.findByText('Run reset. 12 leads are test leads now.')).toBeInTheDocument()
    // The ticks are cleared, so "Reset 3 runs" is gone: the line says so, and has the focus.
    await focusIsOn(within(bar()).getByText('Tick runs to reset or delete them.'))
  })

  it('after a Delete and its Undo, the focus is on the bar’s line', async () => {
    serve([run(RUN_A)])
    const { user } = renderWithProviders(<RunsPage />, { route: '/runs' })
    await tickEveryRun(user)
    await enterOn(user, within(bar()).getByRole('button', { name: 'Delete' }))
    await pressInBox(user, await screen.findByRole('alertdialog'), 'Delete run')
    expect(await screen.findByText('Run deleted, with its 14 leads.')).toBeInTheDocument()
    const line = within(bar()).getByText('Tick runs to reset or delete them.')
    await focusIsOn(line)

    await undoByKeyboard(user)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })
    await focusIsOn(line)
  })
})

describe('an admin’s Restore on the Runs page', () => {
  it('leaves the focus on the run it brought back', async () => {
    const state = {
      deleted: run(RUN_DELETED, {
        created_at: '2026-11-30T04:00:00Z',
        deleted_at: DELETED_AT,
        deleted_by_name: 'Jo Sample',
      }),
    }
    mockApi({
      '/api/v1/auth/me': ADMIN,
      '/api/v1/runs': (call: Call) =>
        Response.json(
          call.search.includes('include_deleted=true')
            ? { total: 2, items: [run(RUN_A), state.deleted] }
            : { total: 1, items: [run(RUN_A)] },
        ),
      '/api/v1/lead-finder/runs/delete/restore': () => {
        state.deleted = { ...state.deleted, deleted_at: null, deleted_by_name: null }
        return Response.json({ runs: 1, leads: 14 })
      },
    })
    const { user } = renderWithProviders(<RunsPage />, { route: '/runs' })
    await screen.findByRole('table', { name: 'Runs' })
    await user.click(await screen.findByRole('switch', { name: 'Show deleted' }))
    const restore = await screen.findByRole('button', { name: /from the recycle bin$/ })
    const row = restore.closest('tr')
    if (!row) throw new Error('no row')
    await enterOn(user, restore)
    expect(await screen.findByText('Run restored, with its 14 leads.')).toBeInTheDocument()
    await waitFor(() => {
      expect(within(row).queryByRole('button', { name: /^Restore/ })).toBeNull()
    })
    await focusIsOn(within(row).getByRole('link'))
  })
})

describe('a run’s page', () => {
  /** The run as the server has it, changed by each Reset, Delete, Restore and Undo. */
  function serve(me: unknown, first: Run) {
    const state = { run: first }
    const change = (changes: Partial<Run>) => {
      state.run = { ...state.run, ...changes }
    }
    const notReset = { reset_at: null, reset_by_name: null, test_spend: false }
    const notDeleted = { deleted_at: null, deleted_by_name: null }
    mockApi({
      '/api/v1/auth/me': me,
      [`/api/v1/runs/${RUN_A}`]: () => Response.json(state.run),
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
      '/api/v1/lead-finder/leads/marks': { useful: 0, not_useful: 0, unmarked: 0, reasons: [] },
      '/api/v1/lead-finder/runs/reset/preview': RESET_PREVIEW,
      '/api/v1/lead-finder/runs/reset': () => {
        change({ reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true })
        return Response.json(RESET_DONE)
      },
      '/api/v1/lead-finder/runs/reset/undo': () => {
        change(notReset)
        return Response.json({ runs: 1, restored: 12, stayed_test: 0 })
      },
      '/api/v1/lead-finder/runs/reset/restore': () => {
        change(notReset)
        return Response.json({ runs: 1, restored: 12, stayed_test: 0 })
      },
      '/api/v1/lead-finder/runs/delete/preview': DELETE_PREVIEW,
      '/api/v1/lead-finder/runs/delete': () => {
        change({ deleted_at: DELETED_AT, deleted_by_name: 'Jo Sample' })
        return Response.json(RUNS_DELETED)
      },
      '/api/v1/lead-finder/runs/delete/undo': () => {
        change(notDeleted)
        return Response.json({ runs: 1, leads: 14 })
      },
    })
  }

  function renderRun() {
    return renderWithProviders(
      <Routes>
        <Route path="/runs/:runId" element={<RunPage />} />
      </Routes>,
      { route: `/runs/${RUN_A}` },
    )
  }

  it('Reset run: Esc gives the focus back, the Reset to its notice, and Undo to Reset run', async () => {
    serve(STAFF, run(RUN_A))
    const { user } = renderRun()
    const reset = await screen.findByRole('button', { name: 'Reset run' })
    await enterOn(user, reset)
    expect(await screen.findByRole('alertdialog', { name: 'Reset this run?' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await focusIsOn(reset)

    await user.keyboard('{Enter}')
    await pressInBox(user, await screen.findByRole('alertdialog'), 'Reset run')
    await focusIsOn(await screen.findByRole('region', { name: 'This run is reset' }))
    expect(screen.queryByRole('button', { name: 'Reset run' })).toBeNull()

    await undoByKeyboard(user)
    await focusIsOn(await screen.findByRole('button', { name: 'Reset run' }))
  })

  it('Restore on a reset run’s notice leaves the focus on Reset run, which comes back', async () => {
    serve(STAFF, run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }))
    const { user } = renderRun()
    const notice = await screen.findByRole('region', { name: 'This run is reset' })
    await enterOn(
      user,
      within(notice).getByRole('button', { name: 'Restore this run from its Reset' }),
    )
    expect(await screen.findByText('Restored 12 leads.')).toBeInTheDocument()
    await focusIsOn(await screen.findByRole('button', { name: 'Reset run' }))
  })

  it('Delete run: the focus goes to its notice, and after Undo to Delete run', async () => {
    serve(STAFF, run(RUN_A))
    const { user } = renderRun()
    const remove = await screen.findByRole('button', { name: 'Delete run' })
    await enterOn(user, remove)
    await pressInBox(user, await screen.findByRole('alertdialog'), 'Delete run')
    const notice = await screen.findByRole('region', { name: 'This run is deleted' })
    await focusIsOn(notice)
    expect(within(notice).getByText('Only an admin can restore it.')).toBeInTheDocument()

    await undoByKeyboard(user)
    await focusIsOn(await screen.findByRole('button', { name: 'Delete run' }))
  })
})

describe('Results’ review bar', () => {
  const NORTHWIND = lead('10000000-0000-4000-8000-000000000001')
  const LOGISTICS = lead('10000000-0000-4000-8000-000000000002', { company: 'Sample Logistics' })
  const GONE = lead('10000000-0000-4000-8000-000000000005', {
    company: 'Sample Duplicate',
    deleted_at: DELETED_AT,
  })

  function serve(me: unknown) {
    const state = { rows: [NORTHWIND, LOGISTICS], gone: [GONE] as LeadRow[] }
    mockApi({
      '/api/v1/auth/me': me,
      '/api/v1/lead-finder/leads': (call: Call) => {
        const items = [
          ...state.rows,
          ...(call.search.includes('include_deleted=true') ? state.gone : []),
        ]
        return Response.json({ total: items.length, items })
      },
      '/api/v1/lead-finder/leads/marks': { useful: 0, not_useful: 0, unmarked: 2, reasons: [] },
      [`/api/v1/lead-finder/review/${RUN_A}`]: {
        run_id: RUN_A,
        cities: ['Perth'],
        status: 'done',
        scheduled: false,
        good_leads: 2,
        watch: 0,
        drop: 0,
        cost_usd: '3.60',
        cost_per_good_lead_usd: '1.80',
        hubspot_write_enabled: true,
        hubspot_write_off: null,
        test_spend: false,
      },
      '/api/v1/lead-finder/leads/delete': (call: Call) => {
        const ids = (call.body as { lead_ids: string[] }).lead_ids
        state.rows = state.rows.filter((row) => !ids.includes(row.id))
        return Response.json({
          deleted: ids.length,
          in_hubspot: 0,
          already_deleted: 0,
          deleted_at: DELETED_AT,
          lead_ids: ids,
        })
      },
      '/api/v1/lead-finder/leads/delete/restore': () => {
        state.rows = [...state.rows, { ...GONE, deleted_at: null }]
        state.gone = []
        return Response.json({ restored: 1 })
      },
    })
  }

  function renderReview(search = '') {
    asLaptop()
    return renderWithProviders(<ResultsPage />, { route: `/results?run_id=${RUN_A}${search}` })
  }

  async function reviewBar() {
    const bar = await screen.findByRole('region', { name: "Review this run's leads" })
    await screen.findByRole('table', { name: 'Leads' })
    return bar
  }

  it('many leads: Esc gives the focus back to Delete, and the Delete to the ticked line', async () => {
    serve(STAFF)
    const { user } = renderReview()
    const bar = await reviewBar()
    await user.click(within(bar).getByRole('checkbox', { name: 'Tick every lead on this page' }))
    const remove = within(bar).getByRole('button', { name: 'Delete' })
    await enterOn(user, remove)
    expect(await screen.findByRole('alertdialog', { name: 'Delete 2 leads?' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await focusIsOn(remove)

    await user.keyboard('{Enter}')
    await pressInBox(user, await screen.findByRole('alertdialog'), 'Delete 2 leads')
    expect(await screen.findByText('2 leads deleted.')).toBeInTheDocument()
    await focusIsOn(within(bar).getByText('No lead ticked'))
  })

  it('one lead: no box, and the focus on the ticked line as the lead goes', async () => {
    serve(STAFF)
    const { user } = renderReview()
    const bar = await reviewBar()
    await user.click(await screen.findByRole('checkbox', { name: 'Tick Northwind Advisory' }))
    await enterOn(user, within(bar).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Lead deleted.')).toBeInTheDocument()
    await focusIsOn(within(bar).getByText('No lead ticked'))
  })

  it('an admin’s Restore leaves the focus on the lead’s name', async () => {
    serve(ADMIN)
    const { user } = renderReview('&include_deleted=true')
    await reviewBar()
    const restore = await screen.findByRole('button', {
      name: 'Restore Sample Duplicate from the recycle bin',
    })
    await enterOn(user, restore)
    expect(await screen.findByText('Lead restored.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Restore Sample Duplicate/ })).toBeNull()
    })
    await focusIsOn(screen.getByRole('button', { name: 'Sample Duplicate' }))
  })
})
