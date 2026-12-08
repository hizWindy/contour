import { act, screen, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { melbourneDate } from '@/lib/format'
import { PLANNED } from '@/modules'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { putOffToday } from '@/apps/assistant/today/not-now-today'
import { meeting, move, step, task, TEST_NOW, today, VITERA } from '@/apps/assistant/today/fixtures'
import { picksPage } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import HomePage from './home'

/**
 * Home always sits behind the sign-in guard, so who is signed in is known before it draws
 * (PLAN-V15 T2-5: no project is offered while it isn't). Here: sign-in is off.
 */
function renderHome(signIn: SignIn = { state: 'off' }) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(<HomePage />, { queryClient })
}

const RUN = {
  id: '11111111-2222-3333-4444-555555555555',
  app: 'lead_finder',
  status: 'done',
  mode: 'discovery',
  params: { cities: ['Perth'] },
  created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  cost_usd: '5.48',
  counts: { researched: 4, by_result: { pass: 1, director_review: 1, watch: 3 } },
}

const RESULTS = [
  { value: 'pass', count: 4 },
  { value: 'director_review', count: 8 },
  { value: 'watch', count: 30 },
  { value: 'drop', count: 0 },
]

const TRIGGERS = [
  { id: 'hiring', label: 'Hiring push', count: 8 },
  { id: 'merger', label: 'Merger or acquisition', count: 15 },
  { id: 'contract', label: 'Big new contract', count: 9 },
  { id: 'restructure', label: 'Restructure', count: 4 },
  { id: 'lease', label: 'Lease ending', count: 2 },
  { id: 'none', label: 'Nothing seen', count: 0 },
]

const LEAD = {
  id: '99999999-2222-3333-4444-555555555555',
  company: 'KBR',
  city: 'Perth',
  result: 'director_review',
  score: 76,
  trigger_label: 'Merger or acquisition',
  trigger_date: '2026-11-03',
  reason: 'A merger means two offices become one.',
}

const TODAY = melbourneDate()

const SUMMARY = {
  since: '2026-10-13',
  total_cost_usd: '42.81',
  total_runs: 8,
  days: [
    { date: '2026-10-27', runs: 1, cost_usd: '5.00' },
    { date: '2026-10-28', runs: 1, cost_usd: '1.50' },
    { date: TODAY, runs: 2, cost_usd: '8.42' },
  ],
}

interface Backend {
  runs?: unknown[]
  results?: Array<{ value: string; count: number }>
  triggers?: unknown[]
  leads?: unknown[]
  summary?: unknown
  preps?: unknown[]
  /** The Assistant's Today (PLAN-V31 T3-2): none answers 404. */
  today?: Today
  /** My companies worth a call (PLAN-V33 T4-2: the end of Next up's list): none answers 404. */
  picks?: unknown
  /** My open deals with no next step (PLAN-V33 T5-1: the Deals card's line): none answers 404. */
  deals?: unknown
  me?: Response
  fail?: boolean
}

/** A backend for every card on Home, or one that can't be reached. */
function stubBackend({
  runs = [RUN],
  results = RESULTS,
  triggers = TRIGGERS,
  leads = [LEAD],
  summary = SUMMARY,
  preps = [],
  today: day,
  picks,
  deals,
  me,
  fail = false,
}: Backend = {}) {
  if (fail) {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    return []
  }
  return mockApi({
    '/api/v1/auth/me': () => me,
    '/api/v1/runs': { items: runs, total: runs.length },
    '/api/v1/lead-finder/leads/facets': { result: results, trigger: triggers },
    '/api/v1/lead-finder/leads': { items: leads, total: leads.length },
    '/api/v1/runs/summary': summary,
    '/api/v1/companies': { items: [], total: 13918, leads_shown: false },
    '/api/v1/hubspot/syncs': [
      {
        id: 1,
        status: 'done',
        mode: 'changes',
        started_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        finished_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      },
    ],
    '/api/v1/companies/preps/today': preps,
    '/api/v1/companies/assistant/today': day,
    '/api/v1/companies/accounts/picks': picks,
    '/api/v1/companies/deals': deals,
  })
}

const leadFinder = () => screen.getByRole('region', { name: 'Lead Finder' })
// Titled Relationships from 17 Nov 2026 until PLAN-V22 T2-1 took the group apart.
const companies = () => screen.getByRole('region', { name: 'Companies' })
const cost = () => screen.getByRole('region', { name: 'Runs and cost' })

