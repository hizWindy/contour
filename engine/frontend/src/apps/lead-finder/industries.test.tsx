/**
 * PLAN-V29 T2-2, the website half: the industries on the Start page (since 8 Dec 2026 the first
 * card, one line with the recommended 5 picked, and Change opens the tick list; the choice reaching
 * the run, and the server's word on it), the estimate's note when the search cap leaves some out,
 * the run page's feed and setup for an industry run, and the open roles fact on the lead card.
 * Every case runs at 1440 and at 390 px. Made-up names only: Northwind, northwind.example.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  IndustryOption,
  LeadDetail,
  RunEstimate,
  RunEvent,
  RunOptions,
  Run,
} from '@/api/types'
import { FakeEventSource } from '@/test/fake-event-source'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import LeadPage from './lead'
import { LEAD_ID, makeLead } from './lead/test-lead'
import RunPage from './run'
import StartPage from './start'
import { INDUSTRIES, OPTIONS } from './start/test-options'

const RUN_ID = '30000000-0000-4000-8000-000000000001'
/** The recommended 5, as the run options list them since 7 Dec 2026: ticked at first. */
const RECOMMENDED: IndustryOption[] = INDUSTRIES.map((item) => ({ ...item, default: true }))
const RECOMMENDED_IDS = RECOMMENDED.map((item) => item.id)
const RECOMMENDED_LABELS = RECOMMENDED.map((item) => item.label)
/** Two of the ten more, not ticked. */
const TWO_MORE: IndustryOption[] = [
  {
    id: 'insurance_finance',
    label: 'Insurance, super funds and mid-tier finance',
    roles: ['actuaries', 'underwriters'],
    default: false,
  },
  {
    id: 'data_centres',
    label: 'Data centres',
    roles: ['data centre engineers', 'electrical engineers'],
    default: false,
  },
]
const WITH_INDUSTRIES: RunOptions = { ...OPTIONS, industries: [...RECOMMENDED, ...TWO_MORE] }

/** The backend's line when the search cap leaves industries out (`left_out_words`). */
const LEFT_OUT =
  "Left out 2 of the run's 3 industries, to stay within its search cap: Critical minerals and Defence."

const WIDTHS: [string, () => void][] = [
  ['1440', asLaptop],
  ['390', asPhone],
]

function estimate(changes: Partial<RunEstimate> = {}): RunEstimate {
  return {
    valid: true,
    errors: [],
    blocked: null,
    warnings: [],
    slices: 1,
    companies_expected: 10,
    cost_usd_low: '4.40',
    cost_usd_high: '18.60',
    cap_usd: '20.00',
    daily_left_usd: '50.00',
    basis: 'Defaults: no past runs yet',
    over_cap: false,
    target_companies: null,
    target_cost_usd_low: null,
    target_cost_usd_high: null,
    target_note: null,
    ...changes,
  }
}

type Body = { app: string; mode: string; params: Record<string, unknown> }

interface StartApi {
  estimates: Body[]
  starts: Body[]
}

/** The Start page's API. `answer` decides the estimate, and `start` the answer to `POST /runs`. */
function mockStart(
  answer: (body: Body) => RunEstimate = () => estimate(),
  start: (body: Body) => Response = () =>
    Response.json({ id: RUN_ID, status: 'queued' }, { status: 201 }),
): StartApi {
  const seen: StartApi = { estimates: [], starts: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path === '/api/v1/lead-finder/run-options') {
        return Response.json(WITH_INDUSTRIES)
      }
      if (path === '/api/v1/runs/estimate') {
        const body = (await request.json()) as Body
        seen.estimates.push(body)
        return Response.json(answer(body))
      }
      if (path === '/api/v1/runs' && request.method === 'POST') {
        const body = (await request.json()) as Body
        seen.starts.push(body)
        return start(body)
      }
      return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
    }),
  )
  return seen
}

function renderStart() {
  return renderWithProviders(
    <Routes>
      <Route path="/start" element={<StartPage />} />
      <Route path="/runs/:runId" element={<p>The run page</p>} />
    </Routes>,
    { route: '/start' },
  )
}

