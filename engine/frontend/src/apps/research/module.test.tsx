/**
 * Research as a module (PLAN-V29 T3-3), in the whole app against a fake server: the menu order
 * ("Decided in chat", 5) at a laptop's width (1440px) and a phone's (390px), who sees Research
 * (its own tick, never another Companies tick), its card on Home, Ctrl+K, its page leaving the
 * projects still to be developed, the Settings group of its two settings, and Home's prefetch
 * asking ahead for each project a signed-in person sees (the `router.tsx` fix).
 * Made-up names only: Northwind, Jo Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { GROUPS, groupOf } from '@/apps/lead-finder/admin/settings-groups'
import type { Feature } from '@/auth/can'
import { MODULES, PLANNED } from '@/modules'
import { routes } from '@/router'
import { prefetchPage } from '@/shell/prefetch'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone, asWidth } from '@/test/screen'
import { RESEARCH } from './module'
import { meAnswer, REPORT_ID, reportPage, reportRow, signedInAs, SIGN_IN_OFF } from './test-reports'

const LAZY = 5000
const GREETING = /^Good (morning|afternoon|evening)/
const EVERY_TICK: Feature[] = [
  'lead_finder.start_run',
  'lead_finder.results',
  'lead_finder.rules',
  'lead_finder.send_to_hubspot',
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.call_prep',
  'companies.research',
  'companies.deals',
]

/** The fake server: who is signed in, and a page of reports. Everything else answers 404. */
function stubBackend(me: unknown, reports = reportPage([reportRow()])): string[] {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      requests.push(`${request.method} ${url.pathname}${url.search}`)
      if (url.pathname === '/api/v1/auth/me') return Promise.resolve(Response.json(me))
      if (url.pathname === '/api/v1/companies/research/reports') {
        return Promise.resolve(Response.json(reports))
      }
      return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
    }),
  )
  return requests
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return {
    ...renderWithProviders(<RouterProvider router={router} />, { withRouter: false }),
    router,
  }
}

function mainMenu() {
  return within(screen.getByRole('navigation', { name: 'Main menu' }))
}

/** The menu's links, in order: Home and the one-page projects, then the groups' pages. */
function menuLinks(menu: HTMLElement): string[] {
  return within(menu)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '')
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the menu on %s', (_, width) => {
  it('reads Home, Reporting, Companies, Research, Deals, Calendar, the Assistant, then the Lead Finder', async () => {
    width()
    stubBackend(meAnswer('admin', EVERY_TICK))
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })

    // On a phone the menu is a sheet from the Menu at the bottom (PLAN-V33 T5-4).
    const onPhone = window.matchMedia('(max-width: 639px)').matches
    if (onPhone) {
      await user.click(screen.getByRole('button', { name: 'Menu' }))
    }
    const box = onPhone
      ? await screen.findByRole('dialog', { name: 'Menu' })
      : screen.getByRole('navigation', { name: 'Main menu' })
    const links = menuLinks(box)
    // PLAN-V31 choice 24: Home first, then Reporting (PLAN-V30 had Dashboards above Home). The
    // projects with one page come first, as plain links, so Calendar (PLAN-V35 T6-9) and Ops
    // (T4-3) sit with them, above the Assistant's group (`menu-list.ts`).
    expect(links.slice(0, 8)).toEqual([
      '/',
      '/reporting',
      '/companies',
      '/research',
      '/deals',
      '/calendar',
      '/ops/jobs',
      '/assistant',
    ])
    expect(links.indexOf('/assistant/call-logs')).toBeLessThan(links.indexOf('/start'))
    // One page, so a plain link, with the project's colour on its icon, and no group of its own.
    const menu = within(box)
    expect(menu.queryByRole('group', { name: 'Research' })).toBeNull()
    expect(menu.getByRole('link', { name: 'Research' }).querySelector('svg')).toHaveClass(
      'text-companies',
    )
  })
})

