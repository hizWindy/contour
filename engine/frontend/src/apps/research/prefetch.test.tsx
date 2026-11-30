/**
 * Research's pages use what is started for them while their code downloads (PLAN-V7 C1, PLAN-V29
 * T3-3), as the Lead Finder's do (`apps/lead-finder/prefetch.test.tsx`, which covers Home and so
 * Research's Home card too): each early request is made once, and the page uses every one of them.
 * My accounts (T4-2) asks its own list, and only it: the Reports tab isn't open. Then: nothing is
 * started for someone without the Research tick.
 */
import { waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { routes } from '@/router'
import { prefetchPage } from '@/shell/prefetch'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { REPORT_ID, signedInAs } from './test-reports'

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

interface PageCase {
  name: string
  address: string
  pattern: string
  page: () => Promise<{ default: ComponentType }>
  /** Who is signed in. Left out: sign-in is off. */
  me?: SignIn
}

const STAFF = signedInAs('staff', ['companies.companies', 'companies.research'])

const PAGES: PageCase[] = [
  { name: 'Research', address: '/research', pattern: '/research', page: () => import('./index') },
  {
    name: 'Research with whose, a search and a page',
    address: '/research?who=mine&q=northwind&page=2',
    pattern: '/research',
    page: () => import('./index'),
    me: STAFF,
  },
  {
    name: 'Research with a company in the box: the box asks as it draws',
    address: '/research?company=Northwind',
    pattern: '/research',
    page: () => import('./index'),
  },
  {
    name: 'My accounts',
    address: '/research?view=accounts',
    pattern: '/research',
    page: () => import('./index'),
    me: STAFF,
  },
  {
    name: 'My accounts for another month, on its second page',
    address: '/research?view=accounts&month=2026-10&page=2',
    pattern: '/research',
    page: () => import('./index'),
    me: STAFF,
  },
  {
    name: 'A report',
    address: `/research/${REPORT_ID}`,
    pattern: '/research/:reportId',
    page: () => import('./report'),
  },
]

describe('a Research page uses what is started for it while its code downloads', () => {
  it.each(PAGES)('$name', async ({ address, pattern, page, me = { state: 'off' } }) => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), me)
    const Page = (await page()).default
    const [pathname = '/', search = ''] = address.split(/(?=\?)/)

    prefetchPage(routes, { pathname, search }, client)
    const early = [...calls.keys()]
    expect(early.length).toBeGreaterThan(0)

    renderWithProviders(
      <Routes>
        <Route path={pattern} element={<Page />} />
      </Routes>,
      { route: address, queryClient: client },
    )

    await waitFor(() => {
      for (const key of early) {
        expect(calls.get(key), key).toBe(1)
      }
    })
    for (const query of client.getQueryCache().getAll()) {
      if (query.queryKey[0] === 'auth') continue
      expect(query.getObserversCount(), JSON.stringify(query.queryKey)).toBeGreaterThan(0)
    }
  })

  it('asks the list for the address as the page reads it', () => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), STAFF)
    prefetchPage(routes, { pathname: '/research', search: '?who=team&q=north&page=3' }, client)
    expect([...calls.keys()]).toEqual([
      '/companies/research/reports?who=team&q=north&limit=25&offset=50',
    ])
  })

  it('asks My accounts’ list, not the reports, when the address opens My accounts', () => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), STAFF)
    prefetchPage(routes, { pathname: '/research', search: '?view=accounts&month=2026-10' }, client)
    expect([...calls.keys()]).toEqual(['/companies/accounts/picks?limit=50&offset=0&month=2026-10'])
  })

  it('starts nothing for someone without the Research tick', () => {
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), signedInAs('staff', ['companies.companies']))
    prefetchPage(routes, { pathname: '/research', search: '' }, client)
    prefetchPage(routes, { pathname: '/research', search: '?view=accounts' }, client)
    prefetchPage(routes, { pathname: `/research/${REPORT_ID}`, search: '' }, client)
    expect([...calls.keys()]).toEqual([])
  })
})
