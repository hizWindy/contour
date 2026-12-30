import type { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type {
  CompanyDetail,
  CompanyRow,
  CompanySearch,
  HubSpotSync,
  PrepChip,
  PrepFacts,
  PrepOut,
} from '@/api/types'
import { somethingElseOpen } from '@/apps/assistant/voice/keys'
import type { Feature } from '@/auth/can'
import { closeVoiceBar, isVoiceBarOpen, openVoiceBar } from '@/apps/assistant/voice/store'
import { factIdsShown } from '@/test/fact-ids'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone } from '@/test/screen'
import CompaniesPage from './index'

const API = '/api/v1/companies'

function row(changes: Partial<CompanyRow> = {}): CompanyRow {
  return {
    key: '101',
    name: 'ABC Logistics',
    domain: 'abclogistics.com.au',
    city: 'Perth',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    owner: 'Levi',
    last_talk: '2026-10-01',
    next_lease_end: '2027-06-30',
    deal: 'open',
    source: 'hubspot',
    lead_result: null,
    lead_score: null,
    ...changes,
  }
}

const ROWS: CompanyRow[] = [
  row(),
  row({
    key: '103',
    name: 'Zed Mining',
    domain: 'zed.com.au',
    city: 'Brisbane',
    industry: 'Mining and Metals',
    staff: 900,
    owner: null,
    last_talk: null,
    next_lease_end: null,
    deal: 'none',
  }),
]

function detail(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'ABC Logistics',
    domain: 'abclogistics.com.au',
    website: 'https://abclogistics.com.au',
    city: 'Perth',
    state: 'WA',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    linkedin_staff: 280,
    description: 'Moves freight across WA.',
    owner: 'Levi',
    lifecycle_stage: 'Opportunity',
    last_talk: '2026-10-01',
    last_talk_note: null,
    next_lease_end: '2027-06-30',
    deal: 'open',
    hubspot_url: 'https://app.hubspot.com/contacts/1/company/101',
    offices: [
      {
        label: 'Perth',
        city: 'Perth',
        street: '1 Hay St',
        level: 'Level 5',
        lease_end: '2027-06-30',
        moved_in: null,
        office_m2: '1200',
        linkedin_staff: 150,
        quality: null,
      },
    ],
    deals: [
      {
        name: 'Perth fit-out',
        stage: 'Qualified Deal',
        state: 'open',
        pipeline: 'Sales Pipeline',
        amount_aud: '1500000',
        close_date: '2027-03-01',
        owner: 'Levi',
        next_step: 'Site visit',
        hubspot_url: null,
      },
    ],
    notes: [],
    people: [],
    calls: [],
    people_status: 'waiting',
    lead: null,
    relationship: {
      stage: 'open_deal',
      since: null,
      reason: 'Open deal: Perth fit-out, at Qualified Deal.',
      source: 'HubSpot deal',
    },
    ...changes,
  }
}

const FACETS = {
  cities: [
    { value: 'Perth', count: 1 },
    { value: 'Adelaide', count: 0 },
  ],
  owners: [{ value: 'Levi', count: 1 }],
  leads_shown: false,
}

const SEARCH: CompanySearch = {
  people: [
    {
      id: '201',
      name: 'Jason Reeds',
      title: 'Head of Operations',
      company_key: '101',
      company_name: 'ABC Logistics',
    },
  ],
  companies: [
    { key: '101', name: 'ABC Logistics', city: 'Perth', industry: 'Logistics', source: 'hubspot' },
  ],
}

function facts(changes: Partial<PrepFacts> = {}): PrepFacts {
  return {
    company_key: '101',
    company_name: 'ABC Logistics',
    city: 'Perth',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    owner: 'Levi',
    deal: 'open',
    next_lease_end: '2027-06-30',
    last_talk: '2026-10-01',
    hubspot_url: null,
    person: { id: '201', name: 'Jason Reeds', title: 'Head of Operations' },
    phone: '+61 8 9000 1234',
    last_call: {
      id: '301',
      called_at: '2026-10-01T01:00:00Z',
      person: 'Jason Reeds',
      owner: 'Levi',
      minutes: 7,
      outcome: 'Connected',
      note: 'Lease ends next year. Call back in March.',
      hubspot_url: null,
    },
    facts: [],
    people: [
      {
        id: '201',
        name: 'Jason Reeds',
        title: 'Head of Operations',
        phone: null,
        last_activity: null,
      },
    ],
    people_status: 'ready',
    prep_enabled: true,
    names_ok: true,
    prep_cap_usd: '0.25',
    ...changes,
  }
}

