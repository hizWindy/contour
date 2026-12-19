/**
 * A project the demo site hides is gone everywhere the website decides (PLAN-V39 T3-1, choices 10
 * and 11), for the Platform admin too: the side menu and the phone's Menu, Home's cards and quick
 * actions, the phone's actions, Ctrl+K, the V key and the Speak button, links drawn through
 * `canOpen`, and its pages by their address ("We can't find that"). With nothing hidden, as on
 * live, each place is as it was. The whole app against a fake server. Made-up names only.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { ASK_WHO_GAP_MS, createQueryClient, queryKeys } from '@/api/query'
import { ALL_FEATURES, DEMO_PROJECTS, useShownLink, type DemoProject } from '@/auth/can'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import { routes } from '@/router'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { canOpen } from './can-open'
import { canSeeAction, openTodayFor, phoneActionsFor } from './home-data'
import { menuList } from './menu-list'
import { prefetchPage } from './prefetch'
import { visibleModules } from './visible-modules'

// Pages load lazily: a busy run can take more than a second for one.
const LAZY = 5000
const NOT_HERE = "We can't find that"

const USER = {
  id: '11111111-2222-3333-4444-555555555555',
  email: 'jo@example.test',
  username: 'jo',
  name: 'Jo Sample',
  position: null,
  role: 'platform_admin' as const,
  apps: [],
  features: [...ALL_FEATURES],
}

/** The Platform admin, with every tick, on a demo site that hides these projects. */
function admin(hidden: readonly DemoProject[] = []): SignIn {
  return {
    state: 'signed_in',
    user: USER,
    openApps: ['finance'],
    demo: true,
    ...(hidden.length > 0 ? { hiddenProjects: hidden } : {}),
  }
}

const IDS = DEMO_PROJECTS.map((project) => project.id)
const pagesOf = (id: DemoProject): readonly string[] =>
  DEMO_PROJECTS.find((project) => project.id === id)?.pages ?? []
const under = (to: string, starts: readonly string[]): boolean =>
  starts.some((start) => to === start || to.startsWith(`${start}/`))

/** Every page the menu's list holds, by address. */
function menuAddresses(signIn: SignIn): string[] {
  const list = menuList(signIn)
  return [
    ...list.rows.map((row) => row.item.to),
    ...list.groups.flatMap((group) => group.pages.map((page) => page.to)),
  ]
}

/** The fake server: who is signed in, as the demo's server says it. Everything else is a 404. */
function stubBackend(hidden: readonly DemoProject[], demo = true): { paths: string[] } {
  const seen = { paths: [] as string[] }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname
      seen.paths.push(path)
      return Promise.resolve(
        path === '/api/v1/auth/me'
          ? Response.json({
              auth_required: true,
              user: USER,
              session: null,
              open_apps: ['finance'].filter((app) => !(hidden as readonly string[]).includes(app)),
              ...(demo ? { demo: true, hidden_projects: hidden } : {}),
            })
          : Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
      )
    }),
  )
  return seen
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const view = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...view, router }
}

const sideMenu = (): HTMLElement => {
  const menu = document.querySelector<HTMLElement>('[data-slot=sidebar]')
  if (!menu) throw new Error('no side menu')
  return menu
}

afterEach(() => {
  document.title = ''
  window.localStorage.clear()
})

