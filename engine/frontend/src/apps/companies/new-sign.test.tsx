/**
 * Companies' "New sign" (PLAN-V36 choice 9) against a fake server, at a laptop's width (1440px) and
 * a phone's (390px): the mark by the name of a HubSpot company with fresh news the Lead Finder kept
 * when it left the company out, the news in its words for a screen reader, and the chip that asks
 * for `new_sign=true`, kept in the address, counted with the filters in use and cleared with them.
 * Then the empty list says how a company gets one. Made-up names only: Northwind, ABC Logistics.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CompanyRow } from '@/api/types'
import { meAnswer, signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import CompaniesPage from './index'

const LIST = '/api/v1/companies'
const FEATURES: Feature[] = ['companies.companies']
const HINT = 'Fresh news on a HubSpot company the Lead Finder left out. The company shows the news.'
const NEWS = 'Northwind doubled its Perth team.'

function row(changes: Partial<CompanyRow> = {}): CompanyRow {
  return {
    key: '9001',
    name: 'Northwind',
    domain: 'northwind.example.com',
    city: 'Perth',
    industry: 'Logistics and Supply Chain',
    staff: 120,
    owner: 'Jo Sample',
    last_talk: '2022-03-01',
    next_lease_end: null,
    deal: 'none',
    source: 'hubspot',
    lead_result: null,
    lead_score: null,
    new_sign: { text: NEWS, url: 'https://news.example/northwind', date: '2026-12-05' },
    ...changes,
  }
}

const ROWS = [row(), row({ key: '9002', name: 'ABC Logistics', new_sign: null })]

function Address() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
}

function openCompanies(search = '', rows: CompanyRow[] = ROWS) {
  const me: SignIn = signedInAs('staff', FEATURES)
  const calls = mockApi({
    '/api/v1/auth/me': meAnswer('staff', FEATURES),
    [LIST]: { total: rows.length, items: rows, leads_shown: false },
    [`${LIST}/facets`]: { cities: [], owners: [], leads_shown: false },
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path="/companies" element={<CompaniesPage />} />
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

function marks(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-slot="new-sign"]')]
}

describe('on a laptop (1440px)', () => {
  it('marks the company with a new sign by its name, with the news for a screen reader', async () => {
    asLaptop()
    const { container } = openCompanies()
    await screen.findByText('ABC Logistics')
    const [mark, ...others] = marks(container)
    expect(others).toEqual([])
    expect(mark).toHaveTextContent(`New sign: ${NEWS} (5 Dec 2026)`)
    expect(mark?.closest('tr')).toHaveTextContent('Northwind')
  })

  it('the chip asks for the companies with a new sign, and Clear filters takes it off', async () => {
    asLaptop()
    const { calls, user } = openCompanies('?sort=name')
    await screen.findByText('ABC Logistics')

    const chip = screen.getByRole('button', { name: 'New sign' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(chip).toHaveAttribute('aria-description', HINT)
    await user.click(chip)

    await waitFor(() => {
      const last = lists(calls).at(-1)
      expect(last?.get('new_sign')).toBe('true')
      expect(last?.get('sort')).toBe('name')
    })
    expect(addressParams().get('new_sign')).toBe('1')
    expect(screen.getByText('2 companies match')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => {
      expect(addressParams().get('new_sign')).toBeNull()
    })
    expect(lists(calls).at(-1)?.get('new_sign')).toBeNull()
  })

  it('a link with it asks for it at once', async () => {
    asLaptop()
    const { calls } = openCompanies('?new_sign=1&deal=none')
    await screen.findByText('ABC Logistics')
    const first = lists(calls)[0]
    expect(first?.get('new_sign')).toBe('true')
    expect(first?.get('deal')).toBe('none')
    expect(screen.getByRole('button', { name: 'New sign' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('none yet: the empty list says how a company gets one', async () => {
    asLaptop()
    openCompanies('?new_sign=1', [])
    expect(
      await screen.findByRole('heading', { name: 'No company has a new sign.' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'A company gets one when the Lead Finder finds fresh news on it and leaves it out, because it is already in HubSpot.',
      ),
    ).toBeInTheDocument()
  })
})

describe('on a phone (390px)', () => {
  it('shows the mark on the card, and the chip in the Filters sheet with its hint', async () => {
    asPhone()
    const { calls, container, user } = openCompanies()
    await screen.findByRole('list', { name: 'Companies' })
    const [mark] = marks(container)
    expect(mark?.closest('li')).toHaveTextContent('Northwind')
    expect(screen.queryByRole('button', { name: 'New sign' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    expect(within(sheet).getByText(HINT)).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'New sign' }))
    await waitFor(() => {
      expect(lists(calls).at(-1)?.get('new_sign')).toBe('true')
    })
    await user.click(within(sheet).getByRole('button', { name: 'Show 2 companies' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Filters, 1 in use' })).toBeInTheDocument()
  })
})