/** The Industries card, once the run options are in. */
async function industriesCard(): Promise<HTMLElement> {
  const title = await screen.findByText('Industries', { selector: '[data-slot="card-title"]' })
  const card = title.closest<HTMLElement>('[data-slot="card"]')
  if (!card) throw new Error('No Industries card')
  return card
}

/** The names on the card's one line, in order. */
function lineNames(card: HTMLElement): string[] {
  const list = within(card).getByRole('list', { name: 'Picked industries' })
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent.replace('·', ''))
}

/** Change, to open the tick list. */
function change(card: HTMLElement): HTMLElement {
  return within(card).getByRole('button', { name: 'Change' })
}

describe.each(WIDTHS)(
  'Industries on the Start page, at %s px (PLAN-V29 T2-2; 8 Dec 2026)',
  (_w, screenSize) => {
    it('comes first as one line: the recommended 5 by name, and nothing to choose', async () => {
      screenSize()
      const seen = mockStart()
      renderStart()
      const card = await industriesCard()
      // The first card on the page, before Where.
      const where = screen.getByText('Where', { selector: '[data-slot="card-title"]' })
      expect(card.compareDocumentPosition(where) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(within(card).getByText('5 industries')).toBeInTheDocument()
      expect(within(card).getByText('Recommended')).toBeInTheDocument()
      expect(lineNames(card)).toEqual(RECOMMENDED_LABELS)
      // No person is named: the system recommends.
      expect(card).not.toHaveTextContent(/Levi/)
      // The tick list is folded away until Change.
      expect(change(card)).toHaveAttribute('aria-expanded', 'false')
      expect(within(card).queryByRole('checkbox')).toBeNull()
      expect(within(card).queryByRole('button', { name: 'Clear' })).toBeNull()
      // Nothing to choose: the first estimate already searches the five.
      await waitFor(() => {
        expect(seen.estimates.at(-1)?.params).toMatchObject({ industries: RECOMMENDED_IDS })
      })
    })

    it('Change opens the tick list, Recommended then More, and Done folds it', async () => {
      screenSize()
      mockStart()
      const { user } = renderStart()
      const card = await industriesCard()
      await user.click(change(card))

      const done = within(card).getByRole('button', { name: 'Done' })
      expect(done).toHaveAttribute('aria-expanded', 'true')
      const list = within(card).getByRole('group', { name: 'Industries' })
      expect(done).toHaveAttribute('aria-controls', list.id)
      expect(
        within(card).getByText('Tick the ones to search. Each one adds a search in each place.'),
      ).toBeInTheDocument()
      const recommended = within(list).getByRole('group', { name: 'Recommended' })
      for (const label of RECOMMENDED_LABELS) {
        expect(within(recommended).getByRole('checkbox', { name: label })).toBeChecked()
      }
      const more = within(list).getByRole('group', { name: 'More' })
      for (const item of TWO_MORE) {
        expect(within(more).getByRole('checkbox', { name: item.label })).not.toBeChecked()
      }
      expect(within(list).getByText('5 picked')).toBeInTheDocument()
      // Already the recommended set: nothing to go back to.
      expect(within(card).queryByRole('button', { name: 'Back to recommended' })).toBeNull()

      await user.click(done)
      expect(change(card)).toHaveAttribute('aria-expanded', 'false')
      expect(within(card).queryByRole('checkbox')).toBeNull()
      expect(lineNames(card)).toEqual(RECOMMENDED_LABELS)
    })

    it("shows each industry's roles in a tooltip and in words a screen reader hears", async () => {
      screenSize()
      mockStart()
      const { user } = renderStart()
      const card = await industriesCard()
      await user.click(change(card))
      const defence = within(card).getByRole('checkbox', { name: 'Defence' })
      const roles = 'Hiring systems engineers, software engineers or test engineers'
      expect(defence).toHaveAttribute('aria-description', roles)
      await user.hover(defence)
      // The map's own tooltips name the places, so find the industry's among them.
      await waitFor(() => {
        expect(screen.getAllByRole('tooltip').map((tip) => tip.textContent)).toContain(roles)
      })
    })

    it('a tick changes the line and the estimate, and Back to recommended undoes it', async () => {
      screenSize()
      const seen = mockStart()
      const { user } = renderStart()
      const card = await industriesCard()
      await user.click(change(card))
      await user.click(within(card).getByRole('checkbox', { name: 'Data centres' }))
      await waitFor(() => {
        expect(seen.estimates.at(-1)?.params).toMatchObject({
          industries: [...RECOMMENDED_IDS, 'data_centres'],
        })
      })
      expect(within(card).getByText('6 picked')).toBeInTheDocument()

      // Folded, the line says it is your own pick, and names the new one too.
      await user.click(within(card).getByRole('button', { name: 'Done' }))
      expect(within(card).getByText('6 industries')).toBeInTheDocument()
      expect(within(card).getByText('Your own pick')).toBeInTheDocument()
      expect(lineNames(card)).toEqual([...RECOMMENDED_LABELS, 'Data centres'])

      await user.click(change(card))
      await user.click(within(card).getByRole('button', { name: 'Back to recommended' }))
      await waitFor(() => {
        expect(seen.estimates.at(-1)?.params).toMatchObject({ industries: RECOMMENDED_IDS })
      })
      expect(within(card).queryByRole('button', { name: 'Back to recommended' })).toBeNull()
    })

    it('keeps at least one industry picked', async () => {
      screenSize()
      const seen = mockStart()
      const { user } = renderStart()
      const card = await industriesCard()
      await user.click(change(card))
      for (const name of [
        'Defence',
        'Critical minerals',
        'Engineering and technical services',
        'Technology and telecommunications',
      ]) {
        await user.click(within(card).getByRole('checkbox', { name }))
      }
      // The last one can't be let go of, and the card says why.
      const last = within(card).getByRole('checkbox', { name: 'Energy transition' })
      expect(last).toBeChecked()
      expect(last).toBeDisabled()
      expect(within(card).getByText('1 picked. Keep at least one industry.')).toBeInTheDocument()
      await waitFor(() => {
        expect(seen.estimates.at(-1)?.params).toMatchObject({ industries: ['energy_transition'] })
      })
      // A second pick frees it again.
      await user.click(within(card).getByRole('checkbox', { name: 'Data centres' }))
      expect(last).toBeEnabled()
      expect(within(card).getByText('2 picked')).toBeInTheDocument()
    })

    it("sends the picks in the rules' order to the estimate and to the run", async () => {
      screenSize()
      const seen = mockStart()
      const { user } = renderStart()
      const card = await industriesCard()
      await user.click(change(card))
      await user.click(within(card).getByRole('checkbox', { name: 'Data centres' }))
      await user.click(within(card).getByRole('checkbox', { name: 'Defence' }))
      const picks = ['energy_transition', 'critical_minerals', 'engineering_services']
      const sent = [...picks, 'technology', 'data_centres']
      await waitFor(() => {
        expect(seen.estimates.at(-1)).toMatchObject({
          app: 'lead_finder',
          mode: 'discovery',
          params: { industries: sent },
        })
      })

      const start = screen.getByRole('button', { name: 'Start run' })
      await waitFor(() => {
        expect(start).toBeEnabled()
      })
      await user.click(start)
      expect(await screen.findByText('The run page')).toBeInTheDocument()
      expect(seen.starts).toHaveLength(1)
      expect(seen.starts[0]).toMatchObject({
        app: 'lead_finder',
        mode: 'discovery',
        params: { industries: sent },
      })
    })

    it("shows the server's word under the card, and keeps Start off", async () => {
      screenSize()
      const word =
        'Unknown industry space_tourism. Choose from: energy_transition, defence, critical_minerals'
      mockStart((body) =>
        body.params.industries
          ? estimate({ valid: false, errors: [{ field: 'body.params.industries', message: word }] })
          : estimate(),
      )
      const { user } = renderStart()
      const card = await industriesCard()

      const error = await within(card).findByText(word)
      expect(error).toHaveAttribute('role', 'alert')
      expect(
        within(card).getByRole('list', { name: 'Picked industries' }),
      ).toHaveAccessibleDescription(word)
      // In the cost box, and on a phone in the bar with Start too.
      expect(screen.getAllByText('Fix the choices marked in red first.').length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: 'Start run' })).toBeDisabled()
      // Open, the tick list carries it too.
      await user.click(change(card))
      expect(within(card).getByRole('group', { name: 'Industries' })).toHaveAccessibleDescription(
        word,
      )
    })

    it('shows a refusal of the start under the card too', async () => {
      screenSize()
      mockStart(
        () => estimate(),
        () =>
          Response.json(
            {
              type: 'about:blank',
              title: 'Some fields need a fix',
              status: 422,
              detail: 'Look at the fields listed.',
              errors: [{ field: 'body.params.industries', message: 'List each industry once' }],
              request_id: 'req-1',
            },
            { status: 422, headers: { 'content-type': 'application/problem+json' } },
          ),
      )
      const { user } = renderStart()
      const card = await industriesCard()
      const start = screen.getByRole('button', { name: 'Start run' })
      await waitFor(() => {
        expect(start).toBeEnabled()
      })
      await user.click(start)
      const under = await within(card).findByText('List each industry once', {
        selector: '[data-slot=field-error]',
      })
      expect(under).toHaveAttribute('id', 'industries-error')
    })
  },
)

