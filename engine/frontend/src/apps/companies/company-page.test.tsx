/**
 * A company's own page (PLAN-V10 B5): on a phone "Prep a call" is a bar fixed at the bottom of the
 * screen, and the page keeps room for it, so what the keyboard lands on is never under it (WCAG
 * 2.2 2.4.11). The bar is there from the first frame, greyed out until the company is in, so the
 * page's top doesn't jump (PLAN-V33 T5-4). Its jobs in Ops show after its deals, only while it
 * has any (PLAN-V35 T4-4). On a phone the page reads in the order of the work, the facts folded
 * closed under it, and the bar stays (PLAN-V40 T4-3). Made-up names only.
 */
import type { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { JobLines } from '@/api/hooks/ops'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, CompanyDetail } from '@/api/types'
import type { Feature } from '@/auth/can'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone } from '@/test/screen'
import CompanyPage from './company-page'

function detail(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'Sample Logistics Pty Ltd',
    domain: 'samplelogistics.com.au',
    website: null,
    city: 'Perth',
    state: 'WA',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    linkedin_staff: null,
    description: null,
    owner: 'Levi',
    lifecycle_stage: null,
    last_talk: '2026-10-01',
    last_talk_note: null,
    next_lease_end: '2027-06-30',
    deal: 'open',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [],
    calls: [],
    people_status: 'ready',
    lead: null,
    ...changes,
  }
}

/** One open deal, as the company's record lists it. */
const DEAL: CompanyDetail['deals'][number] = {
  name: 'Perth fit-out',
  stage: 'Qualified Deal',
  state: 'open',
  pipeline: 'Sales Pipeline',
  amount_aud: '1500000',
  close_date: '2027-03-01',
  owner: 'Levi',
  next_step: 'Site visit',
  hubspot_url: null,
}

/** Two people to call. */
const PEOPLE: CompanyDetail['people'] = [
  { id: '201', name: 'Dana Sample', title: 'COO', phone: null, last_activity: null },
  { id: '202', name: 'Ravi Sample', title: 'CEO', phone: null, last_activity: null },
]

/** Call notes' switches, on. */
function notesOn(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: false,
    sending_ready: false,
    waiting_for: 'Waiting for HubSpot write access.',
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_model',
  }
}

/**
 * The company answers (once `companyIn` is done, when given). Call notes' switches answer `notes`;
 * without it they aren't there (call notes off, as before they were merged), like anything else.
 */
function mockServer({
  notes,
  companyIn,
  jobs,
  company = detail(),
}: {
  notes?: CallNoteOptions
  companyIn?: Promise<void>
  /** The company's jobs in Ops, or 'broken' for a server that fails to read them (a 500). */
  jobs?: JobLines | 'broken'
  company?: CompanyDetail
} = {}): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path === '/api/v1/companies/101') {
        await companyIn
        return Response.json(company)
      }
      if (path === '/api/v1/companies/call-notes/options' && notes) return Response.json(notes)
      // The company's jobs in Ops (PLAN-V35 T4-4), when the test gives some.
      if (path === '/api/v1/client-jobs/by-company/101' && jobs) {
        return jobs === 'broken'
          ? Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 })
          : Response.json(jobs)
      }
      return Response.json(
        { title: 'Not found', detail: 'Not here.', status: 404, code: 'not_found' },
        { status: 404 },
      )
    }),
  )
}

/** Who is signed in, known from the start, as it is inside the app's frame (sign-in off). */
function signInKnown(): QueryClient {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  return queryClient
}

/** A Viewer signed in with these ticks: they read, and change nothing. */
function viewerWith(features: Feature[]): QueryClient {
  const me: SignIn = {
    state: 'signed_in',
    user: {
      id: '22222222-3333-4444-5555-666666666666',
      email: 'kim@example.test',
      username: 'kim',
      name: 'Kim Sample',
      position: null,
      role: 'viewer',
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
      hubspot: 'none',
    },
  }
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return queryClient
}