function prep(changes: Partial<PrepOut> = {}): PrepOut {
  return {
    id: 'aaaaaaaa-1111-2222-3333-444444444444',
    company_key: '101',
    company_name: 'ABC Logistics',
    person: { id: '201', name: 'Jason Reeds', title: 'Head of Operations' },
    kind: 'person',
    trigger: 'person',
    status: 'ready',
    stage: 3,
    error: null,
    script: {
      still_there: 'yes',
      still_there_note: { text: 'Jason is still Head of Operations.', sources: ['W1'] },
      news: [{ text: 'ABC Logistics won a A$40M contract.', sources: ['W1'] }],
      opener: [{ text: 'Hi Jason, we spoke on 1 Oct about Perth.', sources: ['F11'] }],
      why_now: [{ text: 'The Perth lease ends in June 2027.', sources: ['F7'] }],
      questions: [
        {
          text: 'Are you planning to renew or move?',
          sources: ['F7'],
          follow_ups: [{ if_they_say: 'Move', ask: 'Who is helping you look?' }],
        },
      ],
      if_they_say: [
        { they_say: "We're not ready yet.", answer: { text: 'Fair enough.', sources: ['F7'] } },
      ],
      goal: { text: 'Book a site visit in Perth.', sources: ['F7'] },
      dropped: 1,
    },
    sources: [
      { id: 'F7', kind: 'hubspot', label: 'HubSpot: Perth office', url: null, date: null },
      { id: 'F11', kind: 'call', label: 'HubSpot call, 1 Oct 2026', url: null, date: '2026-10-01' },
      {
        id: 'W1',
        kind: 'web',
        label: 'ABC Logistics wins contract',
        url: 'https://www.afr.com/abc',
        date: '2026-10-20',
      },
    ],
    web_checked: true,
    reused: false,
    made_by: 'Mia',
    created_at: '2026-11-09T19:30:00Z',
    finished_at: '2026-11-09T19:30:09Z',
    ...changes,
  }
}

function sync(changes: Partial<HubSpotSync> = {}): HubSpotSync {
  return {
    id: 2,
    mode: 'full',
    trigger: 'command',
    status: 'done',
    changed_since: null,
    companies_read: 13913,
    deals_read: 8943,
    owners_read: 13,
    companies_saved: 13913,
    offices_saved: 22770,
    deals_saved: 8041,
    deals_skipped: 902,
    companies_removed: 0,
    deals_removed: 0,
    profiles_rebuilt: 13913,
    people_saved: 0,
    profiles_done: 0,
    profiles_total: 0,
    profiles_skipped: false,
    error: null,
    warnings: [],
    started_at: new Date(Date.now() - 5 * 3_600_000 - 546_000).toISOString(),
    finished_at: new Date(Date.now() - 5 * 3_600_000).toISOString(),
    ...changes,
  }
}

interface Backend {
  rows: CompanyRow[]
  leadsShown: boolean
  detail: CompanyDetail
  prep: PrepOut
  prepStatus: number
  /** What the facts answer adds, like today's first line. */
  facts: Partial<PrepFacts>
  chips: PrepChip[]
  syncs: HubSpotSync[]
  /** What GET /hubspot/syncs answers once a sync is started. */
  afterStart: HubSpotSync[]
  requests: Request[]
  /** What `GET /calendar/free-times` answers (PLAN-V35 T6-5). Left out: no Calendar here (404). */
  freeTimes?: unknown
}

function mockApi(changes: Partial<Backend> = {}): Backend {
  const backend: Backend = {
    rows: ROWS,
    leadsShown: false,
    detail: detail(),
    prep: prep(),
    prepStatus: 202,
    facts: {},
    chips: [],
    syncs: [sync()],
    afterStart: [],
    requests: [],
    ...changes,
  }
  const respond = (request: Request, url: URL): Response => {
    const path = url.pathname
    if (path === '/api/v1/hubspot/syncs') return Response.json(backend.syncs)
    if (path === '/api/v1/hubspot/sync' && request.method === 'POST') {
      backend.syncs = backend.afterStart
      return Response.json(backend.afterStart[0] ?? sync({ status: 'running' }), { status: 202 })
    }
    if (path === API) {
      // "Search companies" finds by name, as the server does (by name, website or industry).
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const rows = backend.rows.filter((item) => item.name.toLowerCase().includes(q))
      return Response.json({ total: rows.length, items: rows, leads_shown: backend.leadsShown })
    }
    if (path === `${API}/facets`) return Response.json(FACETS)
    if (path === `${API}/search`) return Response.json(SEARCH)
    if (path === `${API}/preps/today`) return Response.json(backend.chips)
    if (path === `${API}/preps` && request.method === 'POST') {
      if (backend.prepStatus === 409) {
        return Response.json(
          { title: 'Call prep is off', status: 409, code: 'prep_off', detail: 'Off.' },
          { status: 409 },
        )
      }
      return Response.json(backend.prep, { status: backend.prepStatus })
    }
    if (path.startsWith(`${API}/preps/`)) return Response.json(backend.prep)
    if (path.endsWith('/facts')) {
      const contact = url.searchParams.get('contact_id')
      return Response.json(
        contact
          ? facts(backend.facts)
          : facts({ person: null, phone: '(08) 9000 0000', ...backend.facts }),
      )
    }
    if (path === `${API}/101`) return Response.json(backend.detail)
    if (path === '/api/v1/calendar/free-times' && backend.freeTimes) {
      return Response.json(backend.freeTimes)
    }
    return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      backend.requests.push(request)
      return Promise.resolve(respond(request, new URL(request.url)))
    }),
  )
  return backend
}

function Address() {
  return <output aria-label="Address">{useLocation().search}</output>
}