describe.each(WIDTHS)('the left-out note, at %s px (PLAN-V29 T2-2)', (_w, screenSize) => {
  it('names the industries the search cap leaves out, in the cost box before Start', async () => {
    screenSize()
    const seen = mockStart((body) =>
      Array.isArray(body.params.industries) && body.params.industries.length === 3
        ? estimate({ warnings: ['Discovery searches 4 city and sign pairs.', LEFT_OUT] })
        : estimate(),
    )
    const { user } = renderStart()
    const card = await industriesCard()
    await user.click(change(card))
    for (const name of [
      'Engineering and technical services',
      'Technology and telecommunications',
    ]) {
      await user.click(within(card).getByRole('checkbox', { name }))
    }
    const cost = screen.getByRole('complementary', { name: 'Cost' })
    expect(await within(cost).findByText(LEFT_OUT)).toBeInTheDocument()
    // Said once, and before anything was started.
    expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1)
    expect(seen.starts).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Start run' })).toBeEnabled()
  })
})

// --- The run page ---------------------------------------------------------------------------

const COUNTS = {
  slices: 0,
  slices_done: 0,
  slices_failed: 0,
  candidates: 0,
  unique: 0,
  chosen: 0,
  researched: 0,
  skipped: 0,
  failed: 0,
  by_result: {},
  resumes: 0,
  goal: null,
  good: 0,
  by_source: {},
  target: null,
  sweeps: 0,
  sweeps_done: 0,
  topped_up: 0,
}

