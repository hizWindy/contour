/**
 * PLAN-V29 T1-4, the website half: "Would call" and "Wouldn't call" on the lead card and on each
 * Results row, the reason that goes with Wouldn't call ("Why not?"), the counts on Results and on
 * a run, and a Viewer who can't mark. Every case runs at 1440 and at 390 px (on a phone the row's
 * mark sits under the company's name). Made-up names only: Northwind, Sample Logistics, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LeadFacets, LeadMarkCounts, LeadRow, Run, UsefulReason } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import LeadPage from './lead'
import { makeLead } from './lead/test-lead'
import ResultsPage from './results'
import RunPage from './run'

const NORTHWIND = '10000000-0000-4000-8000-000000000001'
const LOGISTICS = '10000000-0000-4000-8000-000000000002'
const FOODS = '10000000-0000-4000-8000-000000000003'
const FREIGHT = '10000000-0000-4000-8000-000000000004'
const RUN_ID = '20000000-0000-4000-8000-000000000001'

/** The reasons, in the picker's order (the backend's list). */
const REASON_WORDS = [
  'Too small',
  'Wrong industry',
  'Already talking to them',
  'Bad timing',
  'Not a real sign',
  'Past the lead stage',
  'A competitor',
  'Other',
]

interface Marked {
  company: string
  useful: boolean | null
  useful_reason: UsefulReason | null
}

/** Northwind isn't marked, Sample Logistics is Wouldn't call (too small), Sample Foods is Would
 * call, and Sample Freight has an older Not useful mark, with no reason. */
function startingMarks(): Map<string, Marked> {
  return new Map([
    [NORTHWIND, { company: 'Northwind', useful: null, useful_reason: null }],
    [LOGISTICS, { company: 'Sample Logistics', useful: false, useful_reason: 'too_small' }],
    [FOODS, { company: 'Sample Foods', useful: true, useful_reason: null }],
    [FREIGHT, { company: 'Sample Freight', useful: false, useful_reason: null }],
  ])
}

function makeRow(changes: Partial<LeadRow>): LeadRow {
  return {
    id: NORTHWIND,
    company: 'Northwind',
    result: 'pass',
    stage: 'Active prospect',
    score: 51,
    score_checked: 77,
    band: 'investigate',
    city: 'Perth',
    suburb: null,
    contact_role: null,
    cost_usd: '0.400000',
    created_at: '2026-11-20T04:00:00Z',
    form_failed: false,
    updated_at: '2026-11-20T04:00:00Z',
    hubspot_status: 'new',
    industry: 'Logistics',
    industry_group: 'Transport',
    is_test: false,
    note: null,
    office_m2: 1000,
    office_m2_estimated: true,
    origin: 'web',
    reason: 'City: Perth.',
    run_id: RUN_ID,
    staff_in_city: 100,
    status: 'new',
    trigger_date: null,
    trigger_id: null,
    trigger_ids: [],
    trigger_label: null,
    useful: null,
    useful_reason: null,
    web_searches: 4,
    tier: 'B',
    confidence: 'medium',
    excluded: null,
    has_property: false,
    ...changes,
  }
}

const FACETS: LeadFacets = {
  result: [{ value: 'pass', count: 4 }],
  city: [{ value: 'Perth', count: 4 }],
  trigger: [],
  industry: [],
  industry_group: [],
  hubspot_status: [{ value: 'new', count: 4 }],
  status: [{ value: 'new', count: 4 }],
  origin: [{ value: 'web', count: 4 }],
  runs: [],
  score: { min: 51, max: 51 },
  office_m2: { min: 1000, max: 1000 },
  created: { min: '2026-11-20', max: '2026-11-20' },
  tier: [{ value: 'B', count: 4 }],
}