describe('who sees Research', () => {
  it('shows it to a Staff member with the Research tick, without the Lead Finder', async () => {
    asLaptop()
    stubBackend(meAnswer('staff', ['companies.companies', 'companies.research']))
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    expect(mainMenu().getByRole('link', { name: 'Research' })).toHaveAttribute('href', '/research')
    expect(
      await screen.findByRole('region', { name: 'Research' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(mainMenu().queryByRole('group', { name: 'Lead Finder' })).toBeNull()
  })

  it('leaves it out for someone with other Companies ticks only, and asks for no report', async () => {
    asLaptop()
    const requests = stubBackend(
      meAnswer('staff', ['companies.companies', 'companies.call_prep', 'companies.meetings']),
    )
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await screen.findByRole('region', { name: 'Companies' }, { timeout: LAZY })
    expect(mainMenu().queryByRole('link', { name: 'Research' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Research' })).toBeNull()
    expect(requests.some((request) => request.includes('/companies/research'))).toBe(false)
  })

  it('is no longer a project still to be developed', () => {
    expect(PLANNED.map((project) => project.id)).not.toContain('research')
    expect(MODULES).toContain(RESEARCH)
    expect(RESEARCH.app).toBe('companies')
    expect(RESEARCH.pages.map((page) => page.features)).toEqual([['companies.research']])
  })
})

// Home's cards show from 640px up. On a phone, Research is a row of Home's "Your work" with its
// status line instead (PLAN-V33 T5-2), checked in `shell/phone-home.test.tsx`.
describe.each([
  ['a laptop (1440px)', asLaptop],
  [
    'a tablet (768px)',
    () => {
      asWidth(768)
    },
  ],
])("Home's Research card on %s", (_, width) => {
  it('lists the newest reports, each a link to its own page', async () => {
    width()
    stubBackend(
      SIGN_IN_OFF,
      reportPage([
        reportRow(),
        reportRow({
          id: '7b2f0c1e-aaaa-bbbb-cccc-000000000001',
          company: 'Sample Freight',
          tier: 'C',
        }),
        reportRow({
          id: '7b2f0c1e-aaaa-bbbb-cccc-000000000002',
          company: 'Sample Health',
          status: 'running',
        }),
        reportRow({ id: '7b2f0c1e-aaaa-bbbb-cccc-000000000003', company: 'Sample Energy' }),
      ]),
    )
    renderAt('/')
    const card = within(await screen.findByRole('region', { name: 'Research' }, { timeout: LAZY }))
    const newest = within(await card.findByRole('region', { name: 'Newest reports' }))
    const links = newest.getAllByRole('link')
    // The three newest, as the server sends them.
    expect(links.map((link) => link.querySelector('span')?.textContent)).toEqual([
      'Northwind',
      'Sample Freight',
      'Sample Health',
    ])
    expect(links[0]).toHaveAttribute('href', `/research/${REPORT_ID}`)
    expect(links[0]).toHaveTextContent('Tier B · 3 days ago')
    expect(links[2]).toHaveTextContent('Researching')
    expect(card.getByRole('link', { name: 'Open Research' })).toHaveAttribute('href', '/research')
  })

  it('opens Research with the name typed in its box', async () => {
    width()
    stubBackend(SIGN_IN_OFF)
    const { user, router } = renderAt('/')
    const card = within(await screen.findByRole('region', { name: 'Research' }, { timeout: LAZY }))
    await user.type(card.getByRole('searchbox', { name: 'Research a company' }), 'Northwind{Enter}')
    await waitFor(() => {
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/research?company=Northwind',
      )
    })
  })

  it('says there is nothing yet in the serif voice', async () => {
    width()
    stubBackend(SIGN_IN_OFF, reportPage([]))
    renderAt('/')
    const card = within(await screen.findByRole('region', { name: 'Research' }, { timeout: LAZY }))
    expect(await card.findByText('No reports yet.')).toHaveClass('font-serif')
  })
})

describe('Ctrl+K', () => {
  it('finds Research by its words, and opens it', async () => {
    asLaptop()
    stubBackend(SIGN_IN_OFF)
    const { user, router } = renderAt('/start')
    await screen.findByRole('heading', { level: 1, name: 'Start a run' }, { timeout: LAZY })
    await user.keyboard('{Control>}k{/Control}')
    await user.type(await screen.findByPlaceholderText('Type a page or an action'), 'reports')
    await user.click(await screen.findByRole('option', { name: 'Research' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/research')
    })
  })
})

describe("Home's prefetch (the router.tsx fix)", () => {
  /** What Home asks for ahead, for this person, while its code downloads. */
  function homeAsksFor(me: SignIn): string[] {
    const requests = stubBackend({})
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), me)
    prefetchPage(routes, { pathname: '/', search: '' }, client)
    return requests
  }

  it('asks ahead for each project a signed-in person sees, the Lead Finder too', () => {
    const asked = homeAsksFor(signedInAs('staff', ['lead_finder.results', 'companies.research']))
    // The Lead Finder's lead counts and best leads: they were never asked ahead when signed in.
    expect(
      asked.some((request) => request.startsWith('GET /api/v1/lead-finder/leads/facets')),
    ).toBe(true)
    expect(asked).toContain('GET /api/v1/companies/research/reports?who=all&limit=25&offset=0')
  })

  it('asks nothing of a project the person doesn’t see', () => {
    const asked = homeAsksFor(signedInAs('staff', ['companies.companies']))
    expect(asked.some((request) => request.includes('/companies/research'))).toBe(false)
    expect(asked.some((request) => request.includes('/lead-finder/'))).toBe(false)
    expect(asked.some((request) => request.startsWith('GET /api/v1/companies?'))).toBe(true)
  })
})

describe('Settings', () => {
  it('puts how long a report opens at once, and the research style, under Research', () => {
    expect(groupOf('research_reuse_days')).toBe('research')
    expect(groupOf('assistant_research_style')).toBe('research')
    expect(GROUPS.map((group) => group.label)).toEqual([
      'Money',
      'Claude',
      'AI tasks', // PLAN-V31 T1-5
      'AI helpers', // PLAN-V35 T5-1
      'Runs',
      'Why now',
      'Call prep',
      'Research',
      'Sources',
      'Call notes',
      'Deals', // PLAN-V29 T5-5
      'Strategy meeting', // PLAN-V38 T1-3
      'Reporting targets', // PLAN-V30 choice 5, named so by PLAN-V31 T3-1
      'Calendar', // PLAN-V35 T6-2
      'Ops', // PLAN-V35 T4-4
      'Finance', // PLAN-V35 T2-5
    ])
  })

  it('puts the monthly scan’s limit under Money, and how many it keeps and checks under Research', () => {
    expect(groupOf('account_scan_cap_usd')).toBe('money')
    expect(groupOf('account_picks_per_owner')).toBe('research')
    expect(groupOf('account_news_per_owner')).toBe('research')
  })
})
