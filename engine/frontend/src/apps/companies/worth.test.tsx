/**
 * Companies' "Worth a call" (PLAN-V29 T4-2, choice 27) against a fake server, at a laptop's width
 * (1440px) and a phone's (390px): only with the Research tick, `worth_a_call=true` with the other
 * filters and the sort chosen, kept in the address, counted with the filters in use, cleared with
 * them, an old link without the tick asking the plain list, and the empty list pointing to My
 * accounts. Then what is asked ahead while the page's code downloads: the same list, used once.
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CompanyRow } from '@/api/types'
import { meAnswer, signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { routes } from '@/router'
import { prefetchPage } from '@/shell/prefetch'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import CompaniesPage from './index'

const LIST = '/api/v1/companies'
const WITH_RESEARCH: Feature[] = ['companies.companies', 'companies.research']
const WITHOUT_RESEARCH: Feature[] = ['companies.companies']
const HINT = 'Only your HubSpot companies picked for a call this month.'

function row(changes: Partial<CompanyRow> = {}): CompanyRow {
  return {
    key: '9001',
    name: 'Northwind',
    domain: 'northwind.example.com',
    city: 'Melbourne',
    industry: 'Logistics and Supply Chain',
    staff: 120,
    owner: 'Jo Sample',
    last_talk: '2026-10-20',
    next_lease_end: '2027-06-30',
    deal: 'none',
    source: 'hubspot',
    lead_result: null,
    lead_score: null,
    ...changes,
  }
}

const ROWS = [row(), row({ key: '9002', name: 'Sample Logistics Pty Ltd', city: 'Perth' })]

function Address() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
}

/** The Companies page, signed in with these ticks; the list answers `rows` to every request. */
function openCompanies(
  search = '',
  { features = WITH_RESEARCH, rows = ROWS }: { features?: Feature[]; rows?: CompanyRow[] } = {},
) {
  const me: SignIn = signedInAs('staff', features)
  const calls = mockApi({
    '/api/v1/auth/me': meAnswer('staff', features),
    [LIST]: { total: rows.length, items: rows, leads_shown: false },
    [`${LIST}/facets`]: { cities: [], owners: [], leads_shown: false },
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path="/companies" element={<CompaniesPage />} />
        <Route path="/research" element={<p>The Research page</p>} />
      </Routes>
      <Address />
    </>,
    { route: `/companies${search}`, queryClient },
  )
  return { calls, ...view }
}

function lists(calls: Call[]): URLSearchParams[] {
  return calls
    .filter((call) => call.path === LIST && call.method === 'GET')
    .map((call) => new URLSearchParams(call.search))
}

function addressParams(): URLSearchParams {
  const text = screen.getByRole('status', { name: 'Address' }).textContent
  return new URLSearchParams(text.split('?')[1] ?? '')
}

describe('on a laptop (1440px)', () => {
  it('shows "Worth a call" with the Research tick: it asks for my picked companies, in the sort chosen', async () => {
    asLaptop()
    const { calls, user } = openCompanies('?sort=name')
    await screen.findByText('Northwind')

    const chip = screen.getByRole('button', { name: 'Worth a call' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(chip).toHaveAttribute('aria-description', HINT)
    await user.click(chip)

    await waitFor(() => {
      const last = lists(calls).at(-1)
      expect(last?.get('worth_a_call')).toBe('true')
      expect(last?.get('sort')).toBe('name')
      expect(last?.get('order')).toBe('asc')
    })
    expect(screen.getByRole('button', { name: 'Worth a call' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(addressParams().get('worth_a_call')).toBe('1')
    expect(addressParams().get('sort')).toBe('name')
    // It counts as a filter in use, so the count says "match" and "Clear filters" takes it off.
    expect(screen.getByText('2 companies match')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => {
      expect(addressParams().get('worth_a_call')).toBeNull()
    })
    expect(lists(calls).at(-1)?.get('worth_a_call')).toBeNull()
  })

  it('a link with it asks for it at once, with the other filters', async () => {
    asLaptop()
    const { calls } = openCompanies('?worth_a_call=1&deal=open')
    await screen.findByText('Northwind')
    const first = lists(calls)[0]
    expect(first?.get('worth_a_call')).toBe('true')
    expect(first?.get('deal')).toBe('open')
    expect(screen.getByRole('button', { name: 'Worth a call' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('without the Research tick: no chip, and an old link asks the plain list', async () => {
    asLaptop()
    const { calls } = openCompanies('?worth_a_call=1', { features: WITHOUT_RESEARCH })
    await screen.findByText('Northwind')
    expect(screen.queryByRole('button', { name: 'Worth a call' })).toBeNull()
    expect(lists(calls).length).toBeGreaterThan(0)
    expect(lists(calls).some((query) => query.has('worth_a_call'))).toBe(false)
    expect(screen.getByText('2 companies')).toBeInTheDocument()
  })

  it('none picked: says so, and points to My accounts, which says why', async () => {
    asLaptop()
    const { user } = openCompanies('?worth_a_call=1', { rows: [] })
    expect(
      await screen.findByRole('heading', {
        name: 'None of your companies is picked to call this month.',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('My accounts in Research says why.')).toBeInTheDocument()
    const open = screen.getByRole('link', { name: 'Open My accounts' })
    expect(open).toHaveAttribute('href', '/research?view=accounts')
    await user.click(open)
    expect(await screen.findByText('The Research page')).toBeInTheDocument()
  })

  it('with another filter too, the empty list says the filters may be why', async () => {
    asLaptop()
    openCompanies('?worth_a_call=1&city=Perth', { rows: [] })
    expect(
      await screen.findByRole('heading', { name: 'No companies match these filters.' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open My accounts' })).toBeNull()
  })
})

describe('on a phone (390px)', () => {
  it('puts "Worth a call" in the Filters sheet with its hint, and counts it in use', async () => {
    asPhone()
    const { calls, user } = openCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    // Not on the page itself: in the sheet, with the other filters.
    expect(screen.queryByRole('button', { name: 'Worth a call' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(sheet).getByText(HINT)).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Worth a call' }))
    await waitFor(() => {
      expect(lists(calls).at(-1)?.get('worth_a_call')).toBe('true')
    })
    expect(within(sheet).getByRole('button', { name: 'Worth a call' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(within(sheet).getByRole('button', { name: 'Show 2 companies' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Filters, 1 in use' })).toBeInTheDocument()
    expect(addressParams().get('worth_a_call')).toBe('1')
  })

  it('without the Research tick, the sheet has no "Worth a call"', async () => {
    asPhone()
    const { calls, user } = openCompanies('?worth_a_call=1', { features: WITHOUT_RESEARCH })
    await screen.findByRole('list', { name: 'Companies' })
    // An old link: the filter isn't counted, or asked for.
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(sheet).queryByRole('button', { name: 'Worth a call' })).toBeNull()
    expect(within(sheet).queryByText(HINT)).toBeNull()
    expect(lists(calls).some((query) => query.has('worth_a_call'))).toBe(false)
  })

  it('none picked: the cards’ place says so, and points to My accounts', async () => {
    asPhone()
    openCompanies('?worth_a_call=1', { rows: [] })
    expect(
      await screen.findByRole('heading', {
        name: 'None of your companies is picked to call this month.',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open My accounts' })).toHaveAttribute(
      'href',
      '/research?view=accounts',
    )
  })
})

/** Counts every request by its address and never answers, so a request stays "in flight". */
function stalledBackend(): Map<string, number> {
  const calls = new Map<string, number>()
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      const key = `${url.pathname.replace('/api/v1', '')}${url.search}`
      calls.set(key, (calls.get(key) ?? 0) + 1)
      return new Promise<Response>(() => undefined)
    }),
  )
  return calls
}

describe('asked ahead, while the page’s code downloads', () => {
  it('asks for "Worth a call" with the Research tick, and the page uses that request', async () => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), signedInAs('staff', WITH_RESEARCH))
    prefetchPage(routes, { pathname: '/companies', search: '?worth_a_call=1&sort=name' }, client)
    const early = [...calls.keys()]
    expect(early).toContain('/companies?sort=name&order=asc&limit=50&offset=0&worth_a_call=true')

    renderWithProviders(
      <Routes>
        <Route path="/companies" element={<CompaniesPage />} />
      </Routes>,
      { route: '/companies?worth_a_call=1&sort=name', queryClient: client },
    )
    await waitFor(() => {
      for (const key of early) {
        expect(calls.get(key), key).toBe(1)
      }
    })
  })

  it('leaves it out without the Research tick, as the page does', () => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), signedInAs('staff', WITHOUT_RESEARCH))
    prefetchPage(routes, { pathname: '/companies', search: '?worth_a_call=1' }, client)
    const lists = [...calls.keys()].filter((key) => key.startsWith('/companies?'))
    expect(lists).toEqual(['/companies?sort=last_activity&order=desc&limit=50&offset=0'])
  })
})