function renderCompanies(search = '', queryClient?: QueryClient) {
  return renderWithProviders(
    <>
      <CompaniesPage />
      <Address />
    </>,
    { route: `/companies${search}`, ...(queryClient ? { queryClient } : {}) },
  )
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

afterEach(() => {
  window.localStorage.clear()
})

/**
 * "Prep a call" in the header opens "Who are you calling?" in a dialog (PLAN-V36 T4-3), with the
 * cursor in its box, which it gives back.
 */
async function openPrep(user: UserEvent): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Prep a call' }))
  const dialog = await screen.findByRole('dialog', { name: 'Who are you calling?' })
  const box = within(dialog).getByRole('combobox', { name: /Who are you calling/ })
  await waitFor(() => {
    expect(box).toHaveFocus()
  })
  return box
}

describe('the Companies page', () => {
  it('lists the companies with their deal, lease end and last talk, and no Lead Finder column', async () => {
    mockApi()
    renderCompanies()
    const table = await screen.findByRole('table', { name: 'Companies' })
    await within(table).findByText('ABC Logistics')
    expect(within(table).getByText('Open deal')).toBeInTheDocument()
    expect(within(table).getByText('No deal')).toBeInTheDocument()
    expect(within(table).getByText('No owner')).toBeInTheDocument()
    expect(within(table).queryByRole('columnheader', { name: 'Lead Finder' })).toBeNull()
    expect(screen.getByText('2 companies')).toBeInTheDocument()
  })

  it('shows the Lead Finder column and "Not in HubSpot yet" for its tick', async () => {
    mockApi({
      leadsShown: true,
      rows: [
        ...ROWS,
        row({
          key: 'lead:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
          name: 'Delta Freight',
          source: 'lead',
          deal: 'none',
          lead_result: 'pass',
          lead_score: 82,
        }),
      ],
    })
    renderCompanies()
    const table = await screen.findByRole('table', { name: 'Companies' })
    await within(table).findByText('Delta Freight')
    expect(within(table).getByRole('columnheader', { name: 'Lead Finder' })).toBeInTheDocument()
    expect(within(table).getByText('Not in HubSpot yet')).toBeInTheDocument()
  })

  it('filters only through "Search companies", and keeps it in the address', async () => {
    const backend = mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(screen.getByRole('searchbox', { name: /Search companies/ }), 'logis')
    await waitFor(() => {
      const asked = backend.requests.map((request) => new URL(request.url))
      expect(
        asked.some((url) => url.pathname === API && url.searchParams.get('q') === 'logis'),
      ).toBe(true)
    })
    expect(new URLSearchParams(screen.getByLabelText('Address').textContent).get('q')).toBe('logis')
  })

  it('opens the panel filled from the row, and Esc closes it and puts focus back on the row', async () => {
    mockApi()
    const { user } = renderCompanies()
    const name = await screen.findByRole('button', { name: 'ABC Logistics' })
    await user.click(name)
    const panel = await screen.findByRole('dialog', { name: 'ABC Logistics' })
    // The four boxes come from the row at once; the rest follows.
    expect(within(panel).getByText('Next lease end')).toBeInTheDocument()
    expect(await within(panel).findByText('Moves freight across WA.')).toBeInTheDocument()
    expect(
      within(panel).getAllByText('Waiting for HubSpot access to contacts and calls.'),
    ).toHaveLength(2)
    expect(within(panel).getByRole('link', { name: /Open in HubSpot/ })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ABC Logistics' })).toHaveFocus()
    })
  })
})

describe('what Companies asks the server for (PLAN-V40 T4-5)', () => {
  const paths = (backend: Backend): string[] =>
    backend.requests.map((request) => new URL(request.url).pathname)

  it("doesn't ask for the script style without the call prep tick: it would answer 403", async () => {
    const backend = mockApi()
    renderCompanies('', viewerWith(['companies.companies']))
    expect(await screen.findByRole('button', { name: 'ABC Logistics' })).toBeInTheDocument()
    expect(paths(backend)).toContain(API)
    expect(paths(backend).filter((path) => path.includes('script-'))).toEqual([])
  })

  it('asks for the script style with the call prep tick', async () => {
    const backend = mockApi()
    renderCompanies('', viewerWith(['companies.companies', 'companies.call_prep']))
    await waitFor(() => {
      expect(paths(backend)).toContain(`${API}/script-style`)
    })
  })
})

