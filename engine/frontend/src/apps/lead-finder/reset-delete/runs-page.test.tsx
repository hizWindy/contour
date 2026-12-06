/**
 * Reset and Delete on the Runs page (PLAN-V34 T1-5, choices 4, 7, 9, 10 and 11): tick runs, one
 * box for all of them with the preview's numbers, the toast with Undo, a reset run's label and
 * Restore, and an admin's Show deleted with Restore. A Viewer sees no box to tick and no button.
 * And the runs' test spend (T1-4's website half, choice 3).
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Run } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import RunsPage from '../run/list'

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

const RUN_A = 'aaaaaaaa-1111-2222-3333-444444444444'
const RUN_B = 'bbbbbbbb-1111-2222-3333-444444444444'
const RUN_C = 'cccccccc-1111-2222-3333-444444444444'
const RUN_GOING = 'dddddddd-1111-2222-3333-444444444444'
const RUN_DELETED = 'eeeeeeee-1111-2222-3333-444444444444'
const RESET_AT = '2026-12-06T01:30:00Z'
const DELETED_AT = '2026-12-06T02:00:00Z'

function run(id: string, changes: Partial<Run> = {}): Run {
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

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file, and shows a new page the ones still up.
  toast.dismiss()
})

function signedIn(role: 'viewer' | 'staff' | 'admin', features: string[]) {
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

const STAFF = signedIn('staff', ['lead_finder.results', 'lead_finder.start_run'])
const VIEWER = signedIn('viewer', ['lead_finder.results', 'lead_finder.start_run'])
const ADMIN = signedIn('admin', [])

const PREVIEW = {
  runs: 1,
  runs_already_reset: 0,
  leads_reset: 12,
  leads_kept: 3,
  kept_in_hubspot: 2,
  kept_rejected: 1,
  kept_watched: 0,
  already_test: 0,
  research_cap_usd: '2.50',
}

const RESET_DONE = {
  runs: 1,
  runs_already_reset: 0,
  leads_reset: 12,
  leads_kept: 3,
  kept_in_hubspot: 2,
  kept_rejected: 1,
  kept_watched: 0,
  already_test: 0,
  reset_at: RESET_AT,
  run_ids: [RUN_A],
}

const DELETE_PREVIEW = {
  runs: 1,
  runs_already_deleted: 0,
  leads: 14,
  leads_test: 0,
  leads_in_hubspot: 2,
}

function serve(me: unknown, items: Run[], answers: Record<string, unknown> = {}): Call[] {
  return mockApi({
    '/api/v1/auth/me': me,
    '/api/v1/runs': (call: Call) =>
      Response.json(
        call.search.includes('include_deleted=true')
          ? { total: items.length + 1, items: [...items, deletedRun()] }
          : { total: items.length, items },
      ),
    '/api/v1/lead-finder/runs/reset/preview': PREVIEW,
    '/api/v1/lead-finder/runs/reset': RESET_DONE,
    '/api/v1/lead-finder/runs/reset/undo': { runs: 1, restored: 12, stayed_test: 0 },
    '/api/v1/lead-finder/runs/reset/restore': { runs: 1, restored: 12, stayed_test: 1 },
    '/api/v1/lead-finder/runs/delete/preview': DELETE_PREVIEW,
    '/api/v1/lead-finder/runs/delete': {
      ...DELETE_PREVIEW,
      deleted_at: DELETED_AT,
      run_ids: [RUN_A],
    },
    '/api/v1/lead-finder/runs/delete/undo': { runs: 1, leads: 14 },
    '/api/v1/lead-finder/runs/delete/restore': { runs: 1, leads: 14 },
    ...answers,
  })
}

function deletedRun(): Run {
  return run(RUN_DELETED, {
    created_at: '2026-11-30T04:00:00Z',
    deleted_at: DELETED_AT,
    deleted_by_name: 'Jo Sample',
  })
}

function posts(calls: Call[], path: string): unknown[] {
  return calls
    .filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
    .map((call) => call.body)
}

function renderRuns() {
  return renderWithProviders(<RunsPage />, { route: '/runs' })
}

async function table() {
  const found = await screen.findByRole('table', { name: 'Runs' })
  await within(found).findAllByRole('row')
  return found
}

function bar() {
  return screen.getByRole('group', { name: 'Reset or delete the ticked runs' })
}

/** The box's checkbox for a run, by its id's first letters (each test run starts its own). */
async function tickRun(user: ReturnType<typeof renderRuns>['user'], index: number) {
  const runs = await table()
  const boxes = within(runs).getAllByRole('checkbox', { name: /^Tick the run of/ })
  const box = boxes[index]
  if (!box) throw new Error(`no box ${String(index)}`)
  await user.click(box)
}