/** Every reason, as the backend lists them: the most used first, then the list's order. */
function countsOf(
  marks: Pick<LeadMarkCounts, 'would_call' | 'not_marked' | 'no_reason'>,
  given: Partial<Record<UsefulReason, number>>,
): LeadMarkCounts {
  const order: [UsefulReason, string][] = [
    ['too_small', 'Too small'],
    ['wrong_industry', 'Wrong industry'],
    ['already_talking', 'Already talking to them'],
    ['bad_timing', 'Bad timing'],
    ['not_a_real_sign', 'Not a real sign'],
    ['past_stage', 'Past the lead stage'],
    ['competitor', 'A competitor'],
    ['other', 'Other'],
  ]
  const reasons = order
    .map(([reason, label], index) => ({ reason, label, count: given[reason] ?? 0, index }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map(({ reason, label, count }) => ({ reason, label, count }))
  const wouldNot = reasons.reduce((sum, item) => sum + item.count, marks.no_reason)
  return {
    ...marks,
    would_not_call: wouldNot,
    total: marks.would_call + wouldNot + marks.not_marked,
    reasons,
  }
}

/** "Would call 12 · Wouldn't call 5 · Not marked 13", and why not: a competitor 2, too small 1,
 * and 2 older marks with no reason. */
const COUNTS = countsOf(
  { would_call: 12, not_marked: 13, no_reason: 2 },
  { competitor: 2, too_small: 1 },
)

const RUN: Run = {
  id: RUN_ID,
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
  cost_usd: '1.600000',
  web_searches: 16,
  claude_requests: 6,
  counts: {
    slices: 0,
    slices_done: 0,
    slices_failed: 0,
    candidates: 0,
    unique: 0,
    chosen: 4,
    researched: 4,
    skipped: 0,
    failed: 0,
    by_result: { pass: 4 },
    resumes: 0,
    goal: null,
    good: 4,
    by_source: {},
    target: null,
    sweeps: 0,
    sweeps_done: 0,
    topped_up: 0,
  },
  stop_reason: null,
  error: null,
  error_id: null,
  schedule_id: null,
  waiting_ahead: null,
  cancel_requested_at: null,
  created_at: '2026-11-20T04:00:00Z',
  started_at: '2026-11-20T04:00:01Z',
  finished_at: '2026-11-20T04:13:29Z',
  goal_leads: null,
  good_leads: 4,
  leads_by_source: { web: 4, property_daily: 0, arealytics: 0 },
}

function signedIn(role: 'viewer' | 'staff', features: string[]) {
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

const VIEWER = signedIn('viewer', ['lead_finder.results'])

interface Backend {
  /** The server's marks, by lead. */
  leads: Map<string, Marked>
  counts: LeadMarkCounts
  me: unknown
  patches: { id: string; body: Record<string, unknown> }[]
  gets: URL[]
  /** Hold each change until `release()`, to see the mark on screen before the server answers. */
  hold: boolean
  release: () => void
  /** The server says no to a mark (a 403, as for a Viewer). */
  refuse: boolean
  /** The marks can't be counted (a 500). */
  marksFail: boolean
}

function problem(status: number, title: string, detail: string, code: string): Response {
  return Response.json(
    { type: 'about:blank', title, status, detail, code, request_id: 'req-1' },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )
}

function mockApi(changes: Partial<Backend> = {}): Backend {
  const backend: Backend = {
    leads: startingMarks(),
    counts: COUNTS,
    me: null,
    patches: [],
    gets: [],
    hold: false,
    release: () => undefined,
    refuse: false,
    marksFail: false,
    ...changes,
  }
  const rowOf = (id: string, lead: Marked): LeadRow => makeRow({ id, ...lead })
  const cardOf = (id: string, lead: Marked) => makeLead({ id, ...lead })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const path = url.pathname
      const cardId = /^\/api\/v1\/lead-finder\/leads\/([0-9a-f-]{36})$/.exec(path)?.[1]
      if (request.method === 'PATCH' && cardId) {
        const body = (await request.json()) as Record<string, unknown>
        backend.patches.push({ id: cardId, body })
        if (backend.hold) {
          await new Promise<void>((resolve) => {
            backend.release = resolve
          })
        }
        if (backend.refuse) {
          return problem(
            403,
            'View only',
            'Viewers can look but not change things. Ask the Platform admin if you need more.',
            'viewer_read_only',
          )
        }
        const lead = backend.leads.get(cardId)
        if (!lead) return problem(404, 'Not found', 'No such lead.', 'not_found')
        lead.useful = body.useful as boolean | null
        lead.useful_reason =
          lead.useful === false ? ((body.useful_reason as UsefulReason | null) ?? null) : null
        return Response.json(cardOf(cardId, lead))
      }
      backend.gets.push(url)
      switch (path) {
        case '/api/v1/auth/me':
          return backend.me
            ? Response.json(backend.me)
            : Response.json({ title: 'Not found', status: 404 }, { status: 404 })
        case '/api/v1/lead-finder/leads': {
          const items = [...backend.leads].map(([id, lead]) => rowOf(id, lead))
          return Response.json({ total: items.length, items })
        }
        case '/api/v1/lead-finder/leads/facets':
          return Response.json(FACETS)
        case '/api/v1/lead-finder/leads/marks':
          return backend.marksFail
            ? problem(500, 'Something went wrong on our side', 'Try again.', 'server_error')
            : Response.json(backend.counts)
        case `/api/v1/runs/${RUN_ID}`:
          return Response.json(RUN)
        case '/api/v1/lead-finder/rules':
          return Response.json({
            version: 'r1',
            criteria: { triggers: { consultant_window_months: 18 } },
            watchlist: { tbc: [] },
          })
      }
      const lead = cardId ? backend.leads.get(cardId) : undefined
      if (cardId && lead) {
        return Response.json(cardOf(cardId, lead))
      }
      if (path.endsWith('/similar')) {
        return Response.json({ basis: 'none', note: null, deals: [], leads: [] })
      }
      return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
    }),
  )
  return backend
}