describe.each(IDS)('with %s hidden, for the Platform admin', (id) => {
  const me = admin([id])
  const pages = pagesOf(id)

  it('the menu’s list has none of its pages, and every other project’s', () => {
    const shown = menuAddresses(me)
    expect(shown.filter((to) => under(to, pages))).toEqual([])
    const before = menuAddresses(admin())
    expect(shown).toEqual(before.filter((to) => !under(to, pages)))
    // Admin stays, for the Platform admin.
    expect(menuList(me).admin).not.toBeNull()
  })

  it('Home has none of its cards, quick actions or phone actions', () => {
    const home = visibleModules(me, HOME_ORDER)
    expect(home.filter((app) => app.pages.some((page) => under(page.to, pages)))).toEqual([])
    // Whatever is left is what Home showed before, in the same order.
    expect(home).toEqual(
      visibleModules(admin(), HOME_ORDER).filter(
        (app) => !app.pages.some((page) => under(page.to, pages)),
      ),
    )
    const gone = MODULES.filter((app) => app.pages.some((page) => under(page.to, pages)))
    const goneActions = new Set(
      gone.flatMap((app) => (app.phoneActions ?? []).map((one) => one.id)),
    )
    const phone = phoneActionsFor(me, PHONE_ORDER).map((action) => action.id)
    // A stand-in may take a hidden action's place (Log a call for Start a run), never the action.
    for (const action of phoneActionsFor(me, PHONE_ORDER)) {
      expect(gone.some((app) => (app.phoneActions ?? []).includes(action))).toBe(false)
    }
    expect(phone.filter((one) => goneActions.has(one) && one !== 'log-call')).toEqual([])
    // An action of another project that needs a hidden project's tick goes too.
    for (const app of home) {
      for (const action of app.homeActions ?? []) {
        expect(canSeeAction(me, action), `${app.id}: ${action.id}`).toBe(true)
      }
    }
  })

  it('a link into it is not drawn, to a listed page or one inside it', () => {
    for (const start of pages) {
      expect(canOpen(me, start)).toBe(false)
      expect(canOpen(me, `${start}/sample-1?tab=notes`)).toBe(false)
      expect(canOpen(admin(), start)).toBe(true)
    }
    expect(canOpen(me, '/admin/people')).toBe(true)
  })

  it('a page of it asks for nothing ahead of opening', () => {
    const seen = stubBackend([id])
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), me)
    for (const start of pages) {
      prefetchPage(routes, { pathname: start, search: '' }, client)
    }
    expect(seen.paths).toEqual([])
  })
})

describe('what is left when one project is hidden', () => {
  it('keeps "Needs you today" on Home when the Assistant is hidden, from the other projects', () => {
    expect(openTodayFor(admin()).map((app) => app.id)).toEqual([])
    expect(openTodayFor(admin(['assistant'])).map((app) => app.id)).toEqual(['assistant'])
  })

  it('puts Log a call in Start a run’s place on a phone when the Lead Finder is hidden', () => {
    expect(phoneActionsFor(admin(), PHONE_ORDER).map((action) => action.id)).toContain('start-run')
    const left = phoneActionsFor(admin(['lead_finder']), PHONE_ORDER).map((action) => action.id)
    expect(left).not.toContain('start-run')
    expect(left).toContain('log-call')
    // With the Assistant hidden too, neither shows.
    const none = phoneActionsFor(admin(['lead_finder', 'assistant']), PHONE_ORDER).map(
      (action) => action.id,
    )
    expect(none).not.toContain('start-run')
    expect(none).not.toContain('log-call')
    expect(none).not.toContain('speak')
  })

  it('shows no project at all with every one hidden, and still the menu’s Home and Admin', () => {
    const me = admin(IDS)
    expect(visibleModules(me)).toEqual([])
    const list = menuList(me)
    expect(list.rows.map((row) => row.item.to)).toEqual(['/'])
    expect(list.groups).toEqual([])
    expect(list.admin).not.toBeNull()
  })

  it('is the same with sign-in off', () => {
    const off: SignIn = { state: 'off', demo: true, hiddenProjects: ['ops', 'assistant'] }
    const ids = visibleModules(off).map((app) => app.id)
    expect(ids).not.toContain('ops')
    expect(ids).not.toContain('assistant')
    expect(ids).toContain('finance')
    // And with nothing hidden, sign-in off shows every project, as it always has.
    expect(visibleModules({ state: 'off' })).toBe(MODULES)
  })
})