describe('Reset on the Runs page (choices 4 and 7)', () => {
  it('asks first with choice 4’s numbers, resets, and Undo puts it back', async () => {
    const calls = serve(STAFF, [run(RUN_A)])
    const { user } = renderRuns()
    await tickRun(user, 0)
    expect(within(bar()).getByText('1 run ticked')).toBeInTheDocument()
    await user.click(within(bar()).getByRole('button', { name: 'Reset run' }))

    const box = await screen.findByRole('alertdialog', { name: 'Reset this run?' })
    expect(
      await within(box).findByText(
        '12 leads become test leads, so the next runs can research these companies again, at up to US$2.50 each.',
      ),
    ).toBeInTheDocument()
    expect(
      within(box).getByText('3 stay as they are: 2 in HubSpot and 1 rejected.'),
    ).toBeInTheDocument()
    // Choice 11: what each one is for, where people choose.
    const jobs = within(box).getByRole('list', { name: 'What each one is for' })
    expect(
      within(jobs)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Reject: a bad lead. Its reason teaches the rules.',
      'Reset: an old test run. Its companies can be researched again.',
      'Delete: clutter, like a duplicate.',
    ])
    expect(posts(calls, '/lead-finder/runs/reset/preview')).toEqual([{ run_ids: [RUN_A] }])
    expect(posts(calls, '/lead-finder/runs/reset')).toEqual([])

    await user.click(within(box).getByRole('button', { name: 'Reset run' }))
    expect(await screen.findByText('Run reset. 12 leads are test leads now.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset')).toEqual([{ run_ids: [RUN_A] }])
    // The ticks go once it is done.
    expect(within(bar()).getByText('Tick runs to reset or delete them.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/runs/reset/undo')).toEqual([
        { run_ids: [RUN_A], reset_at: RESET_AT },
      ])
    })
  })

  it('resets many ticked runs in one box: "Reset 3 runs"', async () => {
    const calls = serve(STAFF, [run(RUN_A), run(RUN_B), run(RUN_C)], {
      '/api/v1/lead-finder/runs/reset/preview': {
        ...PREVIEW,
        runs: 3,
        leads_reset: 30,
        leads_kept: 4,
        kept_in_hubspot: 2,
        kept_rejected: 1,
        kept_watched: 1,
      },
    })
    const { user } = renderRuns()
    const runs = await table()
    await user.click(within(runs).getByRole('checkbox', { name: 'Tick every run on this page' }))
    expect(within(bar()).getByText('3 runs ticked')).toBeInTheDocument()
    await user.click(within(bar()).getByRole('button', { name: 'Reset 3 runs' }))

    const box = await screen.findByRole('alertdialog', { name: 'Reset 3 runs?' })
    expect(
      await within(box).findByText('4 stay as they are: 2 in HubSpot, 1 rejected and 1 watched.'),
    ).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'Reset 3 runs' })).toBeEnabled()
    const [sent] = posts(calls, '/lead-finder/runs/reset/preview') as { run_ids: string[] }[]
    expect([...(sent?.run_ids ?? [])].sort()).toEqual([RUN_A, RUN_B, RUN_C])
  })

  it('a run still going can’t be ticked, and says why', async () => {
    serve(STAFF, [run(RUN_GOING, { status: 'running' }), run(RUN_A)])
    renderRuns()
    const runs = await table()
    const going = within(runs).getByRole('checkbox', { name: /is still going/ })
    expect(going).toBeDisabled()
    expect(going).toHaveAccessibleName(/Reset or delete it once it ends\.$/)
  })

  it('a reset run shows who reset it and when, and Restore says what it skipped', async () => {
    const calls = serve(STAFF, [
      run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample', test_spend: true }),
    ])
    const { user } = renderRuns()
    const runs = await table()
    expect(within(runs).getByText('Reset 6 Dec by Jo Sample')).toBeInTheDocument()
    await user.click(
      within(runs).getByRole('button', { name: /^Restore the run of .* from its Reset$/ }),
    )
    expect(
      await screen.findByText(
        'Restored 12 leads. 1 stayed a test lead, because its company has a newer lead.',
      ),
    ).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/reset/restore')).toEqual([{ run_ids: [RUN_A] }])
  })
})

