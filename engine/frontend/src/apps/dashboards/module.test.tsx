/**
 * Reporting as a module (PLAN-V30 T3-1, choices 2 and 18; named Reporting and moved under Home by
 * PLAN-V31 T3-1, choices 22 to 24), in the whole app against a fake server: right after Home in the
 * menu, at a laptop's width (1440px) and a phone's (390px); after Home in Ctrl+K, which still finds
 * it by "dashboard"; the old `/dashboards` addresses sending people on with their query and hash;
 * its card on Home; and nothing of it (no menu item, no page, no command) for someone with none of
 * its three ticks. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, matchRoutes, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { DASHBOARD_FEATURES, type Feature } from '@/auth/can'
import { MODULES, PLANNED } from '@/modules'
import { routes } from '@/router'
import { visibleModules } from '@/shell/visible-modules'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { asked, dashboardServer, meAs } from './fake-server'
import { BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { REPORTING } from './module'
import { BUILT_MODULES, isBuilt, openingOf } from './params'
import { STRATEGY_MODULE } from './strategy-fixtures'
import { VIEWS } from './views'

const LAZY = 5000
const GREETING = /^Good (morning|afternoon|evening)/

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return {
    ...renderWithProviders(<RouterProvider router={router} />, { withRouter: false }),
    router,
  }
}

function signedIn(role: 'admin' | 'staff' | 'viewer', features: Feature[]): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: [],
      features,
    },
  }
}

const names = (signIn: SignIn): string[] => visibleModules(signIn).map((module) => module.name)

/** The main menu: on a phone, the sheet the Menu at the bottom opens (PLAN-V33 T5-4). */
async function menuOf(user: ReturnType<typeof renderAt>['user']): Promise<HTMLElement> {
  if (window.matchMedia('(max-width: 639px)').matches) {
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    return screen.findByRole('dialog', { name: 'Menu' })
  }
  return screen.getByRole('navigation', { name: 'Main menu' })
}

describe('Reporting in the website', () => {
  it('is the first project, one page, drawn under Home, behind its three ticks', () => {
    expect(MODULES[0]).toBe(REPORTING)
    expect(REPORTING.aboveHome).not.toBe(true)
    expect(REPORTING.app).toBe('dashboards')
    expect(REPORTING.name).toBe('Reporting')
    expect(REPORTING.pages.map((page) => [page.to, page.label, page.features])).toEqual([
      ['/reporting', 'Reporting', DASHBOARD_FEATURES],
    ])
    // Ctrl+K still finds it by its old name (choice 22).
    expect(REPORTING.pages[0]?.keywords).toEqual(
      expect.arrayContaining(['dashboard', 'dashboards']),
    )
    // It left the projects still to be developed, at the address it had there.
    expect(PLANNED.map((project) => project.id)).not.toContain('dashboards')
  })

  it('shows to anyone with one of its ticks, and to no one else', () => {
    expect(names(signedIn('staff', ['companies.companies']))).not.toContain('Reporting')
    expect(names(signedIn('staff', ['dashboards.bd']))).toContain('Reporting')
    expect(names(signedIn('viewer', ['dashboards.sales']))).toContain('Reporting')
    expect(names(signedIn('staff', ['dashboards.overview']))).toContain('Reporting')
    expect(names(signedIn('admin', []))).toContain('Reporting')
    expect(names({ state: 'off' })).toContain('Reporting')
    // No project shows by the old name.
    expect(names(signedIn('admin', []))).not.toContain('Dashboards')
  })

  it('opens the one that opens first, and each module at its own address', () => {
    expect(matchRoutes(routes, '/reporting')?.at(-1)?.route.index).toBe(true)
    expect(matchRoutes(routes, '/reporting/bd')?.at(-1)?.route.path).toBe(':module')
    // The old addresses are routes of their own, which send people on.
    expect(matchRoutes(routes, '/dashboards')?.at(-1)?.route.path).toBe('dashboards')
    expect(matchRoutes(routes, '/dashboards/bd')?.at(-1)?.route.path).toBe('dashboards/:module')
  })

  it('has a page for each module it calls built, in the switcher’s order, and asks for no other', () => {
    expect(Object.keys(VIEWS)).toEqual([...BUILT_MODULES])
    expect(BUILT_MODULES).toEqual([
      'overview',
      'bd',
      'sales',
      'claims',
      'card_coding',
      'ops',
      'strategy',
    ])
    // The first three offer Whole team and Just me, so their loading shape keeps the switch's
    // room. Claims is for the whole team only (PLAN-V35 T2-5), and so are Card coding (T3-5), Ops
    // (T4-4) and the Strategy meeting (PLAN-V38 T7-1): no switch, and no room for one.
    expect(Object.values(VIEWS).map((view) => view.scoped)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ])
    expect(VIEWS.claims?.cards(undefined)).toBe(4)
    expect(VIEWS.claims?.charts).toBe(true)
    // While it is counted, the Overview has a card for each other dashboard listed, and no charts.
    const list = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])
    expect(VIEWS.overview?.cards(list)).toBe(2)
    expect(VIEWS.overview?.charts).toBe(false)
    expect(VIEWS.sales?.cards(list)).toBe(4)
    // Card coding's report came with PLAN-V35 T3-5: four cards and its charts, the whole team only.
    expect(isBuilt('card_coding')).toBe(true)
    expect(VIEWS.card_coding?.cards(undefined)).toBe(4)
    expect(VIEWS.card_coding?.charts).toBe(true)
    expect(VIEWS.card_coding?.scoped).toBe(false)
    // A key this website has no page for is never built.
    expect(isBuilt('sample_report')).toBe(false)
  })

  it('opens on one it has built when the server’s first is a module it hasn’t built yet', () => {
    expect(
      openingOf({ opens: 'sample_report', modules: [{ key: 'sample_report' }, { key: 'bd' }] }),
    ).toBe('bd')
    expect(openingOf({ opens: 'sales', modules: [{ key: 'overview' }, { key: 'sales' }] })).toBe(
      'sales',
    )
    expect(openingOf({ opens: null, modules: [{ key: 'sample_report' }] })).toBeNull()
  })
})

