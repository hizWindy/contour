/**
 * Finance as a module (PLAN-V35 T2-3 and T2-4): last in the menu, My claims open to anyone signed
 * in, Claims to approve behind its tick, its addresses, its Home card, the "New claim" quick
 * action, its Ctrl+K entry, its status line and its prefetches. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Suspense } from 'react'
import { createMemoryRouter, matchRoutes, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { itemTitleWords } from '@/apps/assistant/today/words'
import { Command, CommandList } from '@/components/ui/command'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { routes } from '@/router'
import { visibleModules, visiblePages } from '@/shell/visible-modules'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import {
  CLAIM_ID,
  FORM,
  PAT,
  SECOND_ID,
  THIRD_ID,
  approverPage,
  claim,
  myPage,
  sentBack,
  signedIn,
  toApprove,
} from './fixtures'
import { FinanceHomeCard } from './home-card'
import { NewClaimAction } from './home-action'
import { FinanceCommands } from './links'
import { FINANCE_MODULE } from './module'
import { prefetchApprove, prefetchFinanceHome, prefetchMyClaims } from './prefetch'
import FinanceSummary from './summary'

const LAZY = 5000
const MINE = '/api/v1/finance/claims'
const TO_APPROVE = '/api/v1/finance/approver/claims'
const FORM_PATH = '/api/v1/finance/claims/form'

const STAFF = signedIn('staff')
const APPROVER = signedIn('admin', ['finance.approve'], PAT)
const OFF: SignIn = { state: 'off' }

function asked(calls: Call[], path: string): string[] {
  return calls.filter((call) => call.path === path).map((call) => call.search)
}

function withSignIn(signIn: SignIn) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return queryClient
}

/** The server's answer to "who is signed in", for the whole app. */
function me(signIn: SignIn) {
  if (signIn.state !== 'signed_in') return { auth_required: false, user: null, session: null }
  return {
    auth_required: true,
    user: signIn.user,
    session: null,
    platform_admin_name: 'Al Sample',
    open_apps: ['finance'],
  }
}

describe('Finance in the website', () => {
  it('is the last project, with My claims open and Claims to approve behind its tick', () => {
    expect(MODULES.at(-1)).toBe(FINANCE_MODULE)
    expect(HOME_ORDER.at(-1)).toBe(FINANCE_MODULE)
    expect(PHONE_ORDER).toContain(FINANCE_MODULE)
    expect(FINANCE_MODULE.app).toBe('finance')
    expect(FINANCE_MODULE.name).toBe('Finance')
    expect(
      FINANCE_MODULE.pages.map((page) => [page.to, page.label, page.open === true, page.features]),
    ).toEqual([
      ['/finance/claims', 'My claims', true, undefined],
      ['/finance/approve', 'Claims to approve', false, ['finance.approve']],
    ])
  })

  it('shows each person the pages they may open', () => {
    const pagesFor = (signIn: SignIn): string[] =>
      visibleModules(signIn).includes(FINANCE_MODULE)
        ? visiblePages(signIn, FINANCE_MODULE.pages, FINANCE_MODULE.app).map((page) => page.label)
        : []

    expect(pagesFor(STAFF)).toEqual(['My claims'])
    expect(pagesFor(signedIn('viewer'))).toEqual(['My claims'])
    expect(pagesFor(signedIn('viewer', ['finance.approve']))).toEqual([
      'My claims',
      'Claims to approve',
    ])
    expect(pagesFor(APPROVER)).toEqual(['My claims', 'Claims to approve'])
    // A backend that doesn't run Finance names no open page: a person with no tick sees none.
    expect(pagesFor(signedIn('staff', [], PAT, []))).toEqual([])
  })

  it('has an address for each page, and its own address opens My claims', () => {
    for (const path of ['/finance', '/finance/claims', '/finance/approve']) {
      const matched = matchRoutes(routes, path)
      expect(matched?.at(-1)?.pathname.replace(/\/$/, '')).toBe(path)
    }
    expect(FINANCE_MODULE.phoneActions).toEqual([
      expect.objectContaining({ id: 'new-claim', label: 'New claim', to: '/finance/claims?new=1' }),
    ])
  })

  it(
    'opens My claims at /finance, and keeps the approver’s page from someone with no tick',
    async () => {
      mockApi({
        '/api/v1/auth/me': me(STAFF),
        [MINE]: myPage([claim()]),
        [FORM_PATH]: FORM,
        [TO_APPROVE]: approverPage([toApprove()]),
      })
      const router = createMemoryRouter(routes, { initialEntries: ['/finance'] })
      renderWithProviders(<RouterProvider router={router} />, { withRouter: false })

      expect(
        await screen.findByRole('heading', { name: 'My claims', level: 1 }, { timeout: LAZY }),
      ).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/finance/claims')
      expect(await screen.findByRole('link', { name: 'Taxi to the Northwind site' })).toBeVisible()
      const menu = screen.getByRole('navigation', { name: 'Main menu' })
      expect(within(menu).getByRole('link', { name: 'My claims' })).toBeInTheDocument()
      expect(within(menu).queryByRole('link', { name: 'Claims to approve' })).toBeNull()

      await router.navigate('/finance/approve')
      expect(await screen.findByText('Not open to you', {}, { timeout: LAZY })).toBeInTheDocument()
    },
    LAZY * 3,
  )
})

