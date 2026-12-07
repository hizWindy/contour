/**
 * Admin's Search log points to Leads that worked (PLAN-V35 T5-6, choice 37): one line that names
 * what the Lead Finder should look for more, with a link to Reporting's BD pipeline. Only with the
 * BD pipeline tick, and quiet when it can't be read. Made-up names only.
 */
import { screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { meAs } from '@/apps/dashboards/fake-server'
import { LEADS_NOT_ENOUGH, LEADS_READY } from '@/apps/dashboards/helper-fixtures'
import type { Feature } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import AdminSearchesTab from './searches'

const LOG = '/api/v1/searches'
const LEADS = '/api/v1/dashboards/bd/leads-worked'
const NO_SEARCHES = { total: 0, items: [] }

function signedIn(role: 'admin' | 'staff', features: Feature[]): SignIn {
  return { state: 'signed_in', user: meAs(role, features).user }
}

/** The Search log, with who is signed in already known, as it is on the real page. */
function open(signIn: SignIn | null, answers: Record<string, unknown>) {
  const queryClient = createTestQueryClient()
  if (signIn) queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const calls = mockApi({ [LOG]: NO_SEARCHES, ...answers })
  const result = renderWithProviders(
    <Routes>
      <Route path="/admin/searches" element={<AdminSearchesTab />} />
      <Route path="/reporting/bd" element={<h1>BD pipeline</h1>} />
    </Routes>,
    { route: '/admin/searches', queryClient },
  )
  return { ...result, calls }
}

function line(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="leads-worked-link"]')
}

async function logShown() {
  expect(await screen.findByText('No requests yet.')).toBeInTheDocument()
}

describe("Admin, Search log: Leads that worked's line", () => {
  it('names what to look for more, and links to the BD pipeline', async () => {
    const { user } = open(signedIn('admin', []), { [LEADS]: LEADS_READY })
    await waitFor(() => {
      expect(line()).toHaveTextContent(
        'Leads that worked says to look for more of: Fast growth and Web search.',
      )
    })
    const link = screen.getByRole('link', { name: 'Open BD pipeline' })
    expect(link).toHaveAttribute('href', '/reporting/bd')
    await user.click(link)
    expect(await screen.findByRole('heading', { name: 'BD pipeline' })).toBeInTheDocument()
  })

  it('shows for a person with the BD pipeline tick', async () => {
    open(signedIn('staff', ['dashboards.bd']), { [LEADS]: LEADS_READY })
    await waitFor(() => {
      expect(line()).toBeInTheDocument()
    })
  })

  it('says when there is not enough data yet, and still links there', async () => {
    open(signedIn('admin', []), { [LEADS]: LEADS_NOT_ENOUGH })
    await waitFor(() => {
      expect(line()).toHaveTextContent('Leads that worked: Not enough data yet.')
    })
    expect(screen.getByRole('link', { name: 'Open BD pipeline' })).toBeInTheDocument()
  })

  it('is not asked for, and not shown, without the BD pipeline tick', async () => {
    const { calls } = open(signedIn('staff', ['lead_finder.results']), { [LEADS]: LEADS_READY })
    await logShown()
    expect(line()).toBeNull()
    expect(calls.filter((call) => call.path === LEADS)).toEqual([])
  })

  it('asks for nothing when who is signed in is not known', async () => {
    const { calls } = open(null, { [LEADS]: LEADS_READY })
    await logShown()
    expect(line()).toBeNull()
    expect(calls.map((call) => call.path)).toEqual([LOG])
  })

  it('stays quiet when it cannot be read: the log is still the page', async () => {
    const { calls } = open(signedIn('admin', []), {})
    await logShown()
    await waitFor(() => {
      expect(calls.some((call) => call.path === LEADS)).toBe(true)
    })
    expect(line()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says nothing when it is ready but nothing stands out', async () => {
    const { calls } = open(signedIn('admin', []), { [LEADS]: { ...LEADS_READY, look_for: [] } })
    await logShown()
    await waitFor(() => {
      expect(calls.some((call) => call.path === LEADS)).toBe(true)
    })
    expect(line()).toBeNull()
  })

  it('only reads', async () => {
    const { calls } = open(signedIn('admin', []), { [LEADS]: LEADS_READY })
    await waitFor(() => {
      expect(line()).toBeInTheDocument()
    })
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })
})
