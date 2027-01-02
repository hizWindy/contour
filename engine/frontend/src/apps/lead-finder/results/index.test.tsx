import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LeadFacets, LeadRow, MapPoint } from '@/api/types'
import { asLaptop, asPhone } from '@/test/screen'
import { renderWithProviders } from '@/test/render'
import { atTheFoot, toastRoom } from '@/test/toast-room'
import { HOSTILE, LEAD_ID, makeLead } from '../lead/test-lead'
import ResultsPage from './index'

const OTHER_ID = '88888888-2222-3333-4444-555555555555'

function makeRow(changes: Partial<LeadRow> = {}): LeadRow {
  return {
    id: LEAD_ID,
    company: 'Acme Software',
    result: 'pass',
    stage: 'Active prospect',
    score: 51,
    score_checked: 77,
    band: 'investigate',
    city: 'Melbourne',
    suburb: 'Richmond',
    contact_role: 'Head of Property',
    cost_usd: '0.400000',
    created_at: '2026-10-26T04:00:00Z',
    form_failed: false,
    updated_at: '2026-10-26T04:00:00Z',
    hubspot_status: 'new',
    industry: 'Software',
    industry_group: 'Technology',
    is_test: false,
    note: null,
    office_m2: 2500,
    office_m2_estimated: false,
    origin: 'web',
    reason: 'City: Melbourne. Size: about 2,500 m².',
    run_id: null,
    staff_in_city: 250,
    status: 'new',
    trigger_date: '2028-03-01',
    trigger_id: 'lease_ending',
    trigger_ids: ['lease_ending'],
    trigger_label: 'Lease ending in 1 to 3 years',
    useful: null,
    web_searches: 6,
    tier: 'B',
    confidence: 'medium',
    excluded: null,
    has_property: false,
    ...changes,
  }
}

const ROWS: LeadRow[] = [
  makeRow(),
  makeRow({
    id: OTHER_ID,
    company: 'Basalt Mining',
    result: 'watch',
    stage: 'Target account',
    score: 41,
    score_checked: null,
    band: null,
    city: 'Perth',
    suburb: null,
    office_m2: 800,
    office_m2_estimated: true,
    trigger_label: null,
    trigger_date: null,
    hubspot_status: 'in_hubspot',
    hubspot_owner: 'Sample Owner',
    status: 'watching',
    origin: 'hubspot',
  }),
]

const FACETS: LeadFacets = {
  result: [
    { value: 'pass', count: 1 },
    { value: 'watch', count: 1 },
  ],
  city: [
    { value: 'Melbourne', count: 1 },
    { value: 'Perth', count: 1 },
  ],
  trigger: [{ id: 'lease_ending', label: 'Lease ending in 1 to 3 years', count: 1 }],
  industry: [{ value: 'Software', count: 2 }],
  industry_group: [{ value: 'Technology', count: 2 }],
  hubspot_status: [
    { value: 'new', count: 1 },
    { value: 'in_hubspot', count: 1 },
  ],
  status: [
    { value: 'new', count: 1 },
    { value: 'watching', count: 1 },
  ],
  origin: [
    { value: 'hubspot', count: 1 },
    { value: 'web', count: 1 },
  ],
  runs: [],
  score: { min: 41, max: 78 },
  office_m2: { min: 800, max: 2500 },
  created: { min: '2026-10-26', max: '2026-10-26' },
  // PLAN-V21: every tier is listed, with 0 where it has no lead, then "no tier yet".
  tier: [
    { value: 'A', count: 0 },
    { value: 'B', count: 1 },
    { value: 'C', count: 1 },
    { value: 'discard', count: 3 },
    { value: 'none', count: 21 },
  ],
}

const POINTS: MapPoint[] = [
  {
    id: LEAD_ID,
    name: 'Acme Software',
    result: 'pass',
    score: 78,
    city: 'Melbourne',
    suburb: 'Richmond',
    lat: -37.82,
    lng: 145.0,
  },
]

interface Backend {
  rows: LeadRow[]
  requests: URL[]
  facets?: LeadFacets
  mapTotal?: number
  exported?: Response
}