describe('Delete on the Runs page (choice 9)', () => {
  it('asks first with the numbers, then Undo brings the run back', async () => {
    const calls = serve(STAFF, [run(RUN_A)])
    const { user } = renderRuns()
    await tickRun(user, 0)
    await user.click(within(bar()).getByRole('button', { name: 'Delete' }))

    const box = await screen.findByRole('alertdialog', {
      name: 'Delete this run and its 14 leads?',
    })
    expect(
      within(box).getByText(
        "They move to the recycle bin. The Lead Finder still remembers them, so their companies aren't researched again within 30 days. To research a company again, reset its run instead.",
      ),
    ).toBeInTheDocument()
    expect(
      within(box).getByText(
        'Its 2 leads in HubSpot stay where they are, in Contour and in HubSpot.',
      ),
    ).toBeInTheDocument()
    expect(within(box).getByRole('list', { name: 'What each one is for' })).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/delete/preview')).toEqual([{ run_ids: [RUN_A] }])

    await user.click(within(box).getByRole('button', { name: 'Delete run' }))
    expect(await screen.findByText('Run deleted, with its 14 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/delete')).toEqual([{ run_ids: [RUN_A] }])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/runs/delete/undo')).toEqual([
        { run_ids: [RUN_A], deleted_at: DELETED_AT },
      ])
    })
  })

  it('Cancel changes nothing', async () => {
    const calls = serve(STAFF, [run(RUN_A)])
    const { user } = renderRuns()
    await tickRun(user, 0)
    await user.click(within(bar()).getByRole('button', { name: 'Delete' }))
    const box = await screen.findByRole('alertdialog')
    await within(box).findByText(/^They move to the recycle bin/)
    await user.click(within(box).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(posts(calls, '/lead-finder/runs/delete')).toEqual([])
    expect(within(bar()).getByText('1 run ticked')).toBeInTheDocument()
  })
})

describe('who sees what (choice 10)', () => {
  it('a Viewer sees the runs, with no box to tick and no button', async () => {
    serve(VIEWER, [run(RUN_A, { reset_at: RESET_AT, reset_by_name: 'Jo Sample' })])
    renderRuns()
    const runs = await table()
    expect(within(runs).getByText('Reset 6 Dec by Jo Sample')).toBeInTheDocument()
    expect(within(runs).queryAllByRole('checkbox')).toEqual([])
    expect(screen.queryByRole('group', { name: 'Reset or delete the ticked runs' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Reset/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Show deleted' })).toBeNull()
  })

  it('Staff can tick, but only admins see Show deleted', async () => {
    const calls = serve(STAFF, [run(RUN_A)])
    renderRuns()
    await table()
    expect(within(bar()).getByRole('button', { name: 'Reset runs' })).toBeDisabled()
    expect(screen.queryByRole('switch', { name: 'Show deleted' })).toBeNull()
    expect(calls.some((call) => call.search.includes('include_deleted'))).toBe(false)
  })

  it('an admin shows the deleted runs and restores one', async () => {
    const calls = serve(ADMIN, [run(RUN_A)])
    const { user } = renderRuns()
    const runs = await table()
    expect(within(runs).queryByText('Deleted')).toBeNull()
    await user.click(screen.getByRole('switch', { name: 'Show deleted' }))
    expect(await within(runs).findByText('Deleted')).toBeInTheDocument()
    expect(
      calls.some(
        (call) => call.path === '/api/v1/runs' && call.search.includes('include_deleted=true'),
      ),
    ).toBe(true)
    // A deleted run can't be ticked: only the other one has a box.
    expect(within(runs).getAllByRole('checkbox', { name: /^Tick the run of/ })).toHaveLength(1)
    await user.click(
      within(runs).getByRole('button', { name: /^Restore the run of .* from the recycle bin$/ }),
    )
    expect(await screen.findByText('Run restored, with its 14 leads.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/runs/delete/restore')).toEqual([{ run_ids: [RUN_DELETED] }])
  })
})

describe('test spend (choice 3)', () => {
  it('a test set run or a reset run has no cost per good lead: it says "Test spend"', async () => {
    serve(STAFF, [
      run(RUN_A, { mode: 'testset', test_spend: true }),
      run(RUN_B, { cost_usd: '3.60' }),
    ])
    renderRuns()
    const runs = await table()
    expect(within(runs).getByText('Test spend')).toBeInTheDocument()
    // The other run keeps its cost per good lead: US$3.60 over 3 good leads.
    expect(within(runs).getByText('US$1.20')).toBeInTheDocument()
    // Its cost stays in the Cost column.
    expect(within(runs).getAllByText('US$3.60')).toHaveLength(2)
  })
})