describe('one company search (PLAN-V36 T4-3)', () => {
  it('"/" puts the cursor in "Search companies", the first thing above the list', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    const search = screen.getByRole('searchbox', { name: /Search companies/ })
    expect(search).toHaveAttribute('placeholder', 'Search companies')
    expect(search).toHaveAttribute('aria-keyshortcuts', '/')
    // At the top, before the other filters.
    const city = screen.getByRole('combobox', { name: 'City' })
    expect(search.compareDocumentPosition(city) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.keyDown(document.body, { key: '/' })
    expect(search).toHaveFocus()

    // The page's only /: in the prep dialog's box it is just a letter.
    const box = await openPrep(user)
    await user.type(box, 'a/')
    expect(box).toHaveValue('a/')
    expect(box).toHaveFocus()
  })

  it('the Prep a call dialog finds a person and a company, and a pick opens call prep', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    const dialog = screen.queryByRole('dialog', { name: 'Who are you calling?' })
    expect(dialog).toBeNull()

    const box = await openPrep(user)
    await user.type(box, 'abc')
    const prepDialog = screen.getByRole('dialog', { name: 'Who are you calling?' })
    expect(await within(prepDialog).findByRole('option', { name: /Jason Reeds/ })).toBeVisible()
    expect(within(prepDialog).getByRole('option', { name: /^ABC Logistics/ })).toBeVisible()

    await user.click(within(prepDialog).getByRole('option', { name: /^ABC Logistics/ }))
    const panel = await screen.findByRole('dialog', { name: 'Jason Reeds' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Who are you calling?' })).toBeNull()
    })
    // The focus went on to the panel, not back to the button.
    expect(panel.contains(document.activeElement)).toBe(true)
  })

  it('offers "Prep a call with …" when the search finds no company but a person', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(screen.getByRole('searchbox', { name: /Search companies/ }), 'Jason Reeds')

    expect(
      await screen.findByRole('heading', { name: 'No company matches "Jason Reeds".' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Prep a call with Jason Reeds?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Prep a call with Jason Reeds' }))
    expect(await screen.findByRole('dialog', { name: 'Jason Reeds' })).toBeInTheDocument()
  })

  it('closing a call prep the offer opened puts the focus back on the offer (PLAN-V36 T4-4)', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(screen.getByRole('searchbox', { name: /Search companies/ }), 'Jason Reeds')
    const offer = await screen.findByRole('button', { name: 'Prep a call with Jason Reeds' })
    await user.click(offer)
    await screen.findByRole('dialog', { name: 'Jason Reeds' })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Jason Reeds' })).toBeNull()
    })
    await waitFor(() => {
      expect(offer).toHaveFocus()
    })
  })

  it('closing a call prep for a company not on the page puts the focus back on Prep a call (PLAN-V36 T4-4)', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    // Only Zed Mining is listed, so ABC Logistics has no Prep button on the page.
    await user.type(screen.getByRole('searchbox', { name: /Search companies/ }), 'Zed')
    await waitFor(() => {
      expect(screen.queryByText('ABC Logistics')).toBeNull()
    })
    const box = await openPrep(user)
    await user.type(box, 'abc')
    const dialog = screen.getByRole('dialog', { name: 'Who are you calling?' })
    await user.click(await within(dialog).findByRole('option', { name: /^ABC Logistics/ }))
    await screen.findByRole('dialog', { name: 'Jason Reeds' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Who are you calling?' })).toBeNull()
    })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Jason Reeds' })).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Prep a call' })).toHaveFocus()
    })
  })

  it('says "Prep a call moved here" until the button is used or the hint is hidden', async () => {
    mockApi()
    const first = renderCompanies()
    await screen.findByText('ABC Logistics')
    expect(screen.getByText('Prep a call moved here')).toBeInTheDocument()
    await first.user.click(screen.getByRole('button', { name: 'Hide this hint' }))
    expect(screen.queryByText('Prep a call moved here')).toBeNull()
    expect(screen.getByRole('button', { name: 'Prep a call' })).toHaveFocus()
    first.unmount()

    // Kept in this browser.
    renderCompanies().unmount()
    expect(screen.queryByText('Prep a call moved here')).toBeNull()

    // Pressing "Prep a call" counts as seen too, and Esc gives the focus back to it.
    window.localStorage.clear()
    const third = renderCompanies()
    await screen.findByText('ABC Logistics')
    expect(screen.getByText('Prep a call moved here')).toBeInTheDocument()
    await openPrep(third.user)
    expect(screen.queryByText('Prep a call moved here')).toBeNull()
    await third.user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Prep a call' })).toHaveFocus()
    })
  })

  it('on a phone, "Prep a call" is a full-width button under the title', async () => {
    asPhone()
    mockApi()
    const { user } = renderCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    const title = screen.getByRole('heading', { level: 1, name: 'Companies' })
    const button = screen.getByRole('button', { name: 'Prep a call' })
    expect(button).toHaveClass('w-full')
    expect(title.closest('header')).not.toContainElement(button)
    expect(title.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const search = screen.getByRole('searchbox', { name: /Search companies/ })
    expect(button.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Prep a call moved here')).toBeInTheDocument()

    const box = await openPrep(user)
    await user.type(box, 'jas')
    expect(await screen.findByRole('option', { name: /Jason Reeds/ })).toBeInTheDocument()
  })

  it('on a phone, Back closes Who are you calling? and Companies stays (PLAN-V36 T4-4)', async () => {
    asPhone()
    mockApi()
    const { user } = renderCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    const step = (): unknown =>
      (window.history.state as Record<string, unknown> | null)?.['contour-sheet']
    expect(step()).toBeUndefined()

    await openPrep(user)
    await waitFor(() => {
      expect(step()).toBeDefined()
    })
    act(() => {
      window.history.back()
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Who are you calling?' })).toBeNull()
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Companies' })).toBeInTheDocument()
    expect(step()).toBeUndefined()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Prep a call' })).toHaveFocus()
    })
  })
})