describe('the greeting on Home', () => {
  it('greets by first name and says what the last run did', async () => {
    stubBackend({
      me: Response.json({
        auth_required: true,
        user: {
          id: 'u1',
          email: 'khair@example.test',
          username: 'khair',
          name: 'Al-khair M. Pama',
          role: 'admin',
          apps: [],
        },
        session: null,
      }),
    })
    renderWithProviders(<HomePage />)

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /^Good (morning|afternoon|evening), Al-khair$/,
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByText(
        /checked 4 companies in Perth and found 2 good leads and 3 to watch\.$/,
      ),
    ).toBeInTheDocument()
  })

  it('greets without a name where sign-in is off, and says when there are no runs', async () => {
    stubBackend({ runs: [] })
    renderHome()

    expect(
      screen.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ }),
    ).toBeInTheDocument()
    expect(await screen.findByText('No runs yet. Start one to find leads.')).toBeInTheDocument()
  })
})

/** Home at "/", with every page it links to saying where it is. */
function renderHomeWithPages(signIn: SignIn = { state: 'off' }) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="*" element={<Where />} />
    </Routes>,
    { queryClient },
  )
}

const needsYou = () => screen.getByRole('region', { name: 'Needs you today' })
const quickActions = () => screen.getByRole('region', { name: 'Quick actions' })

/** True when `b` comes after `a` on the page. */
function follows(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
}

/** A day where the tasks fill the top 3, and Core Signal saw two big moves. */
function busyDay(): Today {
  return today({
    tasks: [
      task(),
      task({
        id: 't4',
        subject: 'Send the floor plan',
        kind: 'email',
        group: 'today',
        overdue: false,
        due: '2026-11-19',
        company: VITERA,
      }),
      task({
        id: 't5',
        subject: 'Book the site visit',
        kind: 'todo',
        group: 'today',
        overdue: false,
        due: '2026-11-19',
        company: VITERA,
      }),
    ],
    // Newest first, as the server sends them.
    moves: [
      move(),
      move({
        id: 40,
        name: 'Sample Raising Pty Ltd',
        hubspot_id: null,
        link: '/leads/44444444-4444-4444-8444-444444444444',
        kind: 'capital_raise',
        words: 'Jump on this now: raised money in October 2026',
        on: '2026-10-30',
        found_at: '2026-11-10T20:00:00Z',
      }),
    ],
  })
}