function mockApi(changes: Partial<Backend> = {}): Backend {
  const backend: Backend = { rows: ROWS, requests: [], ...changes }
  const respond = (url: URL): Response => {
    switch (url.pathname) {
      case '/api/v1/lead-finder/leads':
        return Response.json({ total: backend.rows.length, items: backend.rows })
      case '/api/v1/lead-finder/leads/facets':
        return Response.json(backend.facets ?? FACETS)
      case '/api/v1/lead-finder/leads/map':
        return Response.json({ total: backend.mapTotal ?? POINTS.length, items: POINTS })
      case '/api/v1/lead-finder/leads/export':
        return (
          backend.exported ??
          new Response('company,result\nAcme Software,pass\n', {
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': 'attachment; filename=leads-2026-10-26.csv',
            },
          })
        )
      case `/api/v1/lead-finder/leads/${LEAD_ID}`:
        return Response.json(makeLead())
      case `/api/v1/lead-finder/leads/${LEAD_ID}/similar`:
        return Response.json({ basis: 'none', note: null, deals: [], leads: [] })
      case `/api/v1/lead-finder/leads/${OTHER_ID}`:
        return Response.json(makeLead({ id: OTHER_ID, company: 'Basalt Mining' }))
      case '/api/v1/lead-finder/leads/delete':
        return Response.json({
          deleted: 1,
          in_hubspot: 0,
          already_deleted: 0,
          deleted_at: '2026-12-06T03:00:00Z',
          lead_ids: [],
        })
    }
    return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      backend.requests.push(url)
      return Promise.resolve(respond(url))
    }),
  )
  return backend
}

/** The last request to one path, as its query. */
function lastQuery(backend: Backend, path: string): URLSearchParams {
  const found = backend.requests.filter((url) => url.pathname === `/api/v1/lead-finder${path}`)
  const last = found.at(-1)
  if (!last) {
    throw new Error(`No request to ${path}`)
  }
  return last.searchParams
}

function Address() {
  return <output aria-label="Address">{useLocation().search}</output>
}

function address(): URLSearchParams {
  return new URLSearchParams(screen.getByLabelText('Address').textContent)
}

function renderResults(search = '') {
  return renderWithProviders(
    <>
      <ResultsPage />
      <Address />
    </>,
    { route: `/results${search}` },
  )
}

afterEach(() => {
  window.localStorage.clear()
  // Sonner keeps its toasts for the whole file.
  toast.dismiss()
})