describe('the prep box and the call prep', () => {
  it('"Prep a call" opens "Who are you calling?" in a dialog, and a person opens their script', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    const box = await openPrep(user)
    await user.type(box, 'jas')
    const option = await screen.findByRole('option', { name: /Jason Reeds/ })
    expect(option).toBeInTheDocument()
    await user.keyboard('{Enter}')
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // Still there?, Last talk and News sit in the card's header, out of the scroll.
    const answers = within(modal).getByRole('list', { name: 'Before you dial' })
    expect(answers.closest('.overflow-y-auto')).toBeNull()
    expect(await within(answers).findByText('Still there')).toBeInTheDocument()
    expect(within(modal).getByText('Are you planning to renew or move?')).toBeInTheDocument()
    // Call prep's guided question opens with its follow-up.
    expect(within(modal).getByText('Who is helping you look?')).toBeInTheDocument()
    expect(within(modal).getByText(/^Made .+ by Mia\.$/)).toBeInTheDocument()
    expect(
      within(modal).getByText('1 line was left out because it had no source.'),
    ).toBeInTheDocument()
    expect(within(modal).getByText('Lease ends next year. Call back in March.')).toBeInTheDocument()
    // Each part of call prep's script says where it came from in one plain line, never as F7 or
    // W1 (PLAN-V32 T1-3): the opener from a call, the other four parts from HubSpot.
    expect(
      within(modal).getByRole('button', { name: /^Source: Call, 1 Oct( 2026)?$/ }),
    ).toBeInTheDocument()
    expect(within(modal).getAllByRole('button', { name: 'Source: HubSpot' })).toHaveLength(4)
    expect(factIdsShown(modal)).toEqual([])
  })

  it('a company opens straight on the quick look, calling the last person we talked to (PLAN-V18 T3-7)', async () => {
    const backend = mockApi({ prep: prep({ person: null, kind: 'cold' }) })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'abc')
    await user.click(await screen.findByRole('option', { name: /^ABC Logistics/ }))
    // No "Who are you calling?" screen: the facts, and the last person we talked to.
    const modal = await screen.findByRole('dialog', { name: 'Jason Reeds' })
    expect(within(modal).queryByText('People at ABC Logistics')).toBeNull()
    const look = within(modal).getByRole('region', { name: 'Quick look' })
    expect(look).toHaveTextContent('Levi')
    expect(look).toHaveTextContent('300 staff')
    const calling = within(modal).getByRole('button', { name: /^Calling/ })
    expect(calling).toHaveTextContent('Jason Reeds, Head of Operations')
    // Calling changes it: the people, then the cold call to the switchboard.
    await user.click(calling)
    await user.click(await screen.findByRole('menuitemradio', { name: 'Cold call (switchboard)' }))
    const card = await screen.findByRole('dialog', { name: 'ABC Logistics' })
    expect(within(card).getByText(/Cold call, no name yet/)).toBeInTheDocument()
    await waitFor(() => {
      const posted = backend.requests.find((request) => request.method === 'POST')
      expect(posted).toBeDefined()
    })
    expect(await screen.findByText('(08) 9000 0000')).toBeInTheDocument()
  })

  it("shows Today's first line when the company is one of my first calls today (PLAN-V35 T5-3)", async () => {
    mockApi({
      prep: prep({
        first_call: {
          first_line: 'Jason, I said I would come back on the Perth quote, and I have it here.',
          why_now: 'The quote has waited since 2 Nov, and the Perth lease ends in June.',
          ai_written: true,
        },
      }),
    })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const part = within(await within(modal).findByRole('region', { name: "Today's first line" }))
    expect(
      part.getByText('Jason, I said I would come back on the Perth quote, and I have it here.'),
    ).toBeInTheDocument()
    expect(
      part.getByText('The quote has waited since 2 Nov, and the Perth lease ends in June.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    expect(part.getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    // It sits in the card's scroll, after the quick look and before the last call.
    const look = within(modal).getByRole('region', { name: 'Quick look' })
    const line = within(modal).getByRole('region', { name: "Today's first line" })
    const last = within(modal).getByText('Last time we talked')
    expect(look.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(line.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows my free times under "Calling", and one press opens the booking card for the person on the call (PLAN-V35 T6-5)', async () => {
    const backend = mockApi({
      freeTimes: {
        state: 'connected',
        error: null,
        minutes: 60,
        time_zone: 'Australia/Melbourne',
        slots: [
          {
            day: '2026-12-09',
            starts_at: '2026-12-08T23:00:00Z',
            ends_at: '2026-12-09T00:00:00Z',
            label: 'Wed 9 Dec, 10:00 am',
          },
        ],
      },
    })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const times = await within(modal).findByRole('region', { name: 'Free times' })
    // After who the call is with, and before the last call and the script.
    const calling = modal.querySelector('[data-slot="calling-row"]')
    const last = within(modal).getByText('Last time we talked')
    expect(calling?.compareDocumentPosition(times)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(times.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.click(await within(times).findByRole('button', { name: 'Book Wed 9 Dec, 10:00 am' }))
    expect(
      await screen.findByRole(
        'dialog',
        { name: 'Book a meeting: ABC Logistics' },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        backend.requests.some((request) => request.url.endsWith('/calendar/bookings/draft')),
      ).toBe(true)
    })
    const draft = backend.requests.find((request) =>
      request.url.endsWith('/calendar/bookings/draft'),
    )
    expect(await draft?.clone().json()).toEqual({
      company_id: '101',
      contact_id: '201',
      starts_at: '2026-12-08T23:00:00Z',
      minutes: 60,
      place_kind: 'their_office',
    })
  })

  it("shows Today's first line with call scripts switched off, from the facts (PLAN-V35 T5-7)", async () => {
    const backend = mockApi({
      prepStatus: 409,
      facts: {
        prep_enabled: false,
        first_call: {
          first_line: 'Jason, I said I would come back on the Perth quote, and I have it here.',
          why_now: 'The quote has waited since 2 Nov, and the Perth lease ends in June.',
          ai_written: true,
        },
      },
    })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const part = within(await within(modal).findByRole('region', { name: "Today's first line" }))
    expect(
      part.getByText('Jason, I said I would come back on the Perth quote, and I have it here.'),
    ).toBeInTheDocument()
    expect(part.getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    // Call scripts are off: no script was asked for, and the free script is still there.
    expect(await within(modal).findByText('Written from our HubSpot copy.')).toBeInTheDocument()
    expect(backend.requests.some((request) => /\/preps\/(?!today)/.test(request.url))).toBe(false)
  })

  it.each([
    ['null', { first_call: null }],
    ['not sent', {}],
  ])("shows no first line when it isn't one of today's first calls (%s)", async (_name, change) => {
    mockApi({ prep: prep(change) })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // The script is in, so the prep's answer has come.
    await within(modal).findByText('Are you planning to renew or move?')
    expect(within(modal).queryByRole('region', { name: "Today's first line" })).toBeNull()
    expect(within(modal).queryByText(/first calls? today/i)).toBeNull()
    expect(modal.querySelector('[data-slot="todays-first-line"]')).toBeNull()
  })

  it('shows the AI working piece while call prep writes its script, with the free script already there', async () => {
    mockApi({ prep: prep({ status: 'searching', stage: 2, script: null, sources: [] }) })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // The shared piece (PLAN-V31 T2-3), not call prep's own bar: stage 2 writes the script.
    const steps = await within(modal).findByRole('list', { name: /^How researching ABC Logistics/ })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.dataset.state),
    ).toEqual(['done', 'done', 'now'])
    expect(within(modal).getByText('Researching ABC Logistics')).toBeInTheDocument()
    expect(within(modal).queryByRole('progressbar', { name: /Call prep/ })).toBeNull()
    expect(within(modal).getByText(/Call prep is checking the web/)).toBeInTheDocument()
    expect(
      await within(modal).findByText('Written from our HubSpot copy until the new one is ready.'),
    ).toBeInTheDocument()
    expect(within(modal).getByRole('button', { name: 'Researching…' })).toBeDisabled()
  })

  it('nothing in call prep waits blank for Claude: while it checks, every part has words (PLAN-V31 T1-3)', async () => {
    mockApi({ prep: prep({ status: 'searching', stage: 1, script: null, sources: [] }) })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // Call prep is still checking the web and writing its script.
    expect(await within(modal).findByText('Researching ABC Logistics')).toBeInTheDocument()
    // What needs no Claude is there: the quick look, who we're calling, the last talk and the
    // free script, written from our HubSpot copy.
    const look = within(modal).getByRole('region', { name: 'Quick look' })
    expect(await within(look).findByText('300 staff')).toBeInTheDocument()
    expect(within(modal).getByRole('button', { name: /^Calling/ })).toHaveTextContent(
      'Jason Reeds, Head of Operations',
    )
    expect(within(modal).getByText('Lease ends next year. Call back in March.')).toBeInTheDocument()
    expect(
      await within(modal).findByText('Written from our HubSpot copy until the new one is ready.'),
    ).toBeInTheDocument()
    expect(within(modal).getByText('I wanted to follow up on Perth fit-out.')).toBeInTheDocument()
    // What Claude fills says, in words, that it is checking.
    const answers = within(modal).getByRole('list', { name: 'Before you dial' })
    for (const name of [/^Still there\?/, /^News/]) {
      expect(within(answers).getByRole('button', { name })).toHaveTextContent('Checking the web')
    }
    // Not one grey box anywhere in the panel.
    await waitFor(() => {
      expect(modal.querySelector('[data-slot=skeleton], [data-slot=pending]')).toBeNull()
    })
  })

  it('says a failed prep in plain words, and "Try again" makes a new one', async () => {
    const backend = mockApi({
      prep: prep({
        status: 'failed',
        script: null,
        error: 'Claude is busy right now. Try again in a minute.',
      }),
    })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      // One thing to do, from the server: the card adds what it means, not a second instruction.
      'Claude is busy right now. Try again in a minute. The script below is from our HubSpot copy.',
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(backend.requests.filter((request) => request.method === 'POST')).toHaveLength(2)
    })
  })

  it('"Research again" sits at the top of the script and makes a new prep, with no confirm box', async () => {
    const backend = mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const script = await within(modal).findByRole('region', { name: 'Sales script' })
    const again = within(script).getByRole('button', { name: 'Research again' })
    expect(again).toHaveAccessibleDescription(
      'New news, a new "still there?" check and a new script. Costs up to US$0.25.',
    )
    // The footer has no Refresh any more.
    expect(within(modal).queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(again).toBeEnabled()
    })
    await user.click(again)
    await waitFor(() => {
      const posts = backend.requests.filter((request) => request.method === 'POST')
      expect(posts).toHaveLength(2)
    })
    const posts = backend.requests.filter((request) => request.method === 'POST')
    const last = posts[posts.length - 1]
    if (!last) throw new Error('no request')
    expect(await last.clone().json()).toMatchObject({ contact_id: '201', refresh: true })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('a searched-ahead prep says so', async () => {
    mockApi({ prep: prep({ trigger: 'search_ahead', made_by: null }), prepStatus: 200 })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    expect(await screen.findByText(/^Searched ahead at /)).toBeInTheDocument()
  })

  it('while call prep is off, the card still has a sales script and guided questions', async () => {
    mockApi({ prepStatus: 409 })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    expect(await within(modal).findByText(/^Call scripts are switched off\./)).toBeInTheDocument()
    expect(within(modal).getByText('Lease ends next year. Call back in March.')).toBeInTheDocument()
    expect(await within(modal).findByText('Sales script')).toBeInTheDocument()
    expect(within(modal).getByText('Written from our HubSpot copy.')).toBeInTheDocument()
    expect(within(modal).getByText('I wanted to follow up on Perth fit-out.')).toBeInTheDocument()
    expect(within(modal).queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
    // "Research again" stays in view, greyed out, and says who can switch call prep on.
    expect(within(modal).getByRole('button', { name: 'Research again' })).toBeDisabled()
    expect(
      within(modal).getByText(
        'Call scripts are switched off. The facts from HubSpot still show. An admin can switch them on.',
      ),
    ).toBeInTheDocument()

    // The guided questions: the first is open; ticking it opens the next one.
    const questions = within(modal).getAllByRole('button', { expanded: true })
    expect(questions).toHaveLength(1)
    expect(within(modal).getByText('Tick each one as you ask it.')).toBeInTheDocument()
    const first = within(modal).getAllByRole('checkbox', { name: /^Asked: / })[0]
    if (!first) throw new Error('no question')
    await user.click(first)
    expect(within(modal).getByText(/^1 of \d asked\.$/)).toBeInTheDocument()
    const open = within(modal).getAllByRole('button', { expanded: true })
    expect(open).toHaveLength(1)
    expect(open[0]).not.toBe(questions[0])
    expect(
      within(modal).getAllByText('Who else is involved in decisions about the office?'),
    ).toHaveLength(1)
  })

  it('shows the quick facts at once, and "Company info" there opens the company', async () => {
    mockApi({ prepStatus: 409 })
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const card = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // In view at once, no folding: the owner, the deal, staff, the lease and the next meeting.
    const look = within(card).getByRole('region', { name: 'Quick look' })
    expect(
      within(look)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Owner', 'Deal', 'Staff', 'Next lease end', 'Next meeting'])
    await user.click(within(card).getByRole('button', { name: 'Company info' }))
    await waitFor(() => {
      expect(new URLSearchParams(screen.getByLabelText('Address').textContent).get('company')).toBe(
        '101',
      )
    })
    // One at a time: the company's dialog takes the place of the prep panel.
    expect(await screen.findByRole('dialog', { name: 'ABC Logistics' })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Jason Reeds/ })).toBeNull()
    })
  })

  it('copies the number and says "Copied"', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    // user-event puts its own clipboard in place when it is set up, so the spy goes on that one.
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(await within(modal).findByRole('button', { name: 'Copy number' }))
    expect(writeText).toHaveBeenCalledWith('+61 8 9000 1234')
    expect(await within(modal).findByText('Copied')).toBeInTheDocument()
    await act(async () => {
      await Promise.resolve()
    })
  })
})