const CAPS = {
  run_cap_usd: '20.00',
  max_companies: 20,
  company_cap_usd: '2.50',
  discovery_cap_usd: '8.00',
}

const RUN: Run = {
  id: RUN_ID,
  app: 'lead_finder',
  mode: 'discovery',
  status: 'running',
  params: {
    cities: ['Melbourne'],
    triggers: ['lease_ending'],
    since_days: 90,
    industries: ['energy_transition', 'defence', 'critical_minerals'],
  },
  caps: CAPS,
  rules_version: 'r1',
  prompt_versions: 'p1',
  cost_usd: '0.000000',
  web_searches: 0,
  claude_requests: 0,
  counts: COUNTS,
  stop_reason: null,
  error: null,
  error_id: null,
  schedule_id: null,
  waiting_ahead: null,
  cancel_requested_at: null,
  created_at: '2026-11-30T04:00:00Z',
  started_at: '2026-11-30T04:00:01Z',
  finished_at: null,
  goal_leads: null,
  good_leads: 0,
  leads_by_source: { web: 0, property_daily: 0, arealytics: 0 },
}

function event(seq: number, type: RunEvent['type'], data: Record<string, unknown>): RunEvent {
  return { seq, type, created_at: '2026-11-30T04:00:02Z', data } as unknown as RunEvent
}