describe('Home is "my day" (PLAN-V31 T3-2 and T3-3)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
  })

  it('reads the greeting, what needs you today, the quick actions, then the cards', async () => {
    stubBackend({ today: today() })
    renderHome()
    await within(needsYou()).findAllByRole('listitem')
    const greeting = screen.getByRole('heading', { level: 1 })
    expect(follows(greeting, needsYou())).toBe(true)
    expect(follows(needsYou(), quickActions())).toBe(true)
    expect(follows(quickActions(), leadFinder())).toBe(true)
    expect(follows(leadFinder(), companies())).toBe(true)
    expect(follows(companies(), screen.getByRole('region', { name: 'Reporting' }))).toBe(true)
  })

  it('shows the top 3 of Next up, each opening where its work is, and "See all in Today" opens Today', async () => {
    stubBackend({ today: today() })
    const { user } = renderHomeWithPages()
    const rows = await within(needsYou()).findAllByRole('listitem')
    expect(rows).toHaveLength(3)
    // Next up's order (PLAN-V33 T4-2): the overdue task, the meeting within 2 hours, today's task.
    const [overdue, meeting, due] = rows as [HTMLElement, HTMLElement, HTMLElement]
    // An overdue call to Sample Logistics opens the company; its due words carry the clock.
    expect(within(overdue).getByRole('link')).toHaveAttribute('href', '/companies/201')
    expect(overdue).toHaveTextContent('Call: Call Jo Sample about the quote')
    expect(within(overdue).getByText('Overdue, due Tue 17 Nov')).toHaveClass('text-review-ink')
    // A task with no company opens Today, where its buttons are.
    expect(within(due).getByRole('link')).toHaveAttribute('href', '/assistant')
    expect(due).toHaveTextContent('Email the floor plan')
    expect(due).toHaveTextContent('Due today')
    // Today's meeting with no pre-read yet opens Today, where the pre-read is drafted.
    expect(within(meeting).getByRole('link')).toHaveAttribute('href', '/assistant')
    expect(meeting).toHaveTextContent('Vitera Pty Ltd')
    expect(meeting).toHaveTextContent('Today, 10:00 am')
    expect(meeting).toHaveTextContent('Fitout catch-up')
    // The rest waits on Today: tomorrow's meeting, the calls and the deal.
    expect(needsYou()).not.toHaveTextContent('Design review')
    expect(needsYou()).not.toHaveTextContent('calls to confirm')

    await user.click(within(needsYou()).getByRole('link', { name: 'See all in Today' }))
    expect(await screen.findByText('At /assistant')).toBeInTheDocument()
  })

  it("follows Next up's order: an Off track step before today's tasks, and no big move", async () => {
    stubBackend({ today: { ...busyDay(), deal_steps: [step()] } })
    renderHome()
    const rows = await within(needsYou()).findAllByRole('listitem')
    expect(rows.map((row) => within(row).getByRole('link').getAttribute('href'))).toEqual([
      '/companies/201',
      '/assistant',
      '/deals/501',
    ])
    expect(rows[2]).toHaveTextContent('Call the CFO: not contacted for 3 months')
    // Today's tasks and Core Signal's moves wait on Today ("Jump on this now").
    expect(needsYou()).not.toHaveTextContent('Send the floor plan')
    expect(needsYou()).not.toHaveTextContent('Jump on this now')
  })

  it('ends with the company worth a call, and puts what was put off with Not now last', async () => {
    putOffToday('task:t2', TEST_NOW)
    stubBackend({
      today: today({ meetings: [], calls: { to_confirm: 0, needs_look: 0 }, deals: [] }),
      picks: picksPage(),
    })
    renderHome()
    await within(needsYou()).findByText('Northwind')
    const rows = within(needsYou()).getAllByRole('listitem')
    expect(rows.map((row) => within(row).getByRole('link').getAttribute('href'))).toEqual([
      '/companies/201',
      '/companies/9001',
      '/assistant',
    ])
    expect(rows[1]).toHaveTextContent('Worth a call this month')
    expect(rows[2]).toHaveTextContent('Email the floor plan')
  })

  it('says so, in the serif voice, when nothing needs you today', async () => {
    stubBackend({
      today: today({ tasks: [], meetings: [], calls: { to_confirm: 0, needs_look: 0 }, deals: [] }),
    })
    renderHome()
    expect(await within(needsYou()).findByText('Nothing needs you today.')).toHaveClass(
      'font-serif',
    )
  })

  /** Only a meeting at 3 pm: not in Next up's list at 9 am, but still to come today. */
  const laterToday = () =>
    today({
      tasks: [],
      meetings: [
        meeting({ starts_at: '2026-11-19T15:00:00+11:00', ends_at: '2026-11-19T16:00:00+11:00' }),
      ],
      calls: { to_confirm: 0, needs_look: 0 },
      deals: [],
    })

  it('says "Nothing needs you right now." as Today does, while a meeting is still to come', async () => {
    stubBackend({ today: laterToday() })
    renderHome()
    expect(await within(needsYou()).findByText('Nothing needs you right now.')).toHaveClass(
      'font-serif',
    )
    expect(within(needsYou()).queryByText('Nothing needs you today.')).toBeNull()
  })

  it('keeps its own clock: the meeting joins the rows two hours before it starts', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-11-19T12:59:30+11:00'),
    })
    stubBackend({ today: laterToday() })
    renderHome()
    await within(needsYou()).findByText('Nothing needs you right now.')
    // A minute on, it starts within 2 hours: no reload, no new read.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(within(needsYou()).getByRole('link', { name: /Vitera Pty Ltd/ })).toHaveAttribute(
      'href',
      '/assistant',
    )
    expect(within(needsYou()).queryByText('Nothing needs you right now.')).toBeNull()
  })

  it("says why when the tasks can't be read, rather than that nothing is due", async () => {
    stubBackend({
      today: today({
        tasks: [],
        tasks_state: 'no_owner',
        tasks_sentence: "Your account isn't linked to HubSpot yet. Ask Al Sample to link it.",
        meetings: [],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
      }),
    })
    renderHome()
    expect(await within(needsYou()).findByText(/isn't linked to HubSpot yet/)).toBeInTheDocument()
    expect(within(needsYou()).queryByText('Nothing needs you today.')).toBeNull()
  })

  it("keeps the rows' room while Today's answer comes", async () => {
    stubBackend()
    const fake = globalThis.fetch
    let asked = false
    vi.stubGlobal('fetch', (request: Request) => {
      if (new URL(request.url).pathname !== '/api/v1/companies/assistant/today')
        return fake(request)
      asked = true
      return new Promise<Response>(() => undefined)
    })
    renderHome()
    // The rows' code is in once Today is asked for: the room is the one the frame handed them.
    await vi.waitFor(() => {
      expect(asked).toBe(true)
    })
    expect(within(needsYou()).getByRole('status')).toHaveTextContent(
      'Loading what needs you today.',
    )
    expect(within(needsYou()).queryAllByRole('listitem')).toEqual([])
    expect(within(needsYou()).getByRole('link', { name: 'See all in Today' })).toBeInTheDocument()
  })

  it("says so plainly when Today can't be loaded, and keeps the way to it", async () => {
    stubBackend()
    renderHome()
    expect(
      await within(needsYou()).findByText("What needs you today couldn't be loaded right now."),
    ).toBeInTheDocument()
    expect(within(needsYou()).getByRole('link', { name: 'See all in Today' })).toHaveAttribute(
      'href',
      '/assistant',
    )
  })

  it('opens Start from Start a run, and Companies with the name typed into Find a company', async () => {
    stubBackend({ today: today() })
    const { user } = renderHomeWithPages()
    const actions = within(quickActions())
    const start = actions.getByRole('link', { name: 'Start a run' })
    const box = actions.getByRole('searchbox', { name: 'Find a company and prep a call' })
    expect(follows(start, box)).toBe(true)
    expect(start).toHaveAttribute('href', '/start')
    await user.type(box, 'Culture Amp{Enter}')
    expect(await screen.findByText('At /companies?q=Culture+Amp')).toBeInTheDocument()
  })

  it('opens Start when Start a run is clicked', async () => {
    stubBackend({ today: today() })
    const { user } = renderHomeWithPages()
    await user.click(within(quickActions()).getByRole('link', { name: 'Start a run' }))
    expect(await screen.findByText('At /start')).toBeInTheDocument()
  })

  it('offers a Viewer Find a company, but not Start a run', async () => {
    stubBackend({ today: today() })
    renderHome(
      signedInAs('viewer', ['lead_finder.results', 'companies.companies', 'companies.call_logs']),
    )
    const actions = within(await screen.findByRole('region', { name: 'Quick actions' }))
    expect(actions.queryByRole('link', { name: 'Start a run' })).toBeNull()
    expect(actions.getByRole('searchbox')).toBeInTheDocument()
  })

  it('has no quick actions for someone with neither, and no Needs you today without the Assistant', async () => {
    stubBackend({ today: today() })
    const { unmount } = renderHome(signedInAs('staff', ['companies.call_logs']))
    expect(await within(needsYou()).findAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('region', { name: 'Quick actions' })).toBeNull()
    unmount()

    stubBackend()
    renderHome(signedInAs('staff', ['lead_finder.start_run', 'lead_finder.results']))
    expect(quickActions()).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Needs you today' })).toBeNull()
  })
})