describe('a link from one project into another', () => {
  /** What `useShownLink` answers for this person: the address, or null when it isn't drawn. */
  async function shownLink(signIn: SignIn, hidden: readonly DemoProject[], href: string) {
    stubBackend(hidden)
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), signIn)
    const { result } = renderHook(() => useShownLink(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    await waitFor(() => {
      expect(client.isFetching()).toBe(0)
    })
    return result.current(href)
  }

  it('is not drawn into a hidden project, and is drawn into any other', async () => {
    expect(await shownLink(admin(['lead_finder']), ['lead_finder'], '/runs/sample-1')).toBeNull()
    expect(await shownLink(admin(['calendar']), ['calendar'], '/calendar')).toBeNull()
    expect(await shownLink(admin(['assistant']), ['assistant'], '/assistant/today')).toBeNull()
    expect(await shownLink(admin(['ops']), ['ops'], '/runs/sample-1')).toBe('/runs/sample-1')
  })

  it('asks no tick, so on live it is drawn for everyone as before', async () => {
    // Someone with no tick at all: the link's own page decides what they see, as it always has.
    const noTicks: SignIn = {
      state: 'signed_in',
      user: { ...USER, role: 'staff', features: [] },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({
            auth_required: true,
            user: { ...USER, role: 'staff', features: [] },
            session: null,
          }),
        ),
      ),
    )
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), noTicks)
    const { result } = renderHook(() => useShownLink(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    await waitFor(() => {
      expect(client.isFetching()).toBe(0)
    })
    for (const href of ['/assistant/today', '/calendar', '/runs/sample-1', '/deals/sample-1']) {
      expect(result.current(href)).toBe(href)
    }
  })
})