/** The marks' requests so far, and the query of the last one. */
function marksAsked(backend: Backend): URL[] {
  return backend.gets.filter((url) => url.pathname === '/api/v1/lead-finder/leads/marks')
}

function lastMarksQuery(backend: Backend): URLSearchParams {
  const last = marksAsked(backend).at(-1)
  if (!last) throw new Error('The marks were never asked for')
  return last.searchParams
}

/** What a screen reader hears: the text without the parts hidden from it (a dot, the digits'
 * moving strips). */
function spoken(element: Element): string {
  const copy = element.cloneNode(true) as Element
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove()
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function Address() {
  return <output aria-label="Address">{useLocation().search}</output>
}

function renderCard(leadId: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${leadId}` },
  )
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

function renderRun() {
  return renderWithProviders(
    <Routes>
      <Route path="/runs/:runId" element={<RunPage />} />
    </Routes>,
    { route: `/runs/${RUN_ID}` },
  )
}

async function leadsTable(): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: 'Leads' })
  await within(table).findByText('Northwind')
  return table
}

function rowOf(table: HTMLElement, company: string): HTMLElement {
  const row = within(table).getByText(company).closest('tr')
  if (!row) throw new Error(`No row for ${company}`)
  return row
}

afterEach(() => {
  window.localStorage.clear()
  // Sonner keeps toasts in one store for the whole file, and shows a new page the ones still up.
  toast.dismiss()
})

const WIDTHS: [string, () => void][] = [
  ['1440', asLaptop],
  ['390', asPhone],
]

describe.each(WIDTHS)('the lead card marks a lead, at %s px (PLAN-V29 T1-4)', (_w, screenSize) => {
  it('Would call shows at once, says so, and Undo puts back the mark from before', async () => {
    screenSize()
    const backend = mockApi({ hold: true })
    const { user } = renderCard(NORTHWIND)
    const group = await screen.findByRole('group', { name: 'Would you call this lead?' })
    const would = within(group).getByRole('button', { name: 'Would call' })
    expect(would).toHaveAttribute('aria-pressed', 'false')

    await user.click(would)
    // At once: pressed before the server answers, and the toast waits for the answer.
    await waitFor(() => {
      expect(backend.patches).toEqual([
        { id: NORTHWIND, body: { useful: true, useful_reason: null } },
      ])
    })
    expect(would).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Marked Northwind as Would call.')).toBeNull()
    act(() => {
      backend.release()
    })
    expect(await screen.findByText('Marked Northwind as Would call.')).toBeInTheDocument()

    backend.hold = false
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(backend.patches.at(-1)).toEqual({
        id: NORTHWIND,
        body: { useful: null, useful_reason: null },
      })
    })
    await waitFor(() => {
      expect(would).toHaveAttribute('aria-pressed', 'false')
    })
  })

  it('a double-click on Would call marks it once, and does not clear it again', async () => {
    screenSize()
    const backend = mockApi()
    const { user } = renderCard(NORTHWIND)
    const group = await screen.findByRole('group', { name: 'Would you call this lead?' })
    const would = within(group).getByRole('button', { name: 'Would call' })

    await user.dblClick(would)
    await waitFor(() => {
      expect(would).toHaveAttribute('aria-pressed', 'true')
    })
    expect(backend.patches).toEqual([
      { id: NORTHWIND, body: { useful: true, useful_reason: null } },
    ])
  })

  it("Wouldn't call asks why not, and the reason picked is the mark", async () => {
    screenSize()
    const backend = mockApi()
    const { user } = renderCard(NORTHWIND)
    await user.click(await screen.findByRole('button', { name: "Wouldn't call" }))
    const menu = await screen.findByRole('menu')
    // One question, the eight reasons in the picker's order, none picked, and nothing sent yet.
    const why = within(menu).getByRole('group', { name: 'Why not?' })
    expect(
      within(why)
        .getAllByRole('menuitemradio')
        .map((item) => item.textContent),
    ).toEqual(REASON_WORDS)
    expect(within(menu).queryByRole('menuitemradio', { checked: true })).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: 'Clear the mark' })).toBeNull()
    expect(backend.patches).toEqual([])

    await user.click(within(why).getByRole('menuitemradio', { name: 'A competitor' }))
    await waitFor(() => {
      expect(backend.patches).toEqual([
        { id: NORTHWIND, body: { useful: false, useful_reason: 'competitor' } },
      ])
    })
    // The button says the mark and why not; Would call isn't pressed.
    const marked = await screen.findByRole('button', { name: "Wouldn't call: A competitor" })
    expect(screen.getByRole('button', { name: 'Would call' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(
      await screen.findByText("Marked Northwind as Wouldn't call: A competitor."),
    ).toBeInTheDocument()

    // Its menu has the reason picked, another reason changes it, and the mark can be cleared.
    await user.click(marked)
    const again = await screen.findByRole('menu')
    expect(within(again).getByRole('menuitemradio', { name: 'A competitor' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await user.click(within(again).getByRole('menuitemradio', { name: 'Past the lead stage' }))
    await waitFor(() => {
      expect(backend.patches.at(-1)?.body).toEqual({ useful: false, useful_reason: 'past_stage' })
    })
    await user.click(
      await screen.findByRole('button', { name: "Wouldn't call: Past the lead stage" }),
    )
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Clear the mark' }),
    )
    await waitFor(() => {
      expect(backend.patches.at(-1)?.body).toEqual({ useful: null, useful_reason: null })
    })
    expect(await screen.findByRole('button', { name: "Wouldn't call" })).toBeInTheDocument()
    expect(await screen.findByText('Cleared the mark on Northwind.')).toBeInTheDocument()
  })

  it('an older Not useful mark says it has no reason yet, and a reason can be added', async () => {
    screenSize()
    const backend = mockApi()
    const { user } = renderCard(FREIGHT)
    await user.click(await screen.findByRole('button', { name: "Wouldn't call: no reason yet" }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).queryByRole('menuitemradio', { checked: true })).toBeNull()
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Bad timing' }))
    await waitFor(() => {
      expect(backend.patches).toEqual([
        { id: FREIGHT, body: { useful: false, useful_reason: 'bad_timing' } },
      ])
    })
    expect(
      await screen.findByRole('button', { name: "Wouldn't call: Bad timing" }),
    ).toBeInTheDocument()
  })

  it('if the server says no, the mark goes back and a toast says why', async () => {
    screenSize()
    mockApi({ refuse: true })
    const { user } = renderCard(NORTHWIND)
    const would = await screen.findByRole('button', { name: 'Would call' })
    await user.click(would)
    expect(await screen.findByText('View only')).toBeInTheDocument()
    await waitFor(() => {
      expect(would).toHaveAttribute('aria-pressed', 'false')
    })
    expect(screen.queryByText('Marked Northwind as Would call.')).toBeNull()
  })
})

describe.each(WIDTHS)(
  'Results rows show and take a mark, at %s px (PLAN-V29 T1-4)',
  (width, screenSize) => {
    // Wider than a phone the mark has its column (the fifth cell); on a phone it is under the name.
    const at = width === '1440' ? 4 : 0
    const notAt = width === '1440' ? 0 : 4

    it("each row shows its mark, with the reason under Wouldn't call", async () => {
      screenSize()
      mockApi()
      renderResults()
      const table = await leadsTable()
      const cell = (company: string, index: number): HTMLElement => {
        const found = within(rowOf(table, company)).getAllByRole('cell')[index]
        if (!found) throw new Error(`No cell ${String(index)} for ${company}`)
        return found
      }
      expect(within(table).getByRole('columnheader', { name: 'Mark' })).toHaveClass('max-sm:hidden')

      expect(
        within(cell('Northwind', at)).getByRole('button', { name: 'Northwind: Not marked' }),
      ).toBeInTheDocument()
      // One mark a row: the other place is empty.
      expect(
        within(cell('Northwind', notAt)).queryByRole('button', { name: /: Not marked$/ }),
      ).toBeNull()
      expect(
        within(cell('Sample Foods', at)).getByRole('button', { name: 'Sample Foods: Would call' }),
      ).toBeInTheDocument()
      const logistics = cell('Sample Logistics', at)
      expect(
        within(logistics).getByRole('button', { name: "Sample Logistics: Wouldn't call" }),
      ).toBeInTheDocument()
      expect(within(logistics).getByText('Too small')).toBeInTheDocument()
      // An older Not useful mark has no reason to show.
      const freight = cell('Sample Freight', at)
      expect(
        within(freight).getByRole('button', { name: "Sample Freight: Wouldn't call" }),
      ).toBeInTheDocument()
      expect(within(freight).queryByText(/Too small|Other/)).toBeNull()
    })

    it('marks Would call from the row at once, without opening the lead, then counts again', async () => {
      screenSize()
      const backend = mockApi({ hold: true })
      const { user } = renderResults()
      const table = await leadsTable()
      await screen.findByRole('list', { name: 'Marks' })
      const asked = marksAsked(backend).length

      await user.click(within(table).getByRole('button', { name: 'Northwind: Not marked' }))
      const menu = await screen.findByRole('menu')
      expect(
        within(menu)
          .getAllByRole('menuitemradio')
          .map((item) => item.textContent),
      ).toEqual(['Would call', ...REASON_WORDS])
      await user.click(within(menu).getByRole('menuitemradio', { name: 'Would call' }))
      await waitFor(() => {
        expect(backend.patches).toEqual([
          { id: NORTHWIND, body: { useful: true, useful_reason: null } },
        ])
      })
      // At once: the row says it before the server answers.
      expect(
        within(rowOf(table, 'Northwind')).getByRole('button', { name: 'Northwind: Would call' }),
      ).toBeInTheDocument()
      act(() => {
        backend.release()
      })
      expect(await screen.findByText('Marked Northwind as Would call.')).toBeInTheDocument()
      // The row's own click (which opens the lead) never fired.
      expect(new URLSearchParams(screen.getByLabelText('Address').textContent).has('lead')).toBe(
        false,
      )
      expect(screen.queryByRole('dialog')).toBeNull()
      // The counts are asked for again.
      await waitFor(() => {
        expect(marksAsked(backend).length).toBeGreaterThan(asked)
      })
    })

    it("Wouldn't call from the row asks why not, shows the reason, and clears", async () => {
      screenSize()
      const backend = mockApi()
      const { user } = renderResults()
      const table = await leadsTable()
      const row = rowOf(table, 'Northwind')
      await user.click(within(row).getByRole('button', { name: 'Northwind: Not marked' }))
      const menu = await screen.findByRole('menu')
      const why = within(menu).getByRole('group', { name: "Wouldn't call. Why not?" })
      expect(
        within(why)
          .getAllByRole('menuitemradio')
          .map((item) => item.textContent),
      ).toEqual(REASON_WORDS)
      expect(within(menu).queryByRole('menuitem', { name: 'Clear the mark' })).toBeNull()

      await user.click(within(why).getByRole('menuitemradio', { name: 'Past the lead stage' }))
      await waitFor(() => {
        expect(backend.patches).toEqual([
          { id: NORTHWIND, body: { useful: false, useful_reason: 'past_stage' } },
        ])
      })
      expect(
        await within(row).findByRole('button', { name: "Northwind: Wouldn't call" }),
      ).toBeInTheDocument()
      expect(within(row).getByText('Past the lead stage')).toBeInTheDocument()
      expect(
        await screen.findByText("Marked Northwind as Wouldn't call: Past the lead stage."),
      ).toBeInTheDocument()

      await user.click(within(row).getByRole('button', { name: "Northwind: Wouldn't call" }))
      const again = await screen.findByRole('menu')
      expect(
        within(again).getByRole('menuitemradio', { name: 'Past the lead stage' }),
      ).toHaveAttribute('aria-checked', 'true')
      await user.click(within(again).getByRole('menuitem', { name: 'Clear the mark' }))
      await waitFor(() => {
        expect(backend.patches.at(-1)?.body).toEqual({ useful: null, useful_reason: null })
      })
      expect(
        await within(row).findByRole('button', { name: 'Northwind: Not marked' }),
      ).toBeInTheDocument()
      expect(within(row).queryByText('Past the lead stage')).toBeNull()
    })
  },
)

describe('marking from a row with the keyboard alone (PLAN-V29 T1-4)', () => {
  it('Enter opens the menu, the arrows pick a reason, Enter marks, and the focus comes back', async () => {
    asLaptop()
    const backend = mockApi()
    const { user } = renderResults()
    const table = await leadsTable()
    act(() => {
      within(table).getByRole('button', { name: 'Northwind: Not marked' }).focus()
    })
    await user.keyboard('{Enter}')
    const menu = await screen.findByRole('menu')
    await waitFor(() => {
      expect(within(menu).getByRole('menuitemradio', { name: 'Would call' })).toHaveFocus()
    })
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    await waitFor(() => {
      expect(backend.patches).toEqual([
        { id: NORTHWIND, body: { useful: false, useful_reason: 'wrong_industry' } },
      ])
    })
    await waitFor(() => {
      expect(within(table).getByRole('button', { name: "Northwind: Wouldn't call" })).toHaveFocus()
    })
    expect(new URLSearchParams(screen.getByLabelText('Address').textContent).has('lead')).toBe(
      false,
    )
  })
})

describe.each(WIDTHS)('the marks are counted, at %s px (PLAN-V29 T1-4)', (_w, screenSize) => {
  it('Results says how its leads are marked and why not, with its own filters', async () => {
    screenSize()
    const backend = mockApi()
    renderResults('?city=Perth')
    const marks = await screen.findByRole('list', { name: 'Marks' })
    expect(within(marks).getAllByRole('listitem').map(spoken)).toEqual([
      'Would call 12',
      "Wouldn't call 5",
      'Not marked 13',
    ])
    // Only the reasons given (no line of zeros), most used first, then the older marks with none.
    const why = screen.getByRole('list', { name: 'Why not:' })
    expect(within(why).getAllByRole('listitem').map(spoken)).toEqual([
      'A competitor 2',
      'Too small 1',
      'No reason given 2',
    ])
    // The list's own filters, with no page or sort of its own.
    const asked = lastMarksQuery(backend)
    expect(asked.getAll('city')).toEqual(['Perth'])
    expect(asked.getAll('tier')).toEqual(['A', 'B', 'C', 'none'])
    expect(asked.getAll('hubspot_status')).toEqual(['new', 'quiet', 'possible_match'])
    for (const key of ['sort', 'order', 'limit', 'offset']) {
      expect(asked.has(key)).toBe(false)
    }
  })

  it("a run's page counts the run's leads, of every tier", async () => {
    screenSize()
    const backend = mockApi({
      counts: countsOf({ would_call: 3, not_marked: 2, no_reason: 0 }, { past_stage: 1 }),
    })
    const { user } = renderRun()
    // The counts are with the run's companies, in the box's panel (PLAN-V36 T3-4)
    await user.click(
      await screen.findByRole('button', { name: 'Show all, Companies from this run' }),
    )
    const card = await screen.findByRole('dialog', { name: 'Companies from this run' })
    const marks = await within(card).findByRole('list', { name: 'Marks' })
    expect(within(marks).getAllByRole('listitem').map(spoken)).toEqual([
      'Would call 3',
      "Wouldn't call 1",
      'Not marked 2',
    ])
    expect(
      within(within(card).getByRole('list', { name: 'Why not:' }))
        .getAllByRole('listitem')
        .map(spoken),
    ).toEqual(['Past the lead stage 1'])
    const asked = lastMarksQuery(backend)
    expect(asked.get('run_id')).toBe(RUN_ID)
    expect(asked.getAll('tier')).toEqual(['A', 'B', 'C', 'discard', 'none'])
  })

  it("says so when the marks can't be counted, and Try again asks again", async () => {
    screenSize()
    const backend = mockApi({ marksFail: true })
    const { user } = renderResults()
    await leadsTable()
    expect(await screen.findByText(/The marks couldn't be counted\./)).toBeInTheDocument()
    backend.marksFail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Marks' })).toBeInTheDocument()
  })

  it('shows no counts while the list has no lead', async () => {
    screenSize()
    const backend = mockApi({
      leads: new Map(),
      counts: countsOf({ would_call: 0, not_marked: 0, no_reason: 0 }, {}),
    })
    renderResults()
    await screen.findByText('No leads yet.')
    await waitFor(() => {
      expect(marksAsked(backend).length).toBeGreaterThan(0)
    })
    expect(screen.queryByRole('list', { name: 'Marks' })).toBeNull()
    expect(screen.queryByText(/couldn't be counted/)).toBeNull()
  })
})

describe.each(WIDTHS)(
  'a Viewer sees the marks but cannot mark, at %s px (PLAN-V29 T1-4)',
  (_w, screenSize) => {
    it('the card says the mark in words, with no buttons', async () => {
      screenSize()
      const backend = mockApi({ me: VIEWER })
      renderCard(LOGISTICS)
      expect(
        await screen.findByText("Marked: Wouldn't call. Why not: Too small."),
      ).toBeInTheDocument()
      expect(screen.queryByRole('group', { name: 'Would you call this lead?' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Would call' })).toBeNull()
      expect(screen.queryByRole('button', { name: /^Wouldn't call/ })).toBeNull()
      expect(backend.patches).toEqual([])
    })

    it('Results rows show each mark as words, with no menu, and the counts still show', async () => {
      screenSize()
      const backend = mockApi({ me: VIEWER })
      renderResults()
      const table = await leadsTable()
      const logistics = rowOf(table, 'Sample Logistics')
      expect(within(logistics).getByText("Wouldn't call")).toBeInTheDocument()
      expect(within(logistics).getByText('Too small')).toBeInTheDocument()
      expect(within(rowOf(table, 'Sample Foods')).getByText('Would call')).toBeInTheDocument()
      expect(within(rowOf(table, 'Northwind')).getByText('Not marked')).toBeInTheDocument()
      expect(
        within(table).queryByRole('button', { name: /: (Would call|Wouldn't call|Not marked)$/ }),
      ).toBeNull()
      expect(screen.queryByRole('menu')).toBeNull()
      // A Viewer may read the counts.
      expect(await screen.findByRole('list', { name: 'Marks' })).toBeInTheDocument()
      expect(backend.patches).toEqual([])
    })
  },
)