describe('the Lead Finder card on Home', () => {
  it('counts the good leads and shows every result as a link to Results', async () => {
    stubBackend()
    renderHome()

    const count = await within(leadFinder()).findByRole('link', {
      name: '12 good leads: open them in Results',
    })
    expect(count).toHaveAttribute('href', '/results?result=pass&result=director_review')
    expect(
      within(leadFinder()).getByText('4 pass and 8 for the director, out of 42 found.'),
    ).toBeInTheDocument()
    expect(within(leadFinder()).getByRole('link', { name: 'Pass: 4 leads' })).toHaveAttribute(
      'href',
      '/results?result=pass',
    )
    expect(
      within(leadFinder()).getByRole('link', { name: 'Director review: 8 leads' }),
    ).toHaveAttribute('href', '/results?result=director_review')
    // A result with no leads is left out, of the legend and of the bar.
    expect(within(leadFinder()).queryByRole('link', { name: /^Not now/ })).toBeNull()
    expect(
      within(leadFinder()).getByRole('img', {
        name: 'All 42 leads by result: Pass 4, Director review 8, Watch 30.',
      }),
    ).toBeInTheDocument()
  })

  it('lists the four signs seen most, biggest first, each a link to Results', async () => {
    stubBackend()
    renderHome()

    const signs = within(
      await within(leadFinder()).findByRole('region', { name: 'Signs seen most' }),
    )
    const links = signs.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Merger or acquisition: 15 leads',
      'Big new contract: 9 leads',
      'Hiring push: 8 leads',
      'Restructure: 4 leads',
    ])
    expect(links[0]).toHaveAttribute('href', '/results?trigger=merger')
    expect(signs.getByText('across 42 leads')).toBeInTheDocument()
  })

  it('says which leads to start with: the best new good leads, with why now', async () => {
    const calls = stubBackend()
    renderHome()

    const start = within(
      await within(leadFinder()).findByRole('region', { name: 'Start with these' }),
    )
    const lead = await start.findByRole('link', { name: /KBR/ })
    expect(lead).toHaveAttribute('href', `/leads/${LEAD.id}`)
    expect(within(lead).getByText('Merger or acquisition, 3 Nov 2026')).toBeInTheDocument()
    expect(within(lead).getByLabelText('Score 76')).toBeInTheDocument()

    const asked = calls.find((call) => call.path === '/api/v1/lead-finder/leads')
    const query = new URLSearchParams(asked?.search)
    expect(query.getAll('result')).toEqual(['pass', 'director_review'])
    expect(query.getAll('status')).toEqual(['new'])
    expect(query.get('sort')).toBe('score')
  })

  it('shows the last run and the one main button', async () => {
    stubBackend()
    renderHome()

    expect(await within(leadFinder()).findByRole('link', { name: '2 hours ago' })).toHaveAttribute(
      'href',
      `/runs/${RUN.id}`,
    )
    expect(within(leadFinder()).getByText('US$5.48')).toBeInTheDocument()
    expect(within(leadFinder()).getByRole('link', { name: 'Start a run' })).toHaveAttribute(
      'href',
      '/start',
    )
  })

  it('says so plainly when there are no leads yet', async () => {
    stubBackend({ runs: [], results: [], triggers: [], leads: [] })
    renderHome()

    expect(await within(leadFinder()).findByText('No leads yet.')).toBeInTheDocument()
    expect(
      await within(leadFinder()).findByText(/Every good lead has been looked at/),
    ).toBeInTheDocument()
    expect(within(leadFinder()).queryByRole('region', { name: 'Signs seen most' })).toBeNull()
  })

  it('keeps its links when the backend cannot be reached', async () => {
    stubBackend({ fail: true })
    renderHome()

    expect(
      await within(leadFinder()).findByText("Can't load the leads right now."),
    ).toBeInTheDocument()
    expect(
      await within(leadFinder()).findByText("Can't load the runs right now."),
    ).toBeInTheDocument()
    expect(within(leadFinder()).getByRole('link', { name: 'Start a run' })).toHaveAttribute(
      'href',
      '/start',
    )
    expect(within(leadFinder()).getByRole('link', { name: 'Open results' })).toHaveAttribute(
      'href',
      '/results',
    )
  })
})