describe("Finance's card on Home", () => {
  function openCard(signIn: SignIn, answers: Record<string, unknown>) {
    const calls = mockApi(answers)
    const view = renderWithProviders(<FinanceHomeCard />, { queryClient: withSignIn(signIn) })
    return { ...view, calls }
  }

  it('lists my newest three claims, each with its step and a link to it', async () => {
    const { calls } = openCard(STAFF, {
      [MINE]: myPage([
        claim(),
        sentBack({ id: SECOND_ID, what_for: 'Paint samples', amount: '620.00' }),
        claim({ id: THIRD_ID, what_for: 'Site lunch', status: 'paid', status_word: 'Paid' }),
        claim({ id: 'aaaaaaaa-0000-4000-8000-000000000009', what_for: 'Parking' }),
      ]),
      [TO_APPROVE]: approverPage([toApprove()], { total: 4 }),
    })

    const card = within(await screen.findByRole('region', { name: 'Finance' }))
    const first = await card.findByRole('link', { name: /Taxi to the Northwind site/ })
    expect(first).toHaveAttribute('href', `/finance/claims?claim=${CLAIM_ID}`)
    expect(first).toHaveTextContent('Sent · A$84.50')
    expect(card.getByRole('link', { name: /Paint samples/ })).toHaveTextContent(
      'Sent back · A$620.00',
    )
    expect(card.getByRole('link', { name: /Site lunch/ })).toHaveTextContent('Paid')
    expect(card.queryByRole('link', { name: /Parking/ })).not.toBeInTheDocument()
    expect(card.getByRole('link', { name: 'Open My claims' })).toHaveAttribute(
      'href',
      '/finance/claims',
    )
    // No tick: no line about approving, and the approver's list is never asked for.
    expect(document.querySelector('[data-slot="home-claims-to-approve"]')).toBeNull()
    expect(asked(calls, TO_APPROVE)).toEqual([])
    // My claims' own first page, so the page opens with its list.
    expect(asked(calls, MINE)).toEqual(['?limit=25&offset=0'])
  })

  it('tells an approver how many claims wait, without their own, with a link to that list', async () => {
    // 34 claims are Sent, and one of them is the approver's own: 33 wait for them, as on Today.
    openCard(APPROVER, {
      [MINE]: myPage([]),
      [TO_APPROVE]: approverPage([toApprove()], { total: 34, to_approve: 33 }),
    })

    const card = within(await screen.findByRole('region', { name: 'Finance' }))
    const line = await card.findByRole('link', { name: '33 claims wait for an approver' })
    expect(line).toHaveAttribute('href', '/finance/approve?status=sent')
    expect(await card.findByText('No claims yet.')).toBeInTheDocument()
  })

  it('draws no approver line when no claim waits', async () => {
    // The only Sent claim is the approver's own: nothing waits for them.
    openCard(APPROVER, {
      [MINE]: myPage([claim()]),
      [TO_APPROVE]: approverPage([], { total: 1, to_approve: 0 }),
    })

    const card = within(await screen.findByRole('region', { name: 'Finance' }))
    await card.findByRole('link', { name: /Taxi to the Northwind site/ })
    expect(document.querySelector('[data-slot="home-claims-to-approve"]')).toBeNull()
  })

  it('says claims need an account where sign-in is off, and asks nothing', async () => {
    const { calls } = openCard(OFF, { [MINE]: myPage([claim()]) })

    const card = within(await screen.findByRole('region', { name: 'Finance' }))
    expect(await card.findByText('Claims need an account.')).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("says so quietly when my claims can't be loaded", async () => {
    openCard(STAFF, {
      [MINE]: () => Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 }),
    })

    const card = within(await screen.findByRole('region', { name: 'Finance' }))
    expect(await card.findByText("Your claims couldn't be loaded.")).toBeInTheDocument()
  })
})