describe('Prep on the list, and the company in the middle', () => {
  it('"Prep" on a row opens the side panel, and Prep on another row switches it', async () => {
    mockApi()
    const { user } = renderCompanies()
    const table = await screen.findByRole('table', { name: 'Companies' })
    await user.click(
      await within(table).findByRole('button', { name: 'Prep a call to ABC Logistics' }),
    )
    // It opens on the quick look, calling the last person we talked to (PLAN-V18 T3-7).
    const panel = await screen.findByRole('dialog', { name: 'Jason Reeds' })
    expect(within(panel).getByRole('region', { name: 'Quick look' })).toBeInTheDocument()
    // Prep never opens the company itself.
    expect(new URLSearchParams(screen.getByLabelText('Address').textContent).get('company')).toBe(
      null,
    )
    // The list stays usable beside the panel: the next row's Prep switches it, nothing to close.
    await user.click(within(table).getByRole('button', { name: 'Prep a call to Zed Mining' }))
    await waitFor(() => {
      expect(within(panel).getByRole('button', { name: 'Zed Mining' })).toBeInTheDocument()
    })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('P on the active row opens call prep, like its Prep button', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByRole('button', { name: 'Prep a call to ABC Logistics' })
    await user.keyboard('j')
    fireEvent.keyDown(document.body, { key: 'p' })
    const panel = await screen.findByRole('dialog', { name: 'Jason Reeds' })
    expect(within(panel).getByRole('region', { name: 'Quick look' })).toBeInTheDocument()
  })

  it('"Prep a call" in the company dialog closes it and opens the prep panel', async () => {
    mockApi()
    const { user } = renderCompanies()
    await user.click(await screen.findByRole('button', { name: 'ABC Logistics' }))
    const company = await screen.findByRole('dialog', { name: 'ABC Logistics' })
    const prep = within(company).getByRole('button', { name: 'Prep a call' })
    await waitFor(() => {
      expect(prep).toBeEnabled()
    })
    await user.click(prep)
    expect(await screen.findByRole('dialog', { name: 'Jason Reeds' })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'ABC Logistics' })).toBeNull()
    })
    expect(new URLSearchParams(screen.getByLabelText('Address').textContent).get('company')).toBe(
      null,
    )
  })

  it('"If they say" shows only the pushbacks, and a press shows its answer', async () => {
    mockApi()
    const { user } = renderCompanies()
    await screen.findByText('ABC Logistics')
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const card = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const pushback = await within(card).findByRole('button', { name: `"We're not ready yet."` })
    expect(pushback).toHaveAttribute('aria-expanded', 'false')
    expect(within(card).queryByText('Fair enough.')).toBeNull()
    await user.click(pushback)
    expect(pushback).toHaveAttribute('aria-expanded', 'true')
    expect(within(card).getByText('Fair enough.')).toBeInTheDocument()
  })
})

