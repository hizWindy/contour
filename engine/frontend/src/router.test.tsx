import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSISTANT } from '@/apps/assistant/module'
import { COMPANIES } from '@/apps/companies/module'
import { LEAD_FINDER } from '@/apps/lead-finder/module'
import { MODULES, PLANNED } from '@/modules'
import { routes } from '@/router'
import { ADMIN, ADMIN_TABS, HOME } from '@/shell/nav'
import { RouteError } from '@/shell/route-error'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'

// The pages call the API. These tests are about addresses, titles and the menu, so every call
// answers 404: a page then shows its title and a plain error, which is enough here. A run or a
// lead that is missing shows the full Not found page instead (PLAN-V15 T2-4), so those two answer
// with a server fault: their page then shows its own title and a plain error too.
const DETAIL = /\/(runs|lead-finder\/leads|companies\/research\/reports)\/[0-9a-f-]{36}$/

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const status = DETAIL.test(new URL(request.url).pathname) ? 500 : 404
      return Promise.resolve(Response.json({ title: 'Not found', status }, { status }))
    }),
  )
})

// A page loads its code the first time it is visited (a lazy route). Under a busy test run the
// first load of a heavy page (the charts) can take more than the 1 s default.
const LAZY = 5000

/** Home's title is the greeting, which follows the clock. */
const GREETING = /^Good (morning|afternoon|evening)/

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

function crumbs(): string[] {
  const nav = screen.getByRole('navigation', { name: 'breadcrumb' })
  return within(nav)
    .getAllByRole('listitem')
    .map((item) => item.textContent)
    .filter((text) => text !== '')
}