function Where() {
  const location = useLocation()
  return <p>At {`${location.pathname}${location.search}`}</p>
}

describe('the Companies card on Home', () => {
  it('counts the companies and says how fresh the HubSpot copy is', async () => {
    stubBackend()
    renderHome()

    expect(await within(companies()).findByText('13,918')).toBeInTheDocument()
    expect(within(companies()).getByText(/clients and prospects/)).toBeInTheDocument()
    expect(
      await within(companies()).findByText(/Copied from HubSpot 3 hours ago\./),
    ).toBeInTheDocument()
    expect(within(companies()).getByText('No calls prepped today.')).toBeInTheDocument()
  })

  it('has no box of its own: "Find a company" is one of the quick actions (PLAN-V31 T3-2)', async () => {
    stubBackend()
    renderHome()
    expect(await within(companies()).findByText('13,918')).toBeInTheDocument()
    expect(within(companies()).queryByRole('searchbox')).toBeNull()
    expect(
      screen.getAllByRole('searchbox', { name: 'Find a company and prep a call' }),
    ).toHaveLength(1)
  })

  it('lists the calls prepped today, each opening its company', async () => {
    stubBackend({
      preps: [
        {
          id: 'p1',
          company_key: 'hs-42',
          company_name: 'Culture Amp',
          person_name: 'Jo Smith',
          kind: 'person',
          status: 'ready',
          created_at: new Date().toISOString(),
        },
      ],
    })
    renderHome()

    const prepped = within(
      await within(companies()).findByRole('region', { name: 'Prepped today' }),
    )
    expect(prepped.getByRole('link', { name: 'Jo Smith, Culture Amp' })).toHaveAttribute(
      'href',
      '/companies?company=hs-42',
    )
  })
})

