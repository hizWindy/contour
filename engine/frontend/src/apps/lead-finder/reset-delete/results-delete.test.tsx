/**
 * Delete on Results (PLAN-V34 T1-5, choices 8 to 11 and 13): on a run's review page, one ticked
 * lead goes at once with Undo, many get one box with the numbers first (how many are in HubSpot,
 * from the ticked rows), then Undo. Admins show the deleted leads and restore one. "Show reset
 * leads" lists a reset run's leads, marked "Reset". A Viewer sees no Delete.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { LeadRow } from '@/api/types'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import ResultsPage from '../results'
import { ADMIN, DELETED_AT, lead, RESET_AT, RUN_A, STAFF, VIEWER } from './fixtures'

afterEach(() => {
  // Sonner keeps toasts in one store for the whole file, and shows a new page the ones still up.
  toast.dismiss()
})

const NORTHWIND = lead('10000000-0000-4000-8000-000000000001')
const LOGISTICS = lead('10000000-0000-4000-8000-000000000002', {
  company: 'Sample Logistics',
  status: 'sent',
  hubspot_status: 'in_hubspot',
})
const FREIGHT = lead('10000000-0000-4000-8000-000000000003', {
  company: 'Sample Freight',
  status: 'sent',
  hubspot_status: 'in_hubspot',
})
const RESET = lead('10000000-0000-4000-8000-000000000004', {
  company: 'Sample Foods',
  is_test: true,
  reset_at: RESET_AT,
})
const GONE = lead('10000000-0000-4000-8000-000000000005', {
  company: 'Sample Duplicate',
  deleted_at: DELETED_AT,
})

const FACETS = {
  result: [{ value: 'pass', count: 3 }],
  city: [{ value: 'Perth', count: 3 }],
  trigger: [],
  industry: [],
  industry_group: [],
  hubspot_status: [{ value: 'new', count: 3 }],
  status: [{ value: 'new', count: 3 }],
  origin: [{ value: 'web', count: 3 }],
  runs: [],
  score: { min: 67, max: 67 },
  office_m2: { min: 1200, max: 1200 },
  created: { min: '2026-12-01', max: '2026-12-01' },
}

function serve(me: unknown, rows: LeadRow[] = [NORTHWIND, LOGISTICS, FREIGHT]): Call[] {
  return mockApi({
    '/api/v1/auth/me': me,
    '/api/v1/lead-finder/leads': (call: Call) => {
      const extra = [
        ...(call.search.includes('include_tests=true') ? [RESET] : []),
        ...(call.search.includes('include_deleted=true') ? [GONE] : []),
      ]
      const items = [...rows, ...extra]
      return Response.json({ total: items.length, items })
    },
    '/api/v1/lead-finder/leads/facets': FACETS,
    '/api/v1/lead-finder/leads/marks': { useful: 0, not_useful: 0, unmarked: 3, reasons: [] },
    [`/api/v1/lead-finder/review/${RUN_A}`]: {
      run_id: RUN_A,
      cities: ['Perth'],
      status: 'done',
      scheduled: false,
      good_leads: 3,
      watch: 0,
      drop: 0,
      cost_usd: '3.60',
      cost_per_good_lead_usd: '1.20',
      hubspot_write_enabled: true,
      hubspot_write_off: null,
      test_spend: false,
    },
    '/api/v1/lead-finder/leads/delete': (call: Call) => {
      const ids = (call.body as { lead_ids: string[] }).lead_ids
      return Response.json({
        deleted: ids.length,
        in_hubspot: ids.filter((id) => id === LOGISTICS.id || id === FREIGHT.id).length,
        already_deleted: 0,
        deleted_at: DELETED_AT,
        lead_ids: ids,
      })
    },
    '/api/v1/lead-finder/leads/delete/undo': (call: Call) =>
      Response.json({ restored: (call.body as { lead_ids: string[] }).lead_ids.length }),
    '/api/v1/lead-finder/leads/delete/restore': { restored: 1 },
  })
}

function posts(calls: Call[], path: string): unknown[] {
  return calls
    .filter((call) => call.method === 'POST' && call.path === `/api/v1${path}`)
    .map((call) => call.body)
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

describe('Delete on Results’ review bar (choice 9)', () => {
  it('one lead goes at once, with Undo in its toast and no box', async () => {
    const calls = serve(STAFF)
    const { user } = renderReview()
    const bar = await reviewBar()
    await user.click(await screen.findByRole('checkbox', { name: 'Tick Northwind Advisory' }))
    await user.click(within(bar).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Lead deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(posts(calls, '/lead-finder/leads/delete')).toEqual([{ lead_ids: [NORTHWIND.id] }])
    expect(within(bar).getByText('No lead ticked')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/leads/delete/undo')).toEqual([
        { lead_ids: [NORTHWIND.id], deleted_at: DELETED_AT },
      ])
    })
  })

  it('many leads get one box with the numbers first, then Undo', async () => {
    const calls = serve(STAFF)
    const { user } = renderReview()
    const bar = await reviewBar()
    await user.click(within(bar).getByRole('checkbox', { name: 'Tick every lead on this page' }))
    expect(within(bar).getByText('3 leads ticked')).toBeInTheDocument()
    await user.click(within(bar).getByRole('button', { name: 'Delete' }))

    const box = await screen.findByRole('alertdialog', { name: 'Delete 3 leads?' })
    expect(
      within(box).getByText(
        "They move to the recycle bin. The Lead Finder still remembers them, so their companies aren't researched again within 30 days. To research a company again, reset its run instead.",
      ),
    ).toBeInTheDocument()
    expect(within(box).getByText('2 are in HubSpot. They stay there.')).toBeInTheDocument()
    const jobs = within(box).getByRole('list', { name: 'What each one is for' })
    expect(within(jobs).getAllByRole('listitem')).toHaveLength(3)
    expect(posts(calls, '/lead-finder/leads/delete')).toEqual([])

    await user.click(within(box).getByRole('button', { name: 'Delete 3 leads' }))
    expect(await screen.findByText('3 leads deleted.')).toBeInTheDocument()
    const [sent] = posts(calls, '/lead-finder/leads/delete') as { lead_ids: string[] }[]
    expect([...(sent?.lead_ids ?? [])].sort()).toEqual(
      [NORTHWIND.id, LOGISTICS.id, FREIGHT.id].sort(),
    )
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(posts(calls, '/lead-finder/leads/delete/undo')).toHaveLength(1)
    })
  })

  it('a Viewer sees the run’s leads with no tick box and no Delete', async () => {
    serve(VIEWER)
    renderReview()
    const bar = await reviewBar()
    expect(await screen.findByText('Northwind Advisory')).toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /^Tick/ })).toBeNull()
  })
})

describe('Show deleted and Show reset leads on Results (choices 10 and 13)', () => {
  it('an admin shows the deleted leads, which can’t be ticked, and restores one', async () => {
    const calls = serve(ADMIN)
    const { user } = renderReview()
    await reviewBar()
    await user.click(screen.getByRole('button', { name: /^Filters/ }))
    const panel = await screen.findByRole('dialog', { name: 'Filters' })
    await user.click(within(panel).getByRole('checkbox', { name: 'Show deleted' }))
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.path === '/api/v1/lead-finder/leads' &&
            call.search.includes('include_deleted=true'),
        ),
      ).toBe(true)
    })
    await user.keyboard('{Escape}')
    const table = screen.getByRole('table', { name: 'Leads' })
    const row = (await within(table).findByText('Sample Duplicate')).closest('tr')
    if (!row) throw new Error('no row')
    expect(within(row).getByText('Deleted')).toBeInTheDocument()
    expect(
      within(row).getByRole('checkbox', { name: 'Sample Duplicate is deleted' }),
    ).toBeDisabled()
    await user.click(
      within(row).getByRole('button', { name: 'Restore Sample Duplicate from the recycle bin' }),
    )
    expect(await screen.findByText('Lead restored.')).toBeInTheDocument()
    expect(posts(calls, '/lead-finder/leads/delete/restore')).toEqual([{ lead_ids: [GONE.id] }])
    expect(screen.getByRole('list', { name: 'Filters in use' })).toHaveTextContent(
      'Deleted leads shown',
    )
  })

  it('Staff have no Show deleted', async () => {
    serve(STAFF)
    const { user } = renderReview()
    await reviewBar()
    await user.click(screen.getByRole('button', { name: /^Filters/ }))
    const panel = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(panel).getByRole('checkbox', { name: 'Show reset leads' })).toBeInTheDocument()
    expect(within(panel).queryByRole('checkbox', { name: 'Show deleted' })).toBeNull()
  })

  it('Show reset leads lists a reset run’s leads, marked "Reset"', async () => {
    serve(STAFF)
    renderReview('&include_tests=true')
    await reviewBar()
    const table = screen.getByRole('table', { name: 'Leads' })
    const row = (await within(table).findByText('Sample Foods')).closest('tr')
    if (!row) throw new Error('no row')
    expect(within(row).getByText('Reset')).toBeInTheDocument()
  })
})