describe('the old addresses (PLAN-V31 choice 23)', () => {
  it('sends /dashboards/bd?scope=me on to /reporting/bd?scope=me, with the rest of the address', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([OVERVIEW_MODULE, BD_MODULE]) })
    const { router } = renderAt('/dashboards/bd?scope=me&from=email#numbers')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reporting/bd')
    })
    expect(router.state.location.search).toBe('?scope=me&from=email')
    expect(router.state.location.hash).toBe('#numbers')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reporting' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    // The old address is replaced in the history, so Back doesn't bounce.
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('sends /dashboards on to /reporting, which opens the one that opens first', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { router } = renderAt('/dashboards?scope=me')
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/reporting/bd')
      },
      { timeout: LAZY },
    )
    expect(router.state.location.search).toBe('?scope=me')
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the menu on %s', (_, width) => {
  it('reads Home first, then Reporting, as a plain link', async () => {
    width()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const menu = await menuOf(user)
    const links = within(menu)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
    expect(links.slice(0, 2)).toEqual(['/', '/reporting'])
    expect(within(menu).queryByRole('group', { name: 'Reporting' })).toBeNull()
    expect(within(menu).queryByRole('link', { name: 'Dashboards' })).toBeNull()
  })

  it('marks Reporting on a module’s own page', async () => {
    width()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user } = renderAt('/reporting/bd')
    await screen.findByRole('heading', { level: 1, name: 'BD pipeline' }, { timeout: LAZY })
    const menu = await menuOf(user)
    expect(within(menu).getByRole('link', { name: 'Reporting' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(menu).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })
})

describe('Ctrl+K', () => {
  it('lists Home before Reporting while nothing is typed', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await user.keyboard('{Control>}k{/Control}')
    await screen.findByPlaceholderText('Type a page or an action')
    const options = screen.getAllByRole('option').map((option) => option.textContent)
    expect(options.indexOf('Home')).toBe(0)
    expect(options.indexOf('Reporting')).toBe(1)
    expect(options).not.toContain('Dashboards')
  })

  it.each(['dashboard', 'dashboards', 'kpi'])('finds Reporting by "%s"', async (word) => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user, router } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByPlaceholderText('Type a page or an action')
    await user.type(input, word)
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Reporting')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reporting/bd')
    })
  })
})

describe('someone with none of the three ticks', () => {
  const STAFF = meAs('staff', ['companies.companies', 'companies.call_logs'])

  it('sees no Reporting in the menu, on Home or in Ctrl+K', async () => {
    asLaptop()
    dashboardServer({ me: STAFF, list: listOf([BD_MODULE]) })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const menu = screen.getByRole('navigation', { name: 'Main menu' })
    expect(within(menu).queryByRole('link', { name: 'Reporting' })).toBeNull()
    expect(within(menu).getAllByRole('link')[0]).toHaveAttribute('href', '/')
    expect(screen.queryByRole('region', { name: 'Reporting' })).toBeNull()
    await user.keyboard('{Control>}k{/Control}')
    await screen.findByPlaceholderText('Type a page or an action')
    expect(screen.queryByRole('option', { name: 'Reporting' })).toBeNull()
  })

  it('is told the page isn’t open to them, and nothing is asked of the server', async () => {
    asLaptop()
    const server = dashboardServer({ me: STAFF, list: listOf([BD_MODULE]) })
    renderAt('/reporting/bd')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Not open to you' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("You don't have access to Reporting. Ask Al Sample to turn it on."),
    ).toBeInTheDocument()
    // The API keeps its paths (choice 23).
    expect(server.sent.filter((one) => one.path.startsWith('/dashboards'))).toEqual([])
    expect(asked(server, 'GET', '/dashboards/bd')).toEqual([])
  })
})