describe('the router', () => {
  it.each([
    ['/start', 'Start a run', ['Start a run']],
    ['/runs', 'Runs', ['Runs']],
    ['/runs/0f3c9a2e-1111-2222-3333-444444444444', 'Run 0f3c9a2e', ['Runs', 'Run 0f3c9a2e']],
    ['/results', 'Results', ['Results']],
    ['/leads/99999999-2222-3333-4444-555555555555', 'Lead', ['Lead']],
    ['/rules', 'Rules', ['Rules']],
    ['/test-set', 'Test set', ['Test set']],
    // The Assistant's pages (PLAN-V22 T2-1): Today, Tasks (PLAN-V33 T3-4), Meetings and Call
    // logs, under its name. Call logs was Activity until PLAN-V18 T3-2.
    ['/assistant', 'Today', ['Assistant', 'Today']],
    ['/assistant/tasks', 'Tasks', ['Assistant', 'Tasks']],
    ['/assistant/call-logs', 'Call logs', ['Assistant', 'Call logs']],
    ['/assistant/meetings', 'Client meetings', ['Assistant', 'Meetings']],
    // Companies is one page again (PLAN-V22), so its trail is one word.
    ['/companies', 'Companies', ['Companies']],
    // Research (PLAN-V29 T3-3): one page, and a report of its own under it.
    ['/research', 'Research', ['Research']],
    ['/research/0f3c9a2e-1111-2222-3333-444444444444', 'Report', ['Research', 'Report']],
    // Deals (PLAN-V29 T5-5): its list, and a deal's own page under it. Every call answers 404
    // here, so the deal's page keeps its plain title.
    ['/deals', 'Deals', ['Deals']],
    ['/deals/501', 'Deal', ['Deals', 'Deal']],
    // Reporting (PLAN-V30 T3-1, named Reporting by PLAN-V31 T3-1): the tab, and a module under it.
    // Every call answers 404 here, so the tab can't list its modules (it says so under its title)
    // and the module isn't built.
    ['/reporting', 'Reporting', ['Reporting']],
    ['/reporting/bd', 'BD pipeline', ['Reporting', 'BD pipeline']],
    // A pre-read's own page sits under Meetings (T3-10). Every call answers 404 here, so it
    // says, under its own title, that it can't find the pre-read.
    [
      '/assistant/meetings/0f3c9a2e-1111-2222-3333-444444444444',
      'Pre-read',
      ['Assistant', 'Meetings', 'Pre-read'],
    ],
  ])('shows the page at %s with its title and breadcrumbs', async (path, title, trail) => {
    renderAt(path)

    expect(
      await screen.findByRole('heading', { level: 1, name: title }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(crumbs()).toEqual(trail)
    expect(document.title).toBe(`${trail.at(-1) ?? ''} - Contour`)
  })

  it('shows Home at the home address, with a card for every project and Runs and cost', async () => {
    const { router } = renderAt('/')
    expect(
      await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(document.title).toBe('Home - Contour')

    const page = document.getElementById('page') as HTMLElement
    for (const app of MODULES) {
      // A project's card may come late (the Assistant's does, PLAN-V22 T2-3), so wait for it.
      const card = await within(page).findByRole('region', { name: app.name }, { timeout: LAZY })
      // Each card opens its project: at least one of its pages is a link on it.
      const hrefs = within(card)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'))
      expect(
        app.pages.some((item) => hrefs.includes(item.to)),
        app.name,
      ).toBe(true)
    }
    expect(within(page).getByRole('region', { name: 'Runs and cost' })).toBeInTheDocument()
  })

  it.each([
    ['/admin/rules', '/rules', 'Rules'],
    ['/admin/tests', '/test-set', 'Test set'],
  ])('sends the old Admin tab %s to its own page', async (old, now, title) => {
    const { router } = renderAt(old)
    expect(
      await screen.findByRole('heading', { level: 1, name: title }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(now)
  })

  it('opens on Health, and every tab has its own address', async () => {
    const { router } = renderAt('/admin')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/admin/health')
      },
      { timeout: LAZY },
    )

    const tabs = screen.getByRole('navigation', { name: 'Admin sections' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(ADMIN_TABS.map((tab) => tab.to))
    expect(await within(tabs).findByRole('link', { current: 'page' })).toHaveTextContent('Health')
  })

  it.each(ADMIN_TABS.map((tab) => [tab.to, tab.label]))(
    'shows the Admin tab at %s',
    async (path, label) => {
      renderAt(path)
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Admin' }, { timeout: LAZY }),
      ).toBeInTheDocument()
      await waitFor(
        () => {
          expect(crumbs()).toEqual(['Admin', label])
        },
        { timeout: LAZY },
      )
      const tabs = screen.getByRole('navigation', { name: 'Admin sections' })
      expect(await within(tabs).findByRole('link', { current: 'page' })).toHaveTextContent(label)
    },
  )

  it('says plainly when an address does not exist, with a way back to Home', async () => {
    renderAt('/nowhere/at/all')
    expect(
      await screen.findByRole('heading', { level: 1, name: "We can't find that" }),
    ).toBeInTheDocument()
    const page = screen.getByRole('heading', { level: 1 }).closest('section')
    expect(page).not.toBeNull()
    expect(within(page as HTMLElement).getByRole('link', { name: 'Go to Home' })).toHaveAttribute(
      'href',
      '/',
    )
    expect(within(page as HTMLElement).queryByRole('link', { name: 'Start a run' })).toBeNull()
  })

  it.each([
    ['/runs/0f3c9a2e-1111-2222-3333-444444444444', 404, "We can't find that"],
    ['/leads/99999999-2222-3333-4444-555555555555', 404, "We can't find that"],
    ['/leads/99999999-2222-3333-4444-555555555555', 403, "This page isn't open to you"],
    ['/research/0f3c9a2e-1111-2222-3333-444444444444', 404, "We can't find that"],
  ])(
    'shows the full page for %s when it answers %i (PLAN-V15 T2-4)',
    async (path, status, title) => {
      vi.stubGlobal(
        'fetch',
        vi.fn((request: Request) => {
          // Only the run or lead answers so; "who is signed in" answers 404 (no sign-in).
          const answer = DETAIL.test(new URL(request.url).pathname) ? status : 404
          return Promise.resolve(Response.json({ status: answer }, { status: answer }))
        }),
      )
      renderAt(path)

      expect(
        await screen.findByRole('heading', { level: 1, name: title }, { timeout: LAZY }),
      ).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/')
      expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    },
  )

  it('lists Home, each project with its own pages, and Admin, and marks the page you are on', async () => {
    // A laptop: the menu is open. Folded to icons, a project is one icon that opens its pages
    // (src/shell/app-sidebar.test.tsx).
    asLaptop()
    renderAt('/runs/0f3c9a2e-1111-2222-3333-444444444444')
    await screen.findByRole('heading', { level: 1, name: 'Run 0f3c9a2e' })

    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: HOME.label })).toHaveAttribute('href', '/')
    for (const app of MODULES) {
      if (app.pages.length === 1) {
        // A project with one page is a plain link under Home, not a group (PLAN-V10 B1).
        const [only] = app.pages
        expect(menu.queryByRole('group', { name: app.name })).toBeNull()
        expect(menu.getByRole('link', { name: only?.label })).toHaveAttribute('href', only?.to)
        continue
      }
      const group = within(menu.getByRole('group', { name: app.name }))
      for (const item of app.pages) {
        expect(group.getByRole('link', { name: item.label })).toHaveAttribute('href', item.to)
      }
    }
    // PLAN-V22 choice 1 and PLAN-V29's menu ("Decided in chat", 5): Home, Companies, Research and
    // Deals (one page each, so plain links), the Assistant's group (Today, Tasks, Meetings, Call
    // logs),
    // then the Lead Finder's. "Relationships" is gone. PLAN-V31 choice 24: Reporting is right
    // after Home (PLAN-V30 had it above Home, as Dashboards).
    expect(COMPANIES.pages).toHaveLength(1)
    expect(menu.queryByRole('group', { name: 'Relationships' })).toBeNull()
    const assistant = within(menu.getByRole('group', { name: ASSISTANT.name }))
    expect(assistant.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/assistant',
      '/assistant/tasks',
      '/assistant/meetings',
      '/assistant/call-logs',
      '/assistant/weekly-report', // PLAN-V35 T5-2
    ])
    const links = menu.getAllByRole('link').map((link) => link.getAttribute('href'))
    // Calendar and Ops have one page each (PLAN-V35 T6-9, T4-3), so they are the last plain links.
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
    expect(menu.getByRole('link', { name: ADMIN.label })).toHaveAttribute('href', '/admin')
    // Rules and the Test set are the Lead Finder's own, not shared Admin tabs.
    const leadFinder = within(menu.getByRole('group', { name: LEAD_FINDER.name }))
    expect(leadFinder.getByRole('link', { name: 'Rules' })).toHaveAttribute('href', '/rules')
    expect(ADMIN_TABS.map((tab) => tab.label)).not.toContain('Rules')

    expect(menu.getByRole('link', { name: 'Runs' })).toHaveAttribute('aria-current', 'page')
    expect(menu.getByRole('link', { name: 'Results' })).not.toHaveAttribute('aria-current')
    expect(menu.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('marks Call logs in the menu on its page, and not Today, whose address it sits in', async () => {
    asLaptop()
    renderAt('/assistant/call-logs')
    await screen.findByRole('heading', { level: 1, name: 'Call logs' }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Call logs' })).toHaveAttribute('aria-current', 'page')
    expect(menu.getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current')
    expect(menu.getByRole('link', { name: 'Companies' })).not.toHaveAttribute('aria-current')
  })

  it('marks Tasks in the menu on its page, and not Today, whose address it sits in', async () => {
    asLaptop()
    renderAt('/assistant/tasks')
    await screen.findByRole('heading', { level: 1, name: 'Tasks' }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page')
    expect(menu.getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current')
  })

  it('marks Today in the menu on its page, and only Today', async () => {
    asLaptop()
    renderAt('/assistant')
    await screen.findByRole('heading', { level: 1, name: 'Today' }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page')
    expect(menu.getByRole('link', { name: 'Tasks' })).not.toHaveAttribute('aria-current')
    expect(menu.getByRole('link', { name: 'Meetings' })).not.toHaveAttribute('aria-current')
    expect(menu.getByRole('link', { name: 'Call logs' })).not.toHaveAttribute('aria-current')
  })

  // Call logs was Activity, at /companies/activity, until PLAN-V18 T3-2, and sat under Companies
  // until PLAN-V22: an old link still works. The other old addresses: apps/assistant/module.test.tsx.
  it.each([
    ['/companies/activity', ''],
    ['/companies/activity?tab=logged', '?tab=history'],
    ['/companies/activity?tab=needs-look&log=1', '?tab=needs-look&log=1'],
  ])('sends the old address %s on to Call logs, with its tab', async (old, search) => {
    const { router } = renderAt(old)
    await screen.findByRole('heading', { level: 1, name: 'Call logs' }, { timeout: LAZY })
    expect(router.state.location.pathname).toBe('/assistant/call-logs')
    // `log=1` opens the company picker once call notes are known, then leaves the address
    // (every call answers 404 here, so the page drops it at once or keeps it a moment).
    expect([search, search.replace(/&?log=1/, '')]).toContain(router.state.location.search)
    expect(crumbs()).toEqual(['Assistant', 'Call logs'])
    expect(document.title).toBe('Call logs - Contour')
    // The old address is replaced, so Back doesn't bounce to it.
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it.each([['activity'], ['call logs']])('finds Call logs in Ctrl+K by "%s"', async (typed) => {
    const { user, router } = renderAt('/start')
    await screen.findByRole('heading', { level: 1, name: 'Start a run' }, { timeout: LAZY })
    await user.keyboard('{Control>}k{/Control}')
    await user.type(await screen.findByPlaceholderText('Type a page or an action'), typed)
    expect(await screen.findByRole('option', { name: 'Call logs' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Call logs' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/assistant/call-logs')
    })
  })

  it.each([
    ['/assistant/meetings', 'Client meetings'],
    // A pre-read's own page sits under Meetings (T3-10): here every call answers 404.
    ['/assistant/meetings/0f3c9a2e-1111-2222-3333-444444444444', 'Pre-read'],
  ])('marks Meetings in the menu at %s, and not Today or Companies', async (path, title) => {
    asLaptop()
    renderAt(path)
    await screen.findByRole('heading', { level: 1, name: title }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Meetings' })).toHaveAttribute('aria-current', 'page')
    expect(menu.getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current')
    expect(menu.getByRole('link', { name: 'Companies' })).not.toHaveAttribute('aria-current')
  })

  it('marks Admin in the menu on every Admin tab', async () => {
    renderAt('/admin/searches')
    await screen.findByRole('heading', { level: 1, name: 'Admin' }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Admin' })).toHaveAttribute('aria-current', 'page')
  })

  it('lists the projects still to be developed in their own menu group', async () => {
    // A tablet: the menu is folded to icons, so the group shows each one's icon.
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    const planned = within(menu.getByRole('group', { name: 'To be developed' }))
    expect(planned.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      PLANNED.map((project) => project.to),
    )
  })

  it.each(PLANNED.map((project) => [project.to, project]))(
    'shows a "to be developed" page at %s',
    async (path, project) => {
      renderAt(path)
      expect(
        await screen.findByRole('heading', { level: 1, name: project.name }, { timeout: LAZY }),
      ).toBeInTheDocument()
      expect(crumbs()).toEqual([project.name])
      const page = document.getElementById('page') as HTMLElement
      expect(within(page).getByText('To be developed')).toBeInTheDocument()
      expect(within(page).getByText(project.description)).toBeInTheDocument()
      expect(within(page).getByText(project.status)).toBeInTheDocument()
      const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
      expect(menu.getByRole('link', { name: project.name })).toHaveAttribute('aria-current', 'page')
    },
  )

  it('lists the projects still to be developed on Home, each with its page', async () => {
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const section = within(screen.getByRole('region', { name: 'To be developed' }))
    for (const project of PLANNED) {
      expect(section.getByRole('link', { name: project.name })).toHaveAttribute('href', project.to)
      // A project in the queue says where it stands; the rest are listed under "Later".
      if (project.when) {
        expect(section.getByText(project.needs ?? project.status)).toBeInTheDocument()
      }
    }
    expect(section.getByText('Later')).toBeInTheDocument()
  })

  it('keeps Results marked while a lead card is open', async () => {
    asLaptop()
    renderAt('/leads/99999999-2222-3333-4444-555555555555')
    await screen.findByRole('heading', { level: 1, name: 'Lead' })
    const menu = within(screen.getByRole('navigation', { name: 'Main menu' }))
    expect(menu.getByRole('link', { name: 'Results' })).toHaveAttribute('aria-current', 'page')
  })

  it('has a skip link to the page content, before everything else', async () => {
    renderAt('/results')
    await screen.findByRole('heading', { level: 1, name: 'Results' }, { timeout: LAZY })
    const skip = screen.getByRole('link', { name: 'Skip to the page' })
    const target = document.getElementById(skip.getAttribute('href')?.slice(1) ?? '')
    expect(target).not.toBeNull()
    expect(target).toContainElement(screen.getByRole('heading', { level: 1, name: 'Results' }))
  })
})

describe('the error page', () => {
  function Broken(): never {
    throw new TypeError("Cannot read properties of undefined (reading 'x')")
  }

  it('says the page broke, not that the backend is down, and offers a reload', async () => {
    const router = createMemoryRouter([
      { path: '/', Component: Broken, errorElement: <RouteError /> },
    ])
    renderWithProviders(<RouterProvider router={router} />, { withRouter: false })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("This page couldn't be shown")
    expect(alert).not.toHaveTextContent('backend')
    expect(alert).not.toHaveTextContent('reading')
    expect(within(alert).getByRole('button', { name: 'Reload the page' })).toBeInTheDocument()
  })
})
