/**
 * Dashboards as a module (PLAN-V30 T3-1, choices 2 and 18), in the whole app against a fake server:
 * first in the menu, above Home, at a laptop's width (1440px) and a phone's (390px); first in
 * Ctrl+K while nothing is typed; its card on Home; and nothing of it (no menu item, no page, no
 * command) for someone with none of its three ticks. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, matchRoutes, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { DASHBOARD_FEATURES, type Feature } from '@/auth/can'
import { MODULES, PLANNED } from '@/modules'
import { routes } from '@/router'
import { visibleModules } from '@/shell/visible-modules'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { asked, dashboardServer, meAs } from './fake-server'
import { BD_MODULE, listOf, OVERVIEW_MODULE, SALES_MODULE } from './fixtures'
import { DASHBOARDS } from './module'
import { BUILT_MODULES, isBuilt, openingOf } from './params'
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

/** The main menu: on a phone, the panel the top bar's button slides in. */
async function menuOf(user: ReturnType<typeof renderAt>['user']): Promise<HTMLElement> {
  if (window.matchMedia('(max-width: 639px)').matches) {
    await user.click(screen.getByRole('button', { name: 'Show or hide the menu' }))
    return waitFor(() => {
      const panel = document.querySelector<HTMLElement>('[data-mobile=true]')
      expect(panel).not.toBeNull()
      return panel as HTMLElement
    })
  }
  return screen.getByRole('navigation', { name: 'Main menu' })
}

describe('Dashboards in the website', () => {
  it('is the first project, one page, drawn above Home, behind its three ticks', () => {
    expect(MODULES[0]).toBe(DASHBOARDS)
    expect(DASHBOARDS.aboveHome).toBe(true)
    expect(DASHBOARDS.app).toBe('dashboards')
    expect(DASHBOARDS.pages.map((page) => [page.to, page.label, page.features])).toEqual([
      ['/dashboards', 'Dashboards', DASHBOARD_FEATURES],
    ])
    // It left the projects still to be developed, at the address it had there.
    expect(PLANNED.map((project) => project.id)).not.toContain('dashboards')
  })

  it('shows to anyone with one of its ticks, and to no one else', () => {
    expect(names(signedIn('staff', ['companies.companies']))).not.toContain('Dashboards')
    expect(names(signedIn('staff', ['dashboards.bd']))).toContain('Dashboards')
    expect(names(signedIn('viewer', ['dashboards.sales']))).toContain('Dashboards')
    expect(names(signedIn('staff', ['dashboards.overview']))).toContain('Dashboards')
    expect(names(signedIn('admin', []))).toContain('Dashboards')
    expect(names({ state: 'off' })).toContain('Dashboards')
  })

  it('opens the one that opens first, and each module at its own address', () => {
    expect(matchRoutes(routes, '/dashboards')?.at(-1)?.route.index).toBe(true)
    expect(matchRoutes(routes, '/dashboards/bd')?.at(-1)?.route.path).toBe(':module')
  })

  it('has a page for each module it calls built, in the switcher’s order, and asks for no other', () => {
    expect(Object.keys(VIEWS)).toEqual([...BUILT_MODULES])
    expect(BUILT_MODULES).toEqual(['overview', 'bd', 'sales'])
    // Each offers Whole team and Just me, so its loading shape keeps the switch's room.
    expect(Object.values(VIEWS).map((view) => view.scoped)).toEqual([true, true, true])
    // While it is counted, the Overview has a card for each other dashboard listed, and no charts.
    const list = listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE])
    expect(VIEWS.overview?.cards(list)).toBe(2)
    expect(VIEWS.overview?.charts).toBe(false)
    expect(VIEWS.sales?.cards(list)).toBe(4)
    expect(isBuilt('claims')).toBe(false)
  })

  it('opens on one it has built when the server’s first is a module it hasn’t built yet', () => {
    expect(openingOf({ opens: 'claims', modules: [{ key: 'claims' }, { key: 'bd' }] })).toBe('bd')
    expect(openingOf({ opens: 'sales', modules: [{ key: 'overview' }, { key: 'sales' }] })).toBe(
      'sales',
    )
    expect(openingOf({ opens: null, modules: [{ key: 'claims' }] })).toBeNull()
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the menu on %s', (_, width) => {
  it('reads Dashboards first, above Home, as a plain link', async () => {
    width()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const menu = await menuOf(user)
    const links = within(menu)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
    expect(links.slice(0, 2)).toEqual(['/dashboards', '/'])
    expect(within(menu).queryByRole('group', { name: 'Dashboards' })).toBeNull()
  })

  it('marks Dashboards on a module’s own page', async () => {
    width()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user } = renderAt('/dashboards/bd')
    await screen.findByRole('heading', { level: 1, name: 'BD pipeline' }, { timeout: LAZY })
    const menu = await menuOf(user)
    expect(within(menu).getByRole('link', { name: 'Dashboards' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(menu).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })
})

describe('Ctrl+K', () => {
  it('lists Dashboards before Home while nothing is typed, and finds it by its words', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    const { user, router } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByPlaceholderText('Type a page or an action')
    const options = screen.getAllByRole('option').map((option) => option.textContent)
    expect(options.indexOf('Dashboards')).toBeGreaterThanOrEqual(0)
    expect(options.indexOf('Dashboards')).toBeLessThan(options.indexOf('Home'))
    await user.type(input, 'kpi')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/dashboards/bd')
    })
  })
})

describe('someone with none of the three ticks', () => {
  const STAFF = meAs('staff', ['companies.companies', 'companies.call_logs'])

  it('sees no Dashboards in the menu, on Home or in Ctrl+K', async () => {
    asLaptop()
    dashboardServer({ me: STAFF, list: listOf([BD_MODULE]) })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const menu = screen.getByRole('navigation', { name: 'Main menu' })
    expect(within(menu).queryByRole('link', { name: 'Dashboards' })).toBeNull()
    expect(within(menu).getAllByRole('link')[0]).toHaveAttribute('href', '/')
    expect(screen.queryByRole('region', { name: 'Dashboards' })).toBeNull()
    await user.keyboard('{Control>}k{/Control}')
    await screen.findByPlaceholderText('Type a page or an action')
    expect(screen.queryByRole('option', { name: 'Dashboards' })).toBeNull()
  })

  it('is told the page isn’t open to them, and nothing is asked of the server', async () => {
    asLaptop()
    const server = dashboardServer({ me: STAFF, list: listOf([BD_MODULE]) })
    renderAt('/dashboards/bd')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Not open to you' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("You don't have access to Dashboards. Ask Al Sample to turn it on."),
    ).toBeInTheDocument()
    expect(server.sent.filter((one) => one.path.startsWith('/dashboards'))).toEqual([])
    expect(asked(server, 'GET', '/dashboards/bd')).toEqual([])
  })
})

describe('Home', () => {
  it('has a Dashboards card that opens the tab, first beside the Lead Finder’s', async () => {
    asLaptop()
    dashboardServer({ me: meAs('admin', []), list: listOf([BD_MODULE]) })
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const page = document.getElementById('page') as HTMLElement
    const card = await within(page).findByRole('region', { name: 'Dashboards' }, { timeout: LAZY })
    expect(within(card).getByRole('link', { name: /^Dashboards/ })).toHaveAttribute(
      'href',
      '/dashboards',
    )
    const companies = within(page).getByRole('region', { name: 'Companies' })
    expect(card.compareDocumentPosition(companies) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