describe('on a phone', () => {
  it('lists the companies as cards, and a tap opens the panel with "Prep a call" at the bottom', async () => {
    asPhone()
    mockApi()
    const { user } = renderCompanies()
    const list = await screen.findByRole('list', { name: 'Companies' })
    expect(screen.queryByRole('table', { name: 'Companies' })).not.toBeInTheDocument()
    const card = within(list).getByRole('button', { name: 'ABC Logistics' })
    expect(card).toHaveAccessibleDescription(/Open deal/)
    expect(within(card).getByText('Next lease end')).toBeInTheDocument()
    expect(within(card).getByText('Owner: Levi')).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: 'Zed Mining' })).toHaveTextContent('No owner')
    expect(screen.getByText('1 to 2 of 2')).toBeInTheDocument()

    await user.click(card)
    const panel = await screen.findByRole('dialog', { name: 'ABC Logistics' })
    expect(new URLSearchParams(screen.getByLabelText('Address').textContent).get('company')).toBe(
      '101',
    )
    expect(within(panel).getByRole('button', { name: 'Close' })).toBeInTheDocument()
    const prepButtons = within(panel).getAllByRole('button', { name: 'Prep a call' })
    expect(prepButtons).toHaveLength(1)
    await waitFor(() => {
      expect(within(panel).getByRole('button', { name: 'Prep a call' })).toBeEnabled()
    })
  })

  it('puts the filters behind one Filters button that says how many are in use', async () => {
    asPhone()
    mockApi()
    const { user } = renderCompanies('?city=Perth')
    await screen.findByRole('list', { name: 'Companies' })
    expect(screen.queryByRole('combobox', { name: 'City' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Filters, 1 in use' }))
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(sheet).getByRole('combobox', { name: 'City' })).toHaveTextContent('Perth')
    expect(within(sheet).getByRole('combobox', { name: 'Deal' })).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Show 2 companies' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    })
  })

  it('gives the prep card one big Call button, with the copy buttons under it', async () => {
    asPhone()
    mockApi({ prepStatus: 409 })
    const { user } = renderCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    const call = await within(modal).findByRole('link', { name: 'Call +61 8 9000 1234' })
    expect(call).toHaveAttribute('href', 'tel:+61890001234')
    expect(within(modal).getByRole('button', { name: 'Copy number' })).toBeInTheDocument()
    expect(within(modal).getByRole('button', { name: 'Copy script' })).toBeInTheDocument()
  })
})