/** The paths the page has asked the server for, so far. */
function asked(): string[] {
  return vi.mocked(fetch).mock.calls.map(([request]) => new URL((request as Request).url).pathname)
}

/** A company that answers only when the test says so. */
function heldCompany(): { companyIn: Promise<void>; arrive: () => void } {
  let arrive: () => void = () => undefined
  const companyIn = new Promise<void>((resolve) => {
    arrive = resolve
  })
  return { companyIn, arrive }
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

function renderPage(route = '/companies/101', queryClient?: QueryClient) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/companies/:key" element={<CompanyPage />} />
      </Routes>
      <Where />
    </>,
    { route, ...(queryClient ? { queryClient } : {}) },
  )
}

/** The company's jobs in Ops, as `GET /client-jobs/by-company/{company_id}` answers. */
function jobsOf(changes: Partial<JobLines> = {}): JobLines {
  return {
    jobs: [
      {
        id: '3f2b9c1d-0000-4000-8000-000000000001',
        client_name: 'Sample Logistics Pty Ltd',
        site_address: 'Level 3, 1 Sample Street, Perth',
        stage: 'on_site',
        stage_label: 'On site',
        done: false,
        handover_day: '2026-12-10',
        late: false,
        days_late: 0,
        over_budget: false,
        status_label: 'On time',
        line: 'On site. Handover due Thu 10 Dec. On time.',
        link: '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000001',
      },
    ],
    total: 1,
    can_see: true,
    ...changes,
  }
}

