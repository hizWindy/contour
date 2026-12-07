/**
 * The Reporting pages use what is started for them while their code downloads (PLAN-V7 C1, as the
 * other projects' pages do): one request for the list and one for each dashboard, each made once,
 * and every one used by the page. A module this website hasn't built is never asked for, and
 * nothing is asked for someone without a dashboard's tick. An old `/dashboards` address starts what
 * its new `/reporting` address asks for (PLAN-V31 T3-1). Only reads.
 */
import { waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { routes } from '@/router'
import { prefetchPage } from '@/shell/prefetch'
import { SAMPLE_USER } from '@/test/fake-auth'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'

/** Counts every request by its method and address, and never answers, so each stays in flight. */
function stalledBackend(): Map<string, number> {
  const calls = new Map<string, number>()
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      const key = `${request.method} ${url.pathname.replace('/api/v1', '')}${url.search}`
      calls.set(key, (calls.get(key) ?? 0) + 1)
      return new Promise<Response>(() => undefined)
    }),
  )
  return calls
}

/** Ask your numbers' list (PLAN-V35 T5-5): asked for with every report, for its button. */
const ASK = 'GET /dashboards/ask'

interface PageCase {
  name: string
  address: string
  pattern: string
  page: () => Promise<{ default: ComponentType }>
  /** What the click asks for first. */
  asks: string[]
}

const PAGES: PageCase[] = [
  {
    name: 'Reporting: the list, to open the one that opens first',
    address: '/reporting',
    pattern: '/reporting',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=team'],
  },
  {
    name: 'BD pipeline: the list and the dashboard, side by side',
    address: '/reporting/bd',
    pattern: '/reporting/:module',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=team', 'GET /dashboards/bd?scope=team', ASK],
  },
  {
    name: 'BD pipeline, Just me',
    address: '/reporting/bd?scope=me',
    pattern: '/reporting/:module',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=me', 'GET /dashboards/bd?scope=me', ASK],
  },
  {
    name: 'Sales pipeline',
    address: '/reporting/sales',
    pattern: '/reporting/:module',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=team', 'GET /dashboards/sales?scope=team', ASK],
  },
  {
    name: 'Overview, Just me',
    address: '/reporting/overview?scope=me',
    pattern: '/reporting/:module',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=me', 'GET /dashboards/overview?scope=me', ASK],
  },
  {
    name: 'A module not built yet: the list only',
    address: '/reporting/sample_report',
    pattern: '/reporting/:module',
    page: () => import('./index'),
    asks: ['GET /dashboards?scope=team', ASK],
  },
]

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])(
  'the Reporting pages use what is started for them while their code downloads, on %s',
  (_width, size) => {
    it.each(PAGES)('$name', async ({ address, pattern, page, asks }) => {
      size()
      const calls = stalledBackend()
      const client = createTestQueryClient()
      // Who is signed in is known before a page draws (the sign-in guard). Here: sign-in is off.
      client.setQueryData(queryKeys.auth.me(), { state: 'off' })
      const Page = (await page()).default
      const [pathname = '/', search = ''] = address.split(/(?=\?)/)

      // The click: the navigation starts, and the early requests go out once their file is in.
      prefetchPage(routes, { pathname, search }, client)
      await waitFor(() => {
        expect([...calls.keys()].sort()).toEqual([...asks].sort())
      })

      // The code has arrived and the page draws.
      renderWithProviders(
        <Routes>
          <Route path={pattern} element={<Page />} />
        </Routes>,
        { route: address, queryClient: client },
      )

      // Every early request was joined by the page, so each was made once, not twice...
      await waitFor(() => {
        for (const key of asks) {
          expect(calls.get(key), key).toBe(1)
        }
      })
      // ...and the page uses all of them: nothing was started for nothing.
      for (const query of client.getQueryCache().getAll()) {
        if (query.queryKey[0] === 'auth') continue
        expect(query.getObserversCount(), JSON.stringify(query.queryKey)).toBeGreaterThan(0)
      }
      // Only reads, and nothing more than was asked for first.
      expect([...calls.keys()].sort()).toEqual([...asks].sort())
    })

    it('asks for nothing for someone without a dashboard tick', async () => {
      size()
      const calls = stalledBackend()
      const client = createTestQueryClient()
      const staff: SignIn = {
        state: 'signed_in',
        user: {
          ...SAMPLE_USER,
          role: 'staff',
          apps: ['companies'],
          features: ['companies.companies', 'companies.deals'],
        },
      }
      client.setQueryData(queryKeys.auth.me(), staff)
      await import('./prefetch')
      prefetchPage(routes, { pathname: '/reporting', search: '' }, client)
      prefetchPage(routes, { pathname: '/reporting/bd', search: '' }, client)
      prefetchPage(routes, { pathname: '/dashboards/bd', search: '' }, client)
      await vi.dynamicImportSettled()
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
      expect([...calls.keys()]).toEqual([])
    })
  },
)

// PLAN-V31 T3-1: a bookmark or link to the tab's old address starts the same requests as the new
// one, on its way there.
describe('the old addresses', () => {
  it.each([
    ['/dashboards', '', ['GET /dashboards?scope=team']],
    [
      '/dashboards/bd',
      '?scope=me',
      ['GET /dashboards?scope=me', 'GET /dashboards/bd?scope=me', ASK],
    ],
  ])('%s%s starts what its new address asks for', async (pathname, search, asks) => {
    asLaptop()
    const calls = stalledBackend()
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), { state: 'off' })
    prefetchPage(routes, { pathname, search }, client)
    await waitFor(() => {
      expect([...calls.keys()].sort()).toEqual([...asks].sort())
    })
  })
})