describe('the side menu and a page’s address, at 1440 px', () => {
  it('lose Ops at once, keep the rest, and show "not here" for its address', async () => {
    asWidth(1440)
    stubBackend(['ops'])
    renderAt('/ops/jobs')
    expect(
      await screen.findByRole('heading', { level: 1, name: NOT_HERE }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/')
    // Never "Not open to you": a hidden project isn't a matter of ticks.
    expect(screen.queryByText(/Not open to you|turn it on/)).toBeNull()
    await waitFor(() => {
      expect(document.title).toBe('Demo · Not found - Contour')
    })
    const menu = within(sideMenu())
    expect(menu.queryByRole('link', { name: 'Ops' })).toBeNull()
    expect(menu.getByRole('link', { name: 'Calendar' })).toBeInTheDocument()
    expect(menu.getByRole('link', { name: 'Admin' })).toBeInTheDocument()
    // The top bar names the page as it is: not found.
    expect(
      within(document.querySelector('header') as HTMLElement).getByText('Not found'),
    ).toBeInTheDocument()
  })

  it('show Ops as ever when nothing is hidden', async () => {
    asWidth(1440)
    stubBackend([])
    renderAt('/ops/jobs')
    await waitFor(
      () => {
        expect(within(sideMenu()).getByRole('link', { name: 'Ops' })).toBeInTheDocument()
      },
      { timeout: LAZY },
    )
    expect(screen.queryByRole('heading', { level: 1, name: NOT_HERE })).toBeNull()
  })

  it.each([
    ['a company’s page', '/companies/sample-1', 'companies'],
    ['a deal’s page', '/deals/sample-1', 'companies'],
    ['a research report', '/research/sample-1', 'companies'],
    ['a lead’s card', '/leads/sample-1', 'lead_finder'],
    ['a run’s page', '/runs/sample-1', 'lead_finder'],
    ['a pre-read', '/assistant/meetings/sample-1', 'assistant'],
    ['Reporting’s BD pipeline', '/reporting/bd', 'dashboards'],
    ['the calendar', '/calendar', 'calendar'],
    ['Finance’s claims', '/finance/claims', 'finance'],
    ['the Strategy meeting’s actions', '/strategy-meeting/actions', 'strategy_meeting'],
    // A project's own report goes with it, by its address too (PLAN-V39 T4-3): "not here", never
    // "This report isn't built yet".
    ['the Strategy meeting’s report', '/reporting/strategy', 'strategy_meeting'],
    ['Ops’ report', '/reporting/ops', 'ops'],
    ['the Claims report', '/reporting/claims', 'finance'],
    ['the Card coding report', '/reporting/card_coding', 'finance'],
    ['a report’s old address', '/dashboards/ops', 'ops'],
  ] as const)('show "not here" for %s (%s) when %s is hidden', async (_name, path, id) => {
    asWidth(1440)
    stubBackend([id])
    renderAt(path)
    expect(
      await screen.findByRole('heading', { level: 1, name: NOT_HERE }, { timeout: LAZY }),
    ).toBeInTheDocument()
  })

  it.each([
    ['a lead’s one-page profile', '/leads/sample-1/profile', 'lead_finder'],
    ['the meeting screen', '/strategy-meeting/meeting', 'strategy_meeting'],
  ] as const)('show "not here" for %s, outside the frame', async (_name, path, id) => {
    stubBackend([id])
    renderAt(path)
    expect(
      await screen.findByRole('heading', { level: 1, name: NOT_HERE }, { timeout: LAZY }),
    ).toBeInTheDocument()
    // The Demo band is there too, since this is the demo site.
    expect(document.querySelector('[data-slot=demo-band]')).not.toBeNull()
  })
})

describe('the phone’s Menu and Home, at 390 px', () => {
  it('lists no page of a hidden project in the Menu’s sheet', async () => {
    asWidth(390)
    stubBackend(['finance', 'lead_finder'])
    const { user } = renderAt('/calendar')
    await user.click(await screen.findByRole('button', { name: 'Menu' }, { timeout: LAZY }))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByRole('link', { name: 'Calendar' })).toBeInTheDocument()
    expect(sheet.getByRole('link', { name: 'Ops' })).toBeInTheDocument()
    for (const name of ['My claims', 'Claims to approve', 'Card coding', 'Start a run', 'Runs']) {
      expect(sheet.queryByRole('link', { name })).toBeNull()
    }
    expect(sheet.queryByRole('button', { name: 'Finance' })).toBeNull()
    expect(sheet.queryByRole('button', { name: 'Lead Finder' })).toBeNull()
  })

  it('has no action, card or row of a hidden project on Home', async () => {
    asWidth(390)
    stubBackend(['finance', 'lead_finder'])
    renderAt('/')
    await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
    await screen.findByRole('button', { name: 'Speak' })
    expect(screen.queryByRole('link', { name: 'New claim' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Start a run' })).toBeNull()
    const work = within(screen.getByRole('region', { name: 'Your work' }))
    expect(work.queryByText('Finance')).toBeNull()
    expect(work.queryByText('Lead Finder')).toBeNull()
    expect(work.getByText('Calendar')).toBeInTheDocument()
  })
})

describe('Home, Ctrl+K and the V key at 1440 px', () => {
  it('have no card, quick action or command of a hidden project', async () => {
    asWidth(1440)
    stubBackend(['finance', 'lead_finder', 'calendar'])
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
    const actions = within(await screen.findByRole('region', { name: 'Quick actions' }))
    expect(actions.queryByRole('link', { name: 'New claim' })).toBeNull()
    expect(actions.queryByRole('link', { name: 'Start a run' })).toBeNull()
    expect(actions.queryByRole('link', { name: 'Book a meeting' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Lead Finder' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Finance' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Companies' })).toBeInTheDocument()

    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByPlaceholderText('Type a page or an action')
    const names = screen.getAllByRole('option').map((option) => option.textContent)
    expect(names).toContain('Companies')
    expect(names).toContain('Ops')
    // Admin's own tabs stay, like "Runs and cost".
    expect(names).toContain('Runs and cost')
    for (const name of [
      'Start a run',
      'Runs',
      'Results',
      'Rules',
      'Test set',
      'My claims',
      'Claims to approve',
      'Card coding',
      'Calendar',
    ]) {
      expect(names, name).not.toContain(name)
    }
    // Typed by name, it still isn't offered.
    await user.type(input, 'card coding')
    expect(input).toHaveValue('card coding')
    expect(screen.queryByRole('option', { name: /Card coding/ })).toBeNull()
  })

  it('have no Speak button and no V key when the Assistant is hidden', async () => {
    asWidth(1440)
    stubBackend(['assistant'])
    const { user } = renderAt('/companies')
    await waitFor(
      () => {
        expect(within(sideMenu()).getByRole('link', { name: 'Companies' })).toBeInTheDocument()
      },
      { timeout: LAZY },
    )
    expect(screen.queryByRole('button', { name: /Speak/ })).toBeNull()
    expect(within(sideMenu()).queryByRole('button', { name: 'Assistant' })).toBeNull()
    expect(within(sideMenu()).queryByRole('link', { name: 'Call logs' })).toBeNull()
    await user.keyboard('v')
    // No bar opens, and nothing of the Assistant's loads.
    expect(document.querySelector('[data-slot=voice-bar]')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('have the Speak button as ever when the Assistant shows', async () => {
    asWidth(1440)
    stubBackend([])
    renderAt('/companies')
    expect(
      await screen.findByRole('button', { name: /Speak/ }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(within(sideMenu()).getByRole('link', { name: 'Call logs' })).toBeInTheDocument()
  })
})

describe('someone already on the site when a project is hidden (PLAN-V39 T4-3, F2)', () => {
  /** A server an admin changes while this person's page is open. */
  function liveServer(demo = true) {
    const server = { hidden: [] as DemoProject[], paths: [] as string[] }
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const path = new URL(request.url).pathname
        server.paths.push(path)
        return Promise.resolve(
          path === '/api/v1/auth/me'
            ? Response.json({
                auth_required: true,
                user: USER,
                session: null,
                ...(demo ? { demo: true, hidden_projects: server.hidden } : {}),
              })
            : Response.json({ title: 'Not Found', status: 404 }, { status: 404 }),
        )
      }),
    )
    return server
  }

  const asksWho = (server: { paths: string[] }): number =>
    server.paths.filter((path) => path === '/api/v1/auth/me').length

  /** The whole app with the app's own query client, on a clock the test moves. */
  function renderApp(path: string) {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const router = createMemoryRouter(routes, { initialEntries: [path] })
    const view = renderWithProviders(<RouterProvider router={router} />, {
      withRouter: false,
      queryClient: createQueryClient(),
    })
    return { ...view, router }
  }

  /** Lets the gap between two questions pass, with whatever waits behind it. */
  async function pastTheGap() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ASK_WHO_GAP_MS + 500)
    })
  }

  const opsLink = (): HTMLElement | null => within(sideMenu()).queryByRole('link', { name: 'Ops' })

  async function opened() {
    await waitFor(
      () => {
        expect(within(sideMenu()).getByRole('link', { name: 'Calendar' })).toBeInTheDocument()
      },
      { timeout: LAZY },
    )
    // The page's own code loads late: its heading shows it is in, and its first reads are out.
    await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
    // This fake server answers "not found" to every read, so the page's first reads ask once more.
    await pastTheGap()
  }

  it('loses the project when the tab gets the focus back, with no reload', async () => {
    asWidth(1440)
    const server = liveServer()
    renderApp('/calendar')
    await opened()
    expect(opsLink()).not.toBeNull()

    // An admin hides Ops. Nothing here asks by itself: no polling.
    server.hidden = ['ops']
    const before = asksWho(server)
    await pastTheGap()
    await pastTheGap()
    expect(asksWho(server)).toBe(before)
    expect(opsLink()).not.toBeNull()

    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => {
      expect(opsLink()).toBeNull()
    })
    expect(asksWho(server)).toBe(before + 1)

    // However often the focus comes back, it asks at most once in five seconds.
    act(() => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(asksWho(server)).toBe(before + 1)
    await pastTheGap()
    expect(asksWho(server)).toBe(before + 2)
  })

  it('shows "not here" when its page is pressed, instead of the old page with a red box', async () => {
    asWidth(1440)
    const server = liveServer()
    const { user } = renderApp('/admin/people')
    await opened()
    const link = opsLink()
    if (!link) throw new Error('no Ops link')
    await pastTheGap()
    server.hidden = ['ops']

    // No focus change: the page change itself, and the "not found" its reads get, ask again.
    await user.click(link)
    expect(
      await screen.findByRole('heading', { level: 1, name: NOT_HERE }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(opsLink()).toBeNull()
    expect(screen.queryByText(/couldn't be loaded/)).toBeNull()
  })

  it('gets the project back the same way when it is shown again', async () => {
    asWidth(1440)
    const server = liveServer()
    server.hidden = ['ops']
    renderApp('/calendar')
    await opened()
    expect(opsLink()).toBeNull()
    await pastTheGap()

    server.hidden = []
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    // At once, or when the five seconds since the last question are up.
    await pastTheGap()
    await waitFor(() => {
      expect(opsLink()).not.toBeNull()
    })
  })

  it('asks nothing more on live: not on focus, not on a page change, not after a "not found"', async () => {
    asWidth(1440)
    const server = liveServer(false)
    const { user } = renderApp('/admin/people')
    await opened()
    const link = opsLink()
    if (!link) throw new Error('no Ops link')
    const before = asksWho(server)
    act(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    // Its reads answer "not found" here, as every read of this fake server does.
    await user.click(link)
    await waitFor(() => {
      expect(server.paths.some((path) => path.startsWith('/api/v1/ops'))).toBe(true)
    })
    await pastTheGap()
    expect(asksWho(server)).toBe(before)
  })
})