describe('Home (PLAN-V31 T3-2, choice 25)', () => {
  async function reportingCard() {
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const page = document.getElementById('page') as HTMLElement
    return within(page).findByRole('region', { name: 'Reporting' }, { timeout: LAZY })
  }

  /** Each line's link, once the lines are in: where it goes and what it says. */
  async function linesOf(card: HTMLElement): Promise<[string | null, string][]> {
    const lines = await within(card).findAllByRole('listitem', {}, { timeout: LAZY })
    return lines.map((line) => {
      const link = within(line).getByRole('link')
      return [link.getAttribute('href'), link.textContent]
    })
  }

  it('has a slim Reporting card: a line for each module with its headline and status, each opening it', async () => {
    asLaptop()
    dashboardServer({
      me: meAs('admin', []),
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
    })
    renderAt('/')
    const card = await reportingCard()
    expect(within(card).getByRole('link', { name: 'Open Reporting' })).toHaveAttribute(
      'href',
      '/reporting',
    )
    // The server's order, whole team, each with its headline number, what that counts, and its
    // status in its word (and its icon).
    expect(await linesOf(card)).toEqual([
      ['/reporting/overview', 'Overview, First meetings booked: 3, On track'],
      ['/reporting/bd', 'BD pipeline, First meetings booked: 3, Behind'],
      ['/reporting/sales', 'Sales pipeline, Won this quarter: A$900K, Watch'],
    ])
    expect(within(card).getAllByRole('listitem')[1]?.querySelector('svg')).not.toBeNull()
  })

  it('shows the Strategy meeting’s line with this quarter’s total, to someone with its tick', async () => {
    asLaptop()
    dashboardServer({
      me: meAs('staff', ['dashboards.strategy']),
      list: listOf([STRATEGY_MODULE]),
    })
    renderAt('/')
    const card = await reportingCard()
    // PLAN-V38 T7-1: the report's headline is this quarter's total of the key projects.
    expect(await linesOf(card)).toEqual([
      ['/reporting/strategy', 'Strategy meeting, This quarter, BD and CR: A$3.3M, Needs you'],
    ])
  })

  it('shows no number on a line whose headline couldn’t be counted just now', async () => {
    asLaptop()
    dashboardServer({
      me: meAs('admin', []),
      list: listOf([
        { ...BD_MODULE, headline_name: null, headline_value: null },
        { ...SALES_MODULE, status: null, status_word: null },
      ]),
    })
    renderAt('/')
    const card = await reportingCard()
    expect(await linesOf(card)).toEqual([
      ['/reporting/bd', 'BD pipeline, Behind'],
      ['/reporting/sales', 'Sales pipeline, Won this quarter: A$900K'],
    ])
  })

  it('shows only the modules the person may see, and asks for the whole team’s list', async () => {
    asLaptop()
    // The server lists only a person's own; a list with more still shows only theirs.
    const server = dashboardServer({
      me: meAs('staff', ['dashboards.bd', 'companies.companies']),
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
    })
    renderAt('/')
    const card = await reportingCard()
    expect(await linesOf(card)).toEqual([
      ['/reporting/bd', 'BD pipeline, First meetings booked: 3, Behind'],
    ])
    expect(asked(server, 'GET', '/dashboards').map((one) => one.search)).toEqual(['?scope=team'])
    // Home asks for no module's numbers: only the tab does.
    expect(asked(server, 'GET', '/dashboards/bd')).toEqual([])
  })

  it('keeps a line’s room for each module the person may open while the list comes', async () => {
    asLaptop()
    dashboardServer({
      me: meAs('staff', ['dashboards.bd', 'dashboards.sales']),
      list: listOf([BD_MODULE, SALES_MODULE]),
    })
    const fake = globalThis.fetch
    vi.stubGlobal('fetch', (request: Request) =>
      new URL(request.url).pathname === '/api/v1/dashboards'
        ? new Promise<Response>(() => undefined)
        : fake(request),
    )
    renderAt('/')
    const card = await reportingCard()
    const room = within(card).getByRole('status')
    expect(room).toHaveTextContent('Loading how each report stands.')
    expect(room.querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(2)
    expect(within(card).queryByRole('list')).toBeNull()
  })

  it('comes after the Lead Finder’s and Companies’ cards', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    renderAt('/')
    const card = await reportingCard()
    const page = document.getElementById('page') as HTMLElement
    const lead = within(page).getByRole('region', { name: 'Lead Finder' })
    const companies = within(page).getByRole('region', { name: 'Companies' })
    const follows = (a: Element, b: Element): boolean =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(lead, companies)).toBe(true)
    expect(follows(companies, card)).toBe(true)
  })
})