describe('V over call prep (PLAN-V23 T4-1)', () => {
  afterEach(() => {
    act(() => {
      closeVoiceBar()
    })
  })

  it('the panel names its company and lets V through; Esc with the bar open shuts the bar, not the panel', async () => {
    mockApi()
    const { user } = renderCompanies()
    const table = await screen.findByRole('table', { name: 'Companies' })
    await user.click(
      await within(table).findByRole('button', { name: 'Prep a call to ABC Logistics' }),
    )
    const panel = await screen.findByRole('dialog', { name: 'Jason Reeds' })
    expect(panel).toHaveAttribute('data-voice-company', '101')
    // V's rule: call prep doesn't hold the keys the way another dialog does.
    expect(somethingElseOpen()).toBe(false)
    act(() => {
      openVoiceBar()
    })
    await user.keyboard('{Escape}')
    expect(isVoiceBarOpen()).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Jason Reeds' })).toBeInTheDocument()
    // With the bar shut, Esc shuts the panel, as before.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Jason Reeds' })).toBeNull()
    })
  })

  it('on a phone the panel holds the page, so V stays out', async () => {
    asPhone()
    mockApi({ prepStatus: 409 })
    const { user } = renderCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    await user.type(await openPrep(user), 'jas')
    await user.click(await screen.findByRole('option', { name: /Jason Reeds/ }))
    const modal = await screen.findByRole('dialog', { name: /Jason Reeds/ })
    expect(modal).not.toHaveAttribute('data-voice-company')
    expect(somethingElseOpen()).toBe(true)
  })
})