describe('the Deals card on Home (PLAN-V33 T5-1)', () => {
  const dealsCard = () => screen.getByRole('region', { name: 'Deals' })

  it('shows its status line on a laptop: my open deals with no next step', async () => {
    stubBackend({ deals: { items: [], total: 2, limit: 1, offset: 0 } })
    renderHome()
    expect(await within(dealsCard()).findByText('2 deals')).toHaveProperty('tagName', 'STRONG')
    expect(dealsCard()).toHaveTextContent('2 deals need a next step')
  })

  it('has no line, and no box for it, when the deals can’t be read', async () => {
    const calls = stubBackend()
    renderHome()
    await vi.waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/companies/deals')).toBe(true)
    })
    await vi.waitFor(() => {
      expect(dealsCard().querySelector('[data-slot="status-room"]')).toBeNull()
    })
    expect(dealsCard()).not.toHaveTextContent('Nothing new')
    expect(dealsCard().querySelector('[data-slot="status-line"]')).toBeNull()
  })

  it('has no line when the list says why it is empty, like an account with no HubSpot owner (T5-5)', async () => {
    const calls = stubBackend({
      deals: {
        items: [],
        total: 0,
        limit: 1,
        offset: 0,
        sentence:
          'Your account has no HubSpot user, so Me is empty. Everyone shows all active deals.',
      },
    })
    renderHome()
    await vi.waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/companies/deals')).toBe(true)
    })
    await vi.waitFor(() => {
      expect(dealsCard().querySelector('[data-slot="status-room"]')).toBeNull()
    })
    expect(dealsCard()).not.toHaveTextContent('Nothing new')
    expect(dealsCard().querySelector('[data-slot="status-line"]')).toBeNull()
  })
})

describe('Runs and cost on Home', () => {
  it('shows the spend over 30 days and a bar for each day with a run', async () => {
    stubBackend()
    renderHome()

    expect(await within(cost()).findByText('US$42.81')).toBeInTheDocument()
    expect(within(cost()).getByText('8 runs since 13 Oct. Today US$8.42.')).toBeInTheDocument()
    const bars = within(within(cost()).getByRole('list', { name: 'Spend on each day with a run' }))
    expect(bars.getAllByRole('listitem')).toHaveLength(3)
    expect(bars.getByText('Today: 2 runs, US$8.42.')).toBeInTheDocument()
    expect(
      within(cost()).getByRole('link', { name: 'Open Runs and cost in Admin' }),
    ).toHaveAttribute('href', '/admin/runs')
  })

  it('says so when there were no runs', async () => {
    stubBackend({ summary: { since: '2026-10-13', total_cost_usd: '0', total_runs: 0, days: [] } })
    renderHome()

    expect(await within(cost()).findByText('No runs in the last 30 days.')).toBeInTheDocument()
  })
})

describe('the projects still to be developed on Home', () => {
  it('gives each project in the queue its own card, and lists the rest under Later', () => {
    stubBackend()
    renderHome()

    const section = within(screen.getByRole('region', { name: 'To be developed' }))
    // PLAN-V35 T6-9: Calendar is built, so only the Company hub is left, and nothing is queued.
    expect(PLANNED.map((project) => project.name)).toEqual(['Company hub'])
    expect(section.queryByRole('heading', { level: 3, name: 'Calendar' })).toBeNull()
    const queued = PLANNED.filter((project) => project.when)
    for (const project of queued) {
      const heading = section.getByRole('heading', { level: 3, name: project.name })
      expect(within(heading).getByRole('link')).toHaveAttribute('href', project.to)
    }
    const later = section.getByText('Later').parentElement as HTMLElement
    for (const project of PLANNED.filter((item) => !item.when)) {
      expect(within(later).getByRole('link', { name: project.name })).toHaveAttribute(
        'href',
        project.to,
      )
    }
  })
})