describe('the results page', () => {
  it('lists the leads with their result, score, best sign, place and HubSpot, best first', async () => {
    const backend = mockApi()
    renderResults()

    const table = await screen.findByRole('table', { name: 'Leads' })
    await within(table).findByText('Basalt Mining')
    // Only what tells leads apart: the rest is on the lead card.
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual([
      'Company',
      'Tier',
      'Result',
      'Score',
      'Mark',
      'Best sign',
      'City',
      'HubSpot',
      'Researched',
    ])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Acme Software')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Richmond, Melbourne')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Lease ending in 1 to 3 years')).toBeInTheDocument()
    expect(within(rows[0]).getByText('1 Mar 2028')).toBeInTheDocument()
    // The score is the points earned out of the points the tool could check. A lead scored
    // under version 1 has no "checked", so it shows the points alone.
    expect(within(rows[0]).getByText('51 of 77')).toBeInTheDocument()
    expect(within(rows[0]).getByText('New')).toBeInTheDocument()
    expect(within(rows[1]).getByText('41')).toBeInTheDocument()
    expect(within(rows[1]).getByText('None found')).toBeInTheDocument()
    expect(within(rows[1]).getByText('In HubSpot')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Owner: Sample Owner')).toBeInTheDocument()

    const query = lastQuery(backend, '/leads')
    expect(query.get('sort')).toBe('score')
    expect(query.get('order')).toBe('desc')
    expect(query.get('limit')).toBe('50')
    expect(query.get('offset')).toBe('0')
    expect(
      within(table).getByRole('columnheader', { name: /Score/ }).getAttribute('aria-sort'),
    ).toBe('descending')
  })

  it('reads the filters and the sort from the address and sends them', async () => {
    const backend = mockApi()
    renderResults('?result=pass&city=Perth&sort=company&order=asc&page=2')
    await screen.findByRole('table', { name: 'Leads' })

    const query = lastQuery(backend, '/leads')
    expect(query.getAll('result')).toEqual(['pass'])
    expect(query.getAll('city')).toEqual(['Perth'])
    expect(query.get('sort')).toBe('company')
    expect(query.get('order')).toBe('asc')
    expect(query.get('offset')).toBe('50')
    await waitFor(() => {
      expect(lastQuery(backend, '/leads/facets').getAll('city')).toEqual(['Perth'])
    })
    expect(lastQuery(backend, '/leads/facets').has('sort')).toBe(false)
  })

  it('sorts by a column header and goes back to page 1', async () => {
    const backend = mockApi()
    const { user } = renderResults('?page=2')
    const table = await screen.findByRole('table', { name: 'Leads' })

    await user.click(within(table).getByRole('button', { name: 'Company' }))
    expect(address().get('sort')).toBe('company')
    expect(address().get('order')).toBe('asc')
    expect(address().has('page')).toBe(false)
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').get('sort')).toBe('company')
    })

    await user.click(within(table).getByRole('button', { name: 'Company' }))
    expect(address().get('order')).toBe('desc')
  })

  it('filters from a pick list and by name, and clears the filters', async () => {
    const backend = mockApi()
    const { user } = renderResults('?page=3')
    await screen.findByRole('button', { name: 'Acme Software' })

    await user.click(screen.getByRole('button', { name: 'Filter by Result' }))
    await user.click(await screen.findByRole('option', { name: /^Watch/ }))
    expect(address().getAll('result')).toEqual(['watch'])
    expect(address().has('page')).toBe(false)
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('result')).toEqual(['watch'])
    })
    await user.keyboard('{Escape}')

    await user.type(screen.getByRole('textbox', { name: 'Search company names' }), 'acme')
    // The search waits for a 300 ms pause in typing; a busy test machine adds to that.
    await waitFor(
      () => {
        expect(lastQuery(backend, '/leads').get('q')).toBe('acme')
      },
      { timeout: 3000 },
    )
    expect(address().get('q')).toBe('acme')

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(address().toString()).toBe('')
    expect(screen.getByRole('textbox', { name: 'Search company names' })).toHaveValue('')
  })

  it('shows the filters in use as chips, and an x takes one away', async () => {
    const backend = mockApi()
    const { user } = renderResults('?q=acme&city=Melbourne&city=Perth&min_score=60')
    await screen.findByRole('button', { name: 'Acme Software' })

    const chips = screen.getByRole('list', { name: 'Filters in use' })
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Name: acme', 'City: Melbourne', 'City: Perth', 'Score: 60 or more'])

    await user.click(within(chips).getByRole('button', { name: 'Remove City: Perth' }))
    expect(address().getAll('city')).toEqual(['Melbourne'])
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('city')).toEqual(['Melbourne'])
    })

    await user.click(within(chips).getByRole('button', { name: 'Remove Name: acme' }))
    expect(address().has('q')).toBe(false)
    expect(screen.getByRole('textbox', { name: 'Search company names' })).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(address().toString()).toBe('')
    expect(screen.queryByRole('list', { name: 'Filters in use' })).not.toBeInTheDocument()
  })

  it('keeps the bar short: the other filters open in one panel', async () => {
    atTheFoot({ 'Clear all': 69 })
    const backend = mockApi()
    const { user } = renderResults()
    await screen.findByRole('button', { name: 'Acme Software' })

    // The bar: the search, Result, City and Source, then one Filters button.
    const bar = screen.getByRole('search', { name: 'Filter the leads' })
    expect(within(bar).getByRole('button', { name: 'Filter by Result' })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Filter by City' })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Filter by Source' })).toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: 'Filter by Status' })).toBeNull()

    await user.click(within(bar).getByRole('button', { name: 'Filters' }))
    const panel = await screen.findByRole('dialog', { name: 'Filters' })
    // A message sits above the panel's own buttons (PLAN-V41 T1-6).
    expect(toastRoom()).toBe('85px')
    for (const group of [
      'The company',
      'HubSpot and status',
      'Run and dates',
      'Score and size',
      'Other',
    ]) {
      expect(within(panel).getByRole('region', { name: group })).toBeInTheDocument()
    }
    await user.click(within(panel).getByRole('button', { name: 'Filter by Status' }))
    await user.click(await screen.findByRole('option', { name: /^Watching/ }))
    expect(address().getAll('status')).toEqual(['watching'])
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('status')).toEqual(['watching'])
    })
    await user.keyboard('{Escape}')

    await user.click(within(panel).getByRole('checkbox', { name: 'Show reset leads' }))
    expect(address().get('include_tests')).toBe('true')
    await user.click(within(panel).getByRole('button', { name: 'Show 2 leads' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    })

    // The button counts the filters in the panel, and the chips name them.
    expect(within(bar).getByRole('button', { name: 'Filters, 2 in use' })).toBeInTheDocument()
    const chips = screen.getByRole('list', { name: 'Filters in use' })
    expect(within(chips).getByText('Status: Watching')).toBeInTheDocument()
    expect(within(chips).getByText('Reset leads shown')).toBeInTheDocument()
  })

  it('marks where each company came from, and filters by it', async () => {
    const backend = mockApi()
    const { user } = renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    await within(table).findByText('Basalt Mining')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Found')).toBeInTheDocument()
    expect(within(rows[1]).getByText('From HubSpot')).toBeInTheDocument()

    await user.hover(within(rows[1]).getByText('From HubSpot'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'From the HubSpot watchlist: a company already in HubSpot, checked again.',
    )
    await user.unhover(within(rows[1]).getByText('From HubSpot'))

    await user.click(screen.getByRole('button', { name: 'Filter by Source' }))
    await user.click(await screen.findByRole('option', { name: /^From HubSpot/ }))
    expect(address().getAll('origin')).toEqual(['hubspot'])
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('origin')).toEqual(['hubspot'])
    })
    expect(lastQuery(backend, '/leads/facets').getAll('origin')).toEqual(['hubspot'])
  })

  it('opens a lead in the side panel and closes it with Esc', async () => {
    mockApi()
    const { user } = renderResults()
    await user.click(await screen.findByRole('button', { name: 'Acme Software' }))
    const panel = await screen.findByRole('dialog', { name: 'Acme Software' })
    expect(await within(panel).findByRole('tablist', { name: 'Lead details' })).toBeInTheDocument()
    expect(panel.querySelector('[data-slot="tier-headline"]')).toHaveTextContent(/Tier B.*score 51/)
    expect(within(panel).getByRole('link', { name: 'Open the full page' })).toHaveAttribute(
      'href',
      `/leads/${LEAD_ID}`,
    )
    expect(address().get('lead')).toBe(LEAD_ID)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(address().has('lead')).toBe(false)
  })

  it("gives the focus back to the lead's row as the side panel closes (PLAN-V34 T6-4)", async () => {
    mockApi()
    const { user } = renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    await within(table).findByText('Basalt Mining')
    const name = (company: string) => within(table).getByRole('button', { name: company })
    const closed = async (): Promise<void> => {
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    // J picks the row and Enter opens it, with nothing focused before: then Esc.
    await user.keyboard('jj{Enter}')
    await screen.findByRole('dialog', { name: 'Basalt Mining' })
    await user.keyboard('{Escape}')
    await closed()
    expect(name('Basalt Mining')).toHaveFocus()

    // A click on another row's name, then the panel's close button.
    await user.click(name('Acme Software'))
    const panel = await screen.findByRole('dialog', { name: 'Acme Software' })
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    await closed()
    expect(name('Acme Software')).toHaveFocus()
  })

  it('after a Delete in the side panel, makes the next row active, with the keyboard on it', async () => {
    mockApi()
    const { user } = renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    const name = (company: string) => within(table).getByRole('button', { name: company })
    const remove = async (company: string): Promise<void> => {
      const panel = await screen.findByRole('dialog', { name: company })
      const actions = await within(panel).findByRole('group', { name: 'Actions' })
      await user.click(within(actions).getByRole('button', { name: 'Delete' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }
    // The lead's row leaves the list (T4-6's review): the next one takes its place.
    await user.click(await within(table).findByRole('button', { name: 'Acme Software' }))
    await remove('Acme Software')
    await waitFor(() => {
      expect(name('Basalt Mining')).toHaveFocus()
    })
    expect(name('Basalt Mining').closest('tr')).toHaveAttribute('aria-selected', 'true')
    // The last row's goes to the row before it.
    await user.click(name('Basalt Mining'))
    await remove('Basalt Mining')
    await waitFor(() => {
      expect(name('Acme Software')).toHaveFocus()
    })
    expect(name('Acme Software').closest('tr')).toHaveAttribute('aria-selected', 'true')
  })

  it('opens the full page on the tab open in the side panel (PLAN-V34 T4-4)', async () => {
    mockApi()
    const { user } = renderResults()
    await user.click(await screen.findByRole('button', { name: 'Acme Software' }))
    const panel = await screen.findByRole('dialog', { name: 'Acme Software' })
    await user.click(await within(panel).findByRole('tab', { name: 'Who to call' }))
    expect(within(panel).getByRole('tab', { name: 'Who to call' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(within(panel).getByRole('link', { name: 'Open the full page' })).toHaveAttribute(
      'href',
      `/leads/${LEAD_ID}?tab=who`,
    )
    // The panel keeps its tab in its own state: the list's address doesn't change.
    expect(address().has('tab')).toBe(false)
  })

  it('opens the side panel with what the row already has, while the card loads (PLAN-V7 C4)', async () => {
    mockApi()
    const answer = vi.mocked(fetch).getMockImplementation() as typeof fetch
    // The lead card never arrives in this test.
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) =>
        new URL(request.url).pathname === `/api/v1/lead-finder/leads/${LEAD_ID}`
          ? new Promise<Response>(() => undefined)
          : answer(request),
      ),
    )
    const { user } = renderResults()

    await user.click(await screen.findByRole('button', { name: 'Acme Software' }))

    const panel = await screen.findByRole('dialog', { name: 'Acme Software' })
    expect(within(panel).getByText('Software, Melbourne')).toBeInTheDocument()
    // The row's own tier line shows while the card loads (PLAN-V16).
    expect(panel).toHaveTextContent(/Tier B.*score 51.*Medium confidence/)
    expect(within(panel).getByText('Loading the lead.')).toBeInTheDocument()
    expect(within(panel).queryByRole('tablist')).toBeNull()
  })

  it('starts loading a lead card when the pointer rests on its row (PLAN-V7 C2)', async () => {
    const backend = mockApi()
    const { user } = renderResults()
    const row = await screen.findByRole('button', { name: 'Acme Software' })
    const cardRequests = () =>
      backend.requests.filter((url) => url.pathname === `/api/v1/lead-finder/leads/${LEAD_ID}`)

    await user.hover(row)

    await waitFor(() => {
      expect(cardRequests()).toHaveLength(1)
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument() // nothing was opened
  })

  it('does not load a lead card for a pointer that only sweeps over its row', async () => {
    const backend = mockApi()
    renderResults()
    const row = await screen.findByRole('button', { name: 'Acme Software' })

    // Straight after each other, with no time between (user-event's own pauses can run long on a busy
    // machine, and a pointer that rests for 100 ms is meant to start the card).
    fireEvent.pointerOver(row, { pointerType: 'mouse' })
    fireEvent.pointerOut(row, { pointerType: 'mouse' })
    await new Promise((resolve) => setTimeout(resolve, 200))

    expect(
      backend.requests.some((url) => url.pathname === `/api/v1/lead-finder/leads/${LEAD_ID}`),
    ).toBe(false)
  })

  it('opens the full page with the panel dropped, so Back returns to the list as it was', async () => {
    mockApi()
    function GoBack() {
      const navigate = useNavigate()
      return (
        <button
          type="button"
          onClick={() => {
            void navigate(-1)
          }}
        >
          Browser back
        </button>
      )
    }
    const { user } = renderWithProviders(
      <>
        <Routes>
          <Route
            path="/results"
            element={
              <>
                <ResultsPage />
                <Address />
              </>
            }
          />
          <Route path="/leads/:leadId" element={<p>The full page</p>} />
        </Routes>
        <GoBack />
      </>,
      { route: `/results?city=Melbourne&lead=${LEAD_ID}` },
    )
    const panel = await screen.findByRole('dialog', { name: 'Acme Software' })

    await user.click(within(panel).getByRole('link', { name: 'Open the full page' }))
    expect(await screen.findByText('The full page')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Browser back' }))
    expect(await screen.findByRole('table', { name: 'Leads' })).toBeInTheDocument()
    expect(address().getAll('city')).toEqual(['Melbourne'])
    expect(address().has('lead')).toBe(false)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('puts the filters behind one Filters button on a phone, and shows how many are set', async () => {
    asPhone()
    const backend = mockApi()
    const { user } = renderResults('?city=Melbourne')
    await screen.findByRole('button', { name: 'Acme Software' })

    // The bar is the name search and one button; the filters are not on the page yet.
    expect(screen.getByRole('textbox', { name: 'Search company names' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filter by Result' })).not.toBeInTheDocument()
    const open = screen.getByRole('button', { name: 'Filters, 1 in use' })

    await user.click(open)
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    expect(
      within(sheet).getByRole('region', { name: 'Tier, result, city and source' }),
    ).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Filter by Result' }))
    await user.click(await screen.findByRole('option', { name: /^Watch/ }))
    expect(address().getAll('result')).toEqual(['watch'])
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('result')).toEqual(['watch'])
    })

    await user.keyboard('{Escape}')
    await user.click(within(sheet).getByRole('button', { name: 'Show 2 leads' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    })
  })

  it('moves through the rows with J and K, and opens the active one with Enter', async () => {
    mockApi()
    const { user } = renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    await within(table).findByText('Basalt Mining')
    const row = (name: string) => within(table).getByText(name).closest('tr')

    await user.keyboard('j')
    expect(row('Acme Software')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('j')
    expect(row('Basalt Mining')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('k')
    expect(row('Acme Software')).toHaveAttribute('aria-selected', 'true')

    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Acme Software' })).toBeInTheDocument()
  })

  it('downloads the CSV of the leads that match, in the same order', async () => {
    const backend = mockApi()
    // jsdom has no object URLs. The stand-in goes away after the test (unstubGlobals).
    const created = vi.fn(() => 'blob:leads')
    class TestURL extends URL {
      static override createObjectURL = created
      static override revokeObjectURL = vi.fn()
    }
    vi.stubGlobal('URL', TestURL)
    const clicked: HTMLAnchorElement[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this)
    })
    const { user } = renderResults('?city=Melbourne&sort=company&order=asc')
    await screen.findByRole('table', { name: 'Leads' })

    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    await waitFor(() => {
      expect(clicked).toHaveLength(1)
    })
    const query = lastQuery(backend, '/leads/export')
    expect(query.getAll('city')).toEqual(['Melbourne'])
    expect(query.get('sort')).toBe('company')
    expect(query.has('limit')).toBe(false)
    expect(clicked[0]?.download).toBe('leads-2026-10-26.csv')
    expect(clicked[0]?.getAttribute('href')).toBe('blob:leads')
    expect(created).toHaveBeenCalledTimes(1)
  })

  it('says why the CSV could not be made', async () => {
    mockApi({
      exported: Response.json(
        { title: 'Too many leads for one file', status: 413, code: 'too_many_rows' },
        { status: 413 },
      ),
    })
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })

    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(await screen.findByText('Too many leads for one file')).toBeInTheDocument()
    expect(screen.getByText(/Narrow the filters so that fewer than 2,000/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeEnabled()
  })

  describe('the map, which is up to 2,000 pins (PLAN-V7)', () => {
    const mapRequests = (backend: Backend) =>
      backend.requests.filter((url) => url.pathname === '/api/v1/lead-finder/leads/map')

    it('is not asked for in the table view, which never shows it', async () => {
      const backend = mockApi()
      renderResults()
      await screen.findByRole('button', { name: 'Acme Software' })
      await new Promise((resolve) => setTimeout(resolve, 100))

      expect(mapRequests(backend)).toHaveLength(0)
    })

    it('is asked for in the map view', async () => {
      const backend = mockApi()
      renderResults('?view=map')

      await screen.findByRole('list', { name: 'Leads on the map' })

      expect(mapRequests(backend)).toHaveLength(1)
    })

    it('starts loading when a pointer rests on the Map button, so the view opens with its pins', async () => {
      const backend = mockApi()
      const { user } = renderResults()
      await screen.findByRole('button', { name: 'Acme Software' })

      await user.hover(screen.getByRole('radio', { name: 'Map' }))

      await waitFor(() => {
        expect(mapRequests(backend)).toHaveLength(1)
      })
    })
  })

  it('shows the list and the map side by side, with approximate pins', async () => {
    mockApi({ mapTotal: 2500 })
    const { user } = renderResults('?view=map')

    expect(await screen.findByRole('table', { name: 'Leads beside the map' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Leads on the map' })).toBeInTheDocument()
    expect(
      screen.getByRole('separator', { name: 'Resize the list and the map' }),
    ).toBeInTheDocument()
    const pins = await screen.findByRole('list', { name: 'Leads on the map' })
    expect(
      within(pins).getByText(/Acme Software: Pass, score 78, near Richmond/),
    ).toBeInTheDocument()
    expect(screen.getByText(/Pins are approximate/)).toBeInTheDocument()
    expect(screen.getByText(/The map shows 1 of 2,500 leads/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compact rows' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Table' }))
    expect(address().has('view')).toBe(false)
    expect(await screen.findByRole('table', { name: 'Leads' })).toBeInTheDocument()
  })

  it('remembers compact rows on this computer', async () => {
    mockApi()
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })

    await user.click(screen.getByRole('button', { name: 'Compact rows' }))
    expect(window.localStorage.getItem('lead-finder.results.compact')).toBe('true')
    expect(screen.getByRole('button', { name: 'Compact rows' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('says there are no leads yet, and where to start', async () => {
    mockApi({ rows: [], facets: { ...FACETS, hubspot_status: [] } })
    renderResults()
    expect(await screen.findByText('No leads yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start a run' })).toHaveAttribute('href', '/start')
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeDisabled()
  })

  it('says when no lead matches the filters, with a way out', async () => {
    mockApi({ rows: [] })
    const { user } = renderResults('?result=drop')
    expect(await screen.findByText('No leads match these filters.')).toBeInTheDocument()

    const clear = screen.getAllByRole('button', { name: 'Clear filters' })
    await user.click(clear.at(-1) as HTMLElement)
    expect(address().toString()).toBe('')
  })

  it('shows a hostile company name as plain text', async () => {
    mockApi({ rows: [makeRow({ company: HOSTILE })] })
    renderResults()
    expect(await screen.findByText(HOSTILE)).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('Results by tier (PLAN-V16 T3-5)', () => {
  it('opens on A, B, C and no tier yet, and says so with a way to see every tier (PLAN-V21 T3-5)', async () => {
    const backend = mockApi()
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })

    expect(lastQuery(backend, '/leads').getAll('tier')).toEqual(['A', 'B', 'C', 'none'])
    expect(lastQuery(backend, '/leads/facets').getAll('tier')).toEqual(['A', 'B', 'C', 'none'])
    const note = 'Showing Tier A, B and C, and leads with no tier yet.'
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(address().toString()).toBe('')

    await user.click(screen.getByRole('button', { name: 'Show every tier' }))

    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('tier')).toEqual([
        'A',
        'B',
        'C',
        'discard',
        'none',
      ])
    })
    expect(address().get('tier')).toBe('all')
    expect(screen.queryByText(note)).toBeNull()
  })

  it('offers "No tier yet" with its count, and a row with no tier says so, its result beside it', async () => {
    const backend = mockApi({
      rows: [makeRow({ tier: null, result: 'watch', company: 'Older Lead Co' })],
    })
    const { user } = renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    const row = (await within(table).findByText('Older Lead Co')).closest('tr') as HTMLElement
    const [, tierCell, resultCell] = within(row).getAllByRole('cell')
    // Wider than a phone: "No tier yet", and its result in the Result column.
    expect(within(tierCell).getByText('No tier yet')).toHaveClass('max-sm:hidden')
    expect(resultCell).toHaveTextContent('Watch')
    expect(resultCell).toHaveClass('max-sm:hidden')
    // On a phone the Result column is hidden, so the Tier column shows the result instead.
    const phone = tierCell.querySelector('[data-slot=phone-result]')
    expect(phone).toHaveClass('sm:hidden')
    expect(phone).toHaveTextContent('Watch')

    await user.click(screen.getByRole('button', { name: /Filter by Tier/ }))
    const none = await screen.findByRole('option', { name: /^No tier yet/ })
    expect(none).toHaveTextContent('21')
    expect(screen.getByRole('option', { name: /^D\b/ })).toHaveTextContent('3')
    expect(none).toHaveAttribute('data-checked', 'true')

    // Taking "no tier yet" away leaves A, B and C, and the address says so.
    await user.click(none)
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('tier')).toEqual(['A', 'B', 'C'])
    })
    expect(address().getAll('tier')).toEqual(['A', 'B', 'C'])
  })

  it('shows each lead tier in its own column', async () => {
    mockApi({ rows: [makeRow({ tier: 'A', score: 82 })] })
    renderResults()
    const table = await screen.findByRole('table', { name: 'Leads' })
    expect(within(table).getByRole('columnheader', { name: 'Tier' })).toBeInTheDocument()
    // "A" on screen; a screen reader hears what the tier asks for too.
    expect((await within(table).findByText('A')).closest('td')).toHaveTextContent('A, pursue now')
  })

  it('a picked tier is a chip, and taking the last one away shows every tier', async () => {
    const backend = mockApi()
    const { user } = renderResults('?tier=C')
    await screen.findByRole('table', { name: 'Leads' })
    expect(lastQuery(backend, '/leads').getAll('tier')).toEqual(['C'])
    const chips = screen.getByRole('list', { name: 'Filters in use' })
    await user.click(within(chips).getByRole('button', { name: 'Remove Tier: C' }))
    await waitFor(() => {
      expect(address().get('tier')).toBe('all')
    })
  })

  it('filters by confidence, city group, property record and exclusion', async () => {
    const backend = mockApi()
    renderResults('?confidence=low&city_group=regional&has_property=true&tier=all&excluded=true')
    await screen.findByRole('table', { name: 'Leads' })
    const query = lastQuery(backend, '/leads')
    expect(query.getAll('confidence')).toEqual(['low'])
    expect(query.getAll('city_group')).toEqual(['regional'])
    expect(query.get('has_property')).toBe('true')
    expect(query.get('excluded')).toBe('true')
    const chips = screen.getByRole('list', { name: 'Filters in use' })
    for (const words of [
      'Confidence: Low',
      'Cities: Regional',
      'Has a property record',
      'Only excluded leads',
    ]) {
      expect(within(chips).getByText(words)).toBeInTheDocument()
    }
  })

  it('"Only excluded leads" shows every tier with it, since an excluded lead has none', async () => {
    const backend = mockApi()
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Only excluded leads' }))
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').get('excluded')).toBe('true')
    })
    expect(lastQuery(backend, '/leads').getAll('tier')).toEqual(['A', 'B', 'C', 'discard', 'none'])
    expect(address().get('excluded')).toBe('true')
    expect(address().get('tier')).toBe('all')
  })
})

/** Facets with 5 leads in HubSpot, 2 with an open deal, 1 dissolved and 2 possible matches: 10
 * the chip hides (the maybes since PLAN-V36, choice 7). */
const HUBSPOT_FACETS: LeadFacets = {
  ...FACETS,
  hubspot_status: [
    { value: 'new', count: 3 },
    { value: 'quiet', count: 1 },
    { value: 'in_hubspot', count: 5 },
    { value: 'open_deal', count: 2 },
    { value: 'dissolved_deal', count: 1 },
    { value: 'possible_match', count: 2 },
  ],
}

// PLAN-V36 (choice 7): a possible match waits behind the chip too
const NEW_LEADS = ['new', 'quiet']

describe.each([
  ['1440', asLaptop],
  ['390', asPhone],
])('Results shows new leads by default, at %s px (PLAN-V27 T1-3)', (_width, screenSize) => {
  it('hides the leads HubSpot has behind "In HubSpot (10)", and a press shows them', async () => {
    screenSize()
    const backend = mockApi({ facets: HUBSPOT_FACETS })
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })

    // Every leads route asks for new and quiet leads only.
    expect(lastQuery(backend, '/leads').getAll('hubspot_status')).toEqual(NEW_LEADS)
    expect(lastQuery(backend, '/leads/facets').getAll('hubspot_status')).toEqual(NEW_LEADS)
    expect(address().toString()).toBe('')
    const chip = await screen.findByRole('button', { name: 'In HubSpot (10)' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.getByText(
        'New leads only. Leads already in HubSpot, and possible matches, are hidden.',
      ),
    ).toBeInTheDocument()

    await user.click(chip)
    expect(address().get('show_in_hubspot')).toBe('true')
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').has('hubspot_status')).toBe(false)
    })
    expect(lastQuery(backend, '/leads/facets').has('hubspot_status')).toBe(false)
    // The count stays: the facets' HubSpot counts leave the HubSpot filter out.
    expect(screen.getByRole('button', { name: 'In HubSpot (10)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      screen.getByText('Showing leads already in HubSpot, and possible matches, too.'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'In HubSpot (10)' }))
    expect(address().has('show_in_hubspot')).toBe(false)
    await waitFor(() => {
      expect(lastQuery(backend, '/leads').getAll('hubspot_status')).toEqual(NEW_LEADS)
    })
  })

  it('keeps the chip pressed after a reload, from the address', async () => {
    screenSize()
    const backend = mockApi({ facets: HUBSPOT_FACETS })
    renderResults('?show_in_hubspot=true')
    await screen.findByRole('table', { name: 'Leads' })
    expect(lastQuery(backend, '/leads').has('hubspot_status')).toBe(false)
    expect(await screen.findByRole('button', { name: 'In HubSpot (10)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('works from the keyboard alone: Space presses the chip', async () => {
    screenSize()
    mockApi({ facets: HUBSPOT_FACETS })
    const { user } = renderResults()
    const chip = await screen.findByRole('button', { name: 'In HubSpot (10)' })
    chip.focus()
    await user.keyboard(' ')
    expect(address().get('show_in_hubspot')).toBe('true')
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{Enter}')
    expect(address().has('show_in_hubspot')).toBe(false)
  })
})

describe('the "In HubSpot" chip (PLAN-V27 T1-3)', () => {
  it('steps aside when HubSpot labels are picked in the filter: the pick wins', async () => {
    const backend = mockApi({ facets: HUBSPOT_FACETS })
    renderResults('?hubspot_status=open_deal')
    await screen.findByRole('table', { name: 'Leads' })
    expect(lastQuery(backend, '/leads').getAll('hubspot_status')).toEqual(['open_deal'])
    expect(screen.queryByRole('button', { name: /^In HubSpot/ })).toBeNull()
  })

  it('sends the same new-leads filter to the map', async () => {
    const backend = mockApi({ facets: HUBSPOT_FACETS })
    renderResults('?view=map')
    await screen.findByRole('list', { name: 'Leads on the map' })
    expect(lastQuery(backend, '/leads/map').getAll('hubspot_status')).toEqual(NEW_LEADS)
  })

  it('sends the same new-leads filter to the CSV', async () => {
    const backend = mockApi({ facets: HUBSPOT_FACETS })
    // jsdom has no object URLs. The stand-in goes away after the test (unstubGlobals).
    class TestURL extends URL {
      static override createObjectURL = vi.fn(() => 'blob:leads')
      static override revokeObjectURL = vi.fn()
    }
    vi.stubGlobal('URL', TestURL)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const { user } = renderResults()
    await screen.findByRole('table', { name: 'Leads' })
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    await waitFor(() => {
      expect(lastQuery(backend, '/leads/export').getAll('hubspot_status')).toEqual(NEW_LEADS)
    })
  })

  it('says when every lead is in HubSpot, with a way to show them', async () => {
    mockApi({ rows: [], facets: HUBSPOT_FACETS })
    const { user } = renderResults()
    expect(await screen.findByText('No new leads yet.')).toBeInTheDocument()
    expect(
      screen.getByText('10 leads already in HubSpot, or possible matches, are hidden.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show them' }))
    expect(address().get('show_in_hubspot')).toBe('true')
  })
})