function mockRun(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname
      if (path === `/api/v1/runs/${RUN_ID}`) {
        return Promise.resolve(Response.json(RUN))
      }
      if (path === '/api/v1/lead-finder/run-options') {
        return Promise.resolve(Response.json(WITH_INDUSTRIES))
      }
      return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
    }),
  )
}

describe.each(WIDTHS)(
  'the run page of an industry run, at %s px (PLAN-V29 T2-2)',
  (_w, screenSize) => {
    it('says which industries it was asked for, and its feed names the ones left out', async () => {
      screenSize()
      mockRun()
      const { user } = renderWithProviders(
        <Routes>
          <Route path="/runs/:runId" element={<RunPage />} />
        </Routes>,
        { route: `/runs/${RUN_ID}` },
      )

      // What it looked for, in one line (PLAN-V36 T3-4), and in full in its panel: the industries
      // by name (once the options are in), after the signs.
      expect(await screen.findByText('Melbourne · 1 sign · 3 industries')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Show all, What it looked for' }))
      const panel = await screen.findByRole('dialog', { name: 'What it looked for' })
      const setup = within(panel).getByLabelText('What the run was asked to do')
      const named = await within(setup).findByText('Energy transition; Defence; Critical minerals')
      expect(named.previousElementSibling).toHaveTextContent('Industries')
      const signs = within(setup).getByText('Signs')
      expect(signs.compareDocumentPosition(named) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })

      await waitFor(() => {
        expect(FakeEventSource.instances.length).toBeGreaterThan(0)
      })
      const source = FakeEventSource.last()
      act(() => {
        source.emitOpen()
        source.emitMessage(
          event(1, 'run_started', { mode: 'discovery', caps: CAPS, rules_version: 'r1' }),
        )
        source.emitMessage(event(2, 'problem', { message: LEFT_OUT }))
        source.emitMessage(
          event(3, 'plan_ready', {
            slices: 2,
            companies: 0,
            labels: ['Melbourne: lease ending', 'Melbourne: energy transition (industry)'],
          }),
        )
        source.emitMessage(
          event(4, 'slice_started', {
            slice_id: 'melbourne:industry:energy_transition',
            label: 'Melbourne: energy transition (industry)',
          }),
        )
        source.emitMessage(
          event(5, 'slice_done', {
            slice_id: 'melbourne:industry:energy_transition',
            label: 'Melbourne: energy transition (industry)',
            found: 3,
            cost_usd: '0.12',
            searches: 3,
          }),
        )
      })

      const feed = await screen.findByRole('list', { name: 'Run events' })
      const leftOut = await within(feed).findByText(LEFT_OUT)
      // A warning, with its icon, not an error.
      expect(leftOut.closest('li')?.querySelector('svg')).toHaveClass('text-review')
      expect(within(feed).getByText('2 searches planned.')).toBeInTheDocument()
      expect(
        within(feed).getByText('Searching: Melbourne: energy transition (industry)'),
      ).toBeInTheDocument()
      expect(
        within(feed).getByText(
          'Searched Melbourne: energy transition (industry): 3 companies found, US$0.12.',
        ),
      ).toBeInTheDocument()
    })
  },
)

// --- The lead card ----------------------------------------------------------------------------

function mockLead(lead: LeadDetail): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname
      if (path === `/api/v1/lead-finder/leads/${LEAD_ID}`) {
        return Promise.resolve(Response.json(lead))
      }
      if (path === `/api/v1/lead-finder/leads/${LEAD_ID}/similar`) {
        return Promise.resolve(Response.json({ basis: 'none', note: null, deals: [], leads: [] }))
      }
      return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
    }),
  )
}