describe('Finance around the app', () => {
  it('has "New claim" among the quick actions, opening the form', () => {
    renderWithProviders(<NewClaimAction />)

    expect(screen.getByRole('link', { name: 'New claim' })).toHaveAttribute(
      'href',
      '/finance/claims?new=1',
    )
  })

  it('adds "New claim" to Ctrl+K for someone signed in, and not where sign-in is off', async () => {
    const go = vi.fn()
    const menu = (signIn: SignIn) =>
      renderWithProviders(
        <Command>
          <CommandList>
            <FinanceCommands go={go} run={vi.fn()} />
          </CommandList>
        </Command>,
        { queryClient: withSignIn(signIn) },
      )

    const first = menu(STAFF)
    await first.user.click(screen.getByRole('option', { name: 'New claim' }))
    expect(go).toHaveBeenCalledWith('/finance/claims?new=1')
    first.unmount()

    menu(OFF)
    expect(screen.queryByRole('option', { name: 'New claim' })).not.toBeInTheDocument()
  })

  it('says on the phone Home what waits for me, and for an approver what waits to approve', async () => {
    const calls = mockApi({
      [MINE]: myPage([sentBack()], 1),
      [TO_APPROVE]: approverPage([toApprove()], { total: 4, to_approve: 3 }),
    })
    const staff = renderWithProviders(
      <Suspense>
        <FinanceSummary />
      </Suspense>,
      { queryClient: withSignIn(STAFF) },
    )

    expect(await screen.findByText('1 claim')).toBeInTheDocument()
    expect(staff.container).toHaveTextContent('1 claim sent back to you')
    expect(asked(calls, MINE)).toEqual(['?status=sent_back&limit=1&offset=0'])
    expect(asked(calls, TO_APPROVE)).toEqual([])
    staff.unmount()

    const approver = renderWithProviders(<FinanceSummary />, { queryClient: withSignIn(APPROVER) })
    await waitFor(() => {
      expect(approver.container).toHaveTextContent('1 claim sent back to you')
    })
    expect(asked(calls, TO_APPROVE)).toEqual(['?status=sent&limit=1&offset=0'])
    approver.unmount()

    const before = calls.length
    const off = renderWithProviders(<FinanceSummary />, { queryClient: withSignIn(OFF) })
    expect(off.container).not.toHaveTextContent('claim')
    expect(calls).toHaveLength(before)
  })

  it("counts the claims to approve on the phone Home without the approver's own", async () => {
    mockApi({
      [MINE]: myPage([], 0),
      // 4 claims are Sent, and one of them is the approver's own.
      [TO_APPROVE]: approverPage([toApprove()], { total: 4, to_approve: 3 }),
    })
    const { container } = renderWithProviders(<FinanceSummary />, {
      queryClient: withSignIn(APPROVER),
    })

    await waitFor(() => {
      expect(container).toHaveTextContent('3 claims to approve')
    })
  })

  it("says the number of Finance's items once on Today and Home, for one and for many", () => {
    // What the server sends (`apps/finance/today.py`), through the words Today and Home's "Needs
    // you today" draw an item with: a count above 1 goes in front of the title.
    expect(itemTitleWords('claims to approve', 32)).toBe('32 claims to approve')
    expect(itemTitleWords('1 claim to approve', null)).toBe('1 claim to approve')
    expect(itemTitleWords('Claim sent back: fix it', null)).toBe('Claim sent back: fix it')
    // The card statement says its own number, so it sends no count.
    expect(itemTitleWords('Card statement: 37 lines to code, due Mon', null)).toBe(
      'Card statement: 37 lines to code, due Mon',
    )
  })

  it('reads a page ahead only for someone who may open it', async () => {
    const calls = mockApi({
      [MINE]: myPage([]),
      [FORM_PATH]: FORM,
      [TO_APPROVE]: approverPage([]),
    })
    const search = new URLSearchParams('status=sent&age=8%2B')
    const args = (signIn: SignIn) => ({
      client: withSignIn(signIn),
      params: {},
      search,
    })

    prefetchMyClaims(args(OFF))
    prefetchApprove(args(OFF))
    prefetchApprove(args(STAFF))
    prefetchFinanceHome(withSignIn(OFF))
    await Promise.resolve()
    expect(calls).toHaveLength(0)

    prefetchMyClaims(args(STAFF))
    prefetchApprove(args(APPROVER))
    await waitFor(() => {
      expect(calls).toHaveLength(3)
    })
    // The same request as each page makes at that address.
    expect(asked(calls, MINE)).toEqual(['?status=sent&limit=25&offset=0'])
    expect(asked(calls, FORM_PATH)).toHaveLength(1)
    expect(new URLSearchParams(asked(calls, TO_APPROVE)[0]).get('age')).toBe('8+')

    prefetchFinanceHome(withSignIn(APPROVER))
    await waitFor(() => {
      expect(calls).toHaveLength(5)
    })
    expect(asked(calls, TO_APPROVE).at(-1)).toBe('?status=sent&limit=1&offset=0')
  })
})