describe("a company's own page", () => {
  it("doesn't ask for the script style or a person's own lines without the call prep tick: both would answer 403 (PLAN-V40 T4-5)", async () => {
    mockServer({ company: detail({ people: PEOPLE }) })
    renderPage('/companies/101', viewerWith(['companies.companies']))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Dana Sample')).toBeInTheDocument()
    expect(asked()).toContain('/api/v1/companies/101')
    expect(asked()).not.toContain('/api/v1/companies/script-style')
    expect(asked().filter((path) => path.includes('script-'))).toEqual([])
  })

  it('asks for the script style with the call prep tick', async () => {
    mockServer({ company: detail({ people: PEOPLE }) })
    renderPage('/companies/101', viewerWith(['companies.companies', 'companies.call_prep']))
    await waitFor(() => {
      expect(asked()).toContain('/api/v1/companies/script-style')
    })
  })

  it('lists the company’s jobs in Ops after its deals, each open to its job (PLAN-V35 T4-4)', async () => {
    mockServer({ jobs: jobsOf(), company: detail({ deals: [DEAL] }) })
    renderPage()
    const jobs = await screen.findByRole('region', { name: 'Jobs' })
    expect(jobs).toHaveTextContent('Level 3, 1 Sample Street, Perth')
    expect(
      within(jobs).getByRole('link', { name: 'On site. Handover due Thu 10 Dec. On time.' }),
    ).toHaveAttribute('href', '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000001')
    // Jobs follow Deals: a job is what a won deal became.
    const titles = screen.getAllByRole('heading', { level: 3 }).map((one) => one.textContent)
    expect(titles.indexOf('Jobs')).toBe(titles.indexOf('Deals') + 1)
  })

  it("says so when the company's jobs can't be read, with Try again, where Jobs would be (PLAN-V40 T4-5)", async () => {
    mockServer({ jobs: 'broken', company: detail({ deals: [DEAL] }) })
    renderPage()
    const jobs = await screen.findByRole('region', { name: 'Jobs' })
    expect(within(jobs).getByRole('status')).toHaveTextContent("The jobs couldn't be loaded.")
    expect(within(jobs).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    // The rest of the page is fine: no error box, and the part is where Jobs would be.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const titles = screen.getAllByRole('heading', { level: 3 }).map((title) => title.textContent)
    expect(titles.indexOf('Jobs')).toBe(titles.indexOf('Deals') + 1)
  })

  it("says nothing about jobs that can't be read to a person without the Ops tick", async () => {
    mockServer({ jobs: 'broken', company: detail({ deals: [DEAL] }) })
    renderPage('/companies/101', viewerWith(['companies.companies']))
    expect(await screen.findByRole('region', { name: 'Deals' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Jobs' })).not.toBeInTheDocument()
    expect(asked().filter((path) => path.includes('client-jobs'))).toEqual([])
  })

  it('says nothing about jobs when the company has none, or the server says they can’t be seen', async () => {
    mockServer({ jobs: jobsOf({ jobs: [], total: 0 }) })
    const first = renderPage()
    await screen.findByRole('region', { name: 'People' })
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Jobs' })).not.toBeInTheDocument()
    })
    first.unmount()
    mockServer({ jobs: jobsOf({ can_see: false }) })
    renderPage()
    await screen.findByRole('region', { name: 'People' })
    // One more turn, so an answer that would draw has drawn.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.queryByRole('region', { name: 'Jobs' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Handover due/)).not.toBeInTheDocument()
  })

  it('on a phone keeps what the keyboard lands on above "Prep a call" at the bottom', async () => {
    asPhone()
    mockServer()
    renderPage()
    const prep = await screen.findByRole('button', { name: 'Prep a call' })
    expect(prep.closest('[data-slot=prep-bar]')).toHaveClass('fixed', 'bottom-0')
    expect(document.documentElement.style.scrollPaddingBottom).toBe('7rem')
  })

  it('on a phone has the bar from the first frame, greyed out until the company is in (PLAN-V33 T5-4)', async () => {
    asPhone()
    const company = heldCompany()
    mockServer({ notes: notesOn(), companyIn: company.companyIn })
    renderPage('/companies/101', signInKnown())
    // The first frame: no company yet, but the bar and its room are there, so nothing jumps.
    const prep = screen.getByRole('button', { name: 'Prep a call' })
    const log = screen.getByRole('button', { name: 'Log call' })
    expect(prep.closest('[data-slot=prep-bar]')).toHaveClass('fixed', 'bottom-0')
    expect(prep).toBeDisabled()
    expect(log).toBeDisabled()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('7rem')

    company.arrive()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    await waitFor(() => {
      expect(log).toBeEnabled()
    })
    expect(prep).toBeEnabled()
    // The same buttons in the same bar: it came with the page.
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBe(prep)
  })

  it('on a phone drops Log call from the bar when call notes are off, and keeps Prep a call', async () => {
    asPhone()
    mockServer({ notes: { ...notesOn(), enabled: false } })
    renderPage('/companies/101', signInKnown())
    expect(screen.getByRole('button', { name: 'Log call' })).toBeDisabled()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Log call' })).toBeNull()
    })
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBeEnabled()
  })

  it('on a phone takes the bar away when the company can’t be loaded', async () => {
    asPhone()
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json(
            { title: 'Not found', detail: 'Not here.', status: 404, code: 'not_found' },
            { status: 404 },
          ),
        ),
      ),
    )
    renderPage('/companies/101', signInKnown())
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBeDisabled()
    await screen.findByText("This company couldn't be loaded.")
    expect(document.querySelector('[data-slot=prep-bar]')).toBeNull()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
  })

  it('on a phone makes the website link 44px tall, its words level with the facts beside it (PLAN-V33 T5-5)', async () => {
    asPhone()
    mockServer()
    const { user } = renderPage()
    // About is folded closed on a phone (PLAN-V40 T4-3): a tap opens it.
    await user.click(await screen.findByRole('button', { name: 'About' }))
    const website = await screen.findByRole('link', { name: /^samplelogistics\.com\.au/ })
    expect(website).toHaveClass('touch:min-h-11', 'touch:pb-6')
  })

  it('on a phone reads the boxes, People, Activity and Deals, then the folded facts, with the bar still at the bottom (PLAN-V40 T4-3)', async () => {
    asPhone()
    mockServer({
      notes: notesOn(),
      company: detail({
        description: 'A made-up logistics firm in Perth.',
        deals: [DEAL],
        people: [
          { id: '201', name: 'Dana Sample', title: 'COO', phone: null, last_activity: null },
        ],
        offices: [
          {
            label: 'Perth',
            city: 'Perth',
            street: '1 Sample Street',
            level: null,
            lease_end: '2027-06-30',
            moved_in: null,
            office_m2: null,
            linkedin_staff: null,
            quality: null,
          },
        ],
      }),
    })
    renderPage('/companies/101', signInKnown())
    const people = await screen.findByRole('region', { name: 'People' })
    const order = [
      screen.getByText('Next lease end'),
      people,
      screen.getByRole('region', { name: 'Activity' }),
      screen.getByRole('region', { name: 'Deals' }),
      screen.getByRole('button', { name: 'About' }),
      screen.getByRole('button', { name: 'Offices' }),
    ]
    order.slice(1).forEach((part, index) => {
      expect(
        order[index].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })
    // The facts are folded closed: their headings only.
    expect(screen.getByRole('button', { name: 'About' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Offices' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByText('A made-up logistics firm in Perth.')).toBeNull()
    // The bar is still fixed at the bottom, with Prep a call and Log call, and the page keeps its
    // room for it.
    const bar = document.querySelector<HTMLElement>('[data-slot=prep-bar]')
    expect(bar).toHaveClass('fixed', 'bottom-0')
    expect(within(bar as HTMLElement).getByRole('button', { name: 'Prep a call' })).toBeEnabled()
    await waitFor(() => {
      expect(within(bar as HTMLElement).getByRole('button', { name: 'Log call' })).toBeEnabled()
    })
    expect(document.querySelector('[data-slot=company-page]')).toHaveClass('max-sm:pb-20')
    expect(document.documentElement.style.scrollPaddingBottom).toBe('7rem')
  })

  it('uses the whole page, not a narrow column: the view lays itself out by its own box (PLAN-V40 T4-1)', async () => {
    mockServer()
    renderPage()
    await screen.findByRole('region', { name: 'People' })
    const page = document.querySelector('[data-slot=company-page]')
    expect(page).toContainElement(document.querySelector<HTMLElement>('[data-slot=company-view]'))
    // No width of its own: the app's frame stops the page at 1440px.
    expect(page?.className).not.toMatch(/max-w-/)
  })

  it('says the staff count once, in the header, when every source agrees (PLAN-V40 T4-2)', async () => {
    mockServer({
      company: detail({
        linkedin_staff: 300,
        offices: [
          {
            label: 'Perth',
            city: 'Perth',
            street: '1 Sample Street',
            level: 'Level 3',
            lease_end: '2027-06-30',
            moved_in: null,
            office_m2: '1200',
            linkedin_staff: 300,
            quality: null,
          },
        ],
      }),
    })
    renderPage()
    await screen.findByRole('region', { name: 'Offices' })
    expect(screen.getByText('Logistics and Supply Chain · Perth · 300 staff')).toBeInTheDocument()
    // Before: the header, About's Staff, LinkedIn's count and the office's, four times.
    expect(document.body.textContent.match(/\b300\b/g)).toHaveLength(1)
    expect(document.body.textContent.match(/staff/gi)).toHaveLength(1)
  })

  it('on a laptop has no bar at the bottom, so the page keeps no room for one', async () => {
    mockServer()
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'Sample Logistics Pty Ltd' })
    expect(document.querySelector('[data-slot=prep-bar]')).toBeNull()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
  })

  it('starts each company folded: "Show all" and "More" never carry over to the next one (PLAN-V40 T4-5)', async () => {
    const people = Array.from({ length: 7 }, (_, index) => ({
      id: String(300 + index),
      name: `Person ${String(index + 1)} Sample`,
      title: 'Manager',
      phone: null,
      last_activity: null,
    }))
    const description =
      'A made-up firm that moves freight around Australia by road and rail. '.repeat(6)
    mockServer({ company: detail({ people, description }) })
    // The second company is in the cache already, as after a hover on its row: no page load.
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      queryKeys.companies.detail('102'),
      detail({ key: '102', name: 'Sample Freight Pty Ltd', people, description }),
    )
    const { user } = renderWithProviders(
      <>
        <Routes>
          <Route path="/companies/:key" element={<CompanyPage />} />
        </Routes>
        <Link to="/companies/102">The next company</Link>
      </>,
      { route: '/companies/101', queryClient },
    )
    const first = within(await screen.findByRole('region', { name: 'People' }))
    await user.click(first.getByRole('button', { name: /^Show all\s*7 people$/ }))
    expect(first.getAllByRole('listitem')).toHaveLength(7)
    await user.click(screen.getByRole('button', { name: /^More\s*about the company$/ }))
    expect(screen.getByRole('button', { name: /^Less\s*about the company$/ })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'The next company' }))
    await screen.findByRole('heading', { level: 1, name: 'Sample Freight Pty Ltd' })
    const second = within(screen.getByRole('region', { name: 'People' }))
    expect(second.getAllByRole('listitem')).toHaveLength(5)
    expect(second.getByRole('button', { name: /^Show all\s*7 people$/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.getByRole('button', { name: /^More\s*about the company$/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  it('gives focus back to the person’s "Prep a call" when the panel closes with Escape (PLAN-V40 T4-5)', async () => {
    mockServer({ notes: notesOn(), company: detail({ people: PEOPLE }) })
    const { user } = renderPage('/companies/101', signInKnown())
    const prep = await screen.findByRole('button', { name: /^Prep a call\s*with Ravi Sample$/ })
    prep.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    // Not the page's body, where the next Tab would start again from "Skip to the page".
    await waitFor(() => {
      expect(prep).toHaveFocus()
    })
  })

  it('gives focus back to the header’s "Prep a call" and "Log call" when the panel’s Close is pressed', async () => {
    mockServer({ notes: notesOn(), company: detail({ people: PEOPLE }) })
    const { user } = renderPage('/companies/101', signInKnown())
    await screen.findByRole('region', { name: 'People' })
    for (const name of ['Prep a call', 'Log call']) {
      const opener = await screen.findByRole('button', { name })
      await user.click(opener)
      const panel = await screen.findByRole('dialog')
      await user.click(within(panel).getByRole('button', { name: 'Close' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      await waitFor(() => {
        expect(opener).toHaveFocus()
      })
    }
  })

  it('on a phone gives focus back to the bar’s button that opened the panel', async () => {
    asPhone()
    mockServer({ notes: notesOn(), company: detail({ people: PEOPLE }) })
    const { user } = renderPage('/companies/101', signInKnown())
    await screen.findByRole('region', { name: 'People' })
    const bar = within(document.querySelector<HTMLElement>('[data-slot=prep-bar]') as HTMLElement)
    await waitFor(() => {
      expect(bar.getByRole('button', { name: 'Log call' })).toBeEnabled()
    })
    for (const name of ['Prep a call', 'Log call']) {
      const opener = bar.getByRole('button', { name })
      await user.click(opener)
      const panel = await screen.findByRole('dialog')
      await user.click(within(panel).getByRole('button', { name: 'Close' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      await waitFor(() => {
        expect(opener).toHaveFocus()
      })
    }
  })

  it('gives focus to the page’s own "Prep a call" when ?prep=1 opened the panel and it closes', async () => {
    mockServer({ company: detail({ people: PEOPLE }) })
    const { user } = renderPage('/companies/101?prep=1', signInKnown())
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Prep a call' })).toHaveFocus()
    })
  })

  it('opens call prep with ?prep=1 (research in the Assistant, PLAN-V27 T4-2), then drops it', async () => {
    mockServer()
    renderPage('/companies/101?prep=1')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/companies\/101$/)
    })
  })
})