function northwind(openRoles?: LeadDetail['facts']['open_roles']): LeadDetail {
  const base = makeLead({ company: 'Northwind' })
  const facts = { ...base.facts }
  delete facts.open_roles
  return { ...base, facts: openRoles === undefined ? facts : { ...facts, open_roles: openRoles } }
}

/** The open roles' table, under Growth on Size and office (PLAN-V34 T4-4; Facts until then). */
async function factsTable(user: ReturnType<typeof renderWithProviders>['user']) {
  await user.click(await screen.findByRole('tab', { name: 'Size and office' }))
  const panel = screen.getByRole('tabpanel', { name: 'Size and office' })
  return within(panel).getByRole('table', { name: /Open roles at Northwind/ })
}

function renderLead() {
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${LEAD_ID}` },
  )
}

describe.each(WIDTHS)(
  'the open roles on the lead card, at %s px (PLAN-V29 T2-2)',
  (_w, screenSize) => {
    it('shows how many, how sure, the page it came from and its date, under Growth', async () => {
      screenSize()
      mockLead(
        northwind({
          value: 24,
          label: 'confirmed',
          source_url: 'https://careers.northwind.example/jobs',
          source_date: '2026-11-12',
        }),
      )
      const { user } = renderLead()
      const table = await factsTable(user)
      const head = within(table).getByRole('rowheader', { name: 'Open roles' })
      const row = head.closest('tr') as HTMLElement
      // One cell: the value, then how sure it is and its source, so the table fits its card
      // (PLAN-V34 T6-3).
      const [cell, ...more] = within(row).getAllByRole('cell')
      if (!cell) throw new Error('No cell')
      expect(more).toHaveLength(0)
      expect(cell).toHaveTextContent('24')
      expect(cell).toHaveTextContent('As of 12 Nov 2026')
      expect(cell).toHaveTextContent('Confirmed')
      expect(cell).toHaveTextContent('Claude')
      expect(within(cell).getByRole('link')).toHaveAttribute(
        'href',
        'https://careers.northwind.example/jobs',
      )
      // Under Growth, with Core Signal's numbers: the other sign of hiring (PLAN-V34 choice 26).
      const growth = screen.getByText('Growth', { selector: '[data-slot="card-title"]' })
      expect(growth.closest('[data-slot="card"]')).toContainElement(table)
    })

    it("says when the number or its date isn't known, and shows none advertised", async () => {
      screenSize()
      mockLead(northwind({ value: 3, label: 'confirmed', source_url: null, source_date: null }))
      const { user, unmount } = renderLead()
      let row = within(await factsTable(user))
        .getByRole('rowheader', { name: 'Open roles' })
        .closest('tr') as HTMLElement
      expect(within(row).getAllByRole('cell')[0]).toHaveTextContent('3Date not known')
      unmount()

      mockLead(northwind({ value: null, label: null, source_url: null, source_date: null }))
      const second = renderLead()
      row = within(await factsTable(second.user))
        .getByRole('rowheader', { name: 'Open roles' })
        .closest('tr') as HTMLElement
      expect(within(row).getAllByRole('cell')[0]).toHaveTextContent('Not known')
      second.unmount()

      mockLead(
        northwind({
          value: 0,
          label: 'confirmed',
          source_url: 'https://careers.northwind.example/jobs',
          source_date: '2026-11-12',
        }),
      )
      const third = renderLead()
      row = within(await factsTable(third.user))
        .getByRole('rowheader', { name: 'Open roles' })
        .closest('tr') as HTMLElement
      expect(within(row).getAllByRole('cell')[0]).toHaveTextContent('None advertised')
    })

    it('a card researched before open roles has no row for them', async () => {
      screenSize()
      mockLead(northwind())
      const { user } = renderLead()
      await user.click(await screen.findByRole('tab', { name: 'Size and office' }))
      const panel = screen.getByRole('tabpanel', { name: 'Size and office' })
      expect(within(panel).queryByRole('rowheader', { name: 'Open roles' })).toBeNull()
    })
  },
)
