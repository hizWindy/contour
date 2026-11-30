/**
 * The Deals pages use what is started for them while their code downloads (PLAN-V7 C1, as the
 * other projects' pages do): the same requests, each made once, and every one used. The prefetch
 * loads its own small file first, so it starts a moment after the click. It only reads: a deal's
 * page never starts its paid review here (PLAN-V29 choice 33).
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
    name: "Deals: the picker, and Me's first page",
    address: '/deals',
    pattern: '/deals',
    page: () => import('./index'),
    asks: ['GET /companies/deals/owners', 'GET /companies/deals?owner=me&limit=50&offset=0'],
  },
  {
    name: 'Deals with an owner, a rating, words and a page',
    address: '/deals?owner=everyone&rating=red&q=north&page=2',
    pattern: '/deals',
    page: () => import('./index'),
    asks: [
      'GET /companies/deals/owners',
      'GET /companies/deals?owner=everyone&limit=50&offset=50&rating=red&q=north',
    ],
  },
  {
    name: 'A deal, in the list it was opened from',
    address: '/deals/501?owner=everyone&rating=red',
    pattern: '/deals/:dealId',
    page: () => import('./deal-page'),
    asks: ['GET /companies/deals/501?owner=everyone&rating=red'],
  },
]

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])(
  'the Deals pages use what is started for them while their code downloads, on %s',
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
      // Only reads.
      expect([...calls.keys()].filter((key) => !key.startsWith('GET '))).toEqual([])
    })

    it('asks for nothing for someone without the Deals tick', async () => {
      size()
      const calls = stalledBackend()
      const client = createTestQueryClient()
      const staff: SignIn = {
        state: 'signed_in',
        user: {
          ...SAMPLE_USER,
          role: 'staff',
          apps: ['companies'],
          features: ['companies.companies'],
        },
      }
      client.setQueryData(queryKeys.auth.me(), staff)
      await import('./prefetch')
      prefetchPage(routes, { pathname: '/deals', search: '' }, client)
      prefetchPage(routes, { pathname: '/deals/501', search: '' }, client)
      await vi.dynamicImportSettled()
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
      expect([...calls.keys()]).toEqual([])
    })
  },
)
