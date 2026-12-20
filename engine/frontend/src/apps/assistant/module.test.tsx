/**
 * The Assistant module (PLAN-V22 T2-1), in the whole app against a fake server: the menu for each
 * set of ticks, Today's guard, the old addresses sent on with their query, Ctrl+K found by its old
 * words, the People tab's groups, Home, and the app's shortcuts. The new addresses' titles and
 * breadcrumbs are in router.test.tsx. Made-up names only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, matchRoutes, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import AdminPeopleTab from '@/apps/lead-finder/admin/people'
import { FEATURE_GROUPS, type Feature } from '@/auth/can'
import { MODULES, PLANNED } from '@/modules'
import { routes } from '@/router'
import type { RouteHandle } from '@/shell/crumbs'
import HomePage from '@/shell/home'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { ASSISTANT } from './module'
import { movedTo, OLD_PATHS } from './old-addresses'
import { CALL_LOGS_PATH, MEETINGS_PATH, TASKS_PATH, TODAY_PATH, WEEKLY_REPORT_PATH } from './paths'

// Pages and late parts load lazily. A busy test run can take more than a second to load one.
const LAZY = 5000
const NOTES = '/api/v1/companies/call-notes'
const MEETINGS = '/api/v1/companies/meetings'
const GREETING = /^Good (morning|afternoon|evening)/
const FORM_ID = '0f3c9a2e-1111-2222-3333-444444444444'

interface Backend {
  /** The signed-in person's ticks. Left out: sign-in is off, so everyone sees every project. */
  features?: Feature[]
  /** Call notes are on. */
  notes?: boolean
  /** Pre-meeting forms are on. */
  forms?: boolean
}

function switchedOff(code: string): Response {
  return Response.json(
    { title: 'Switched off', status: 409, detail: 'An admin can switch it on.', code },
    { status: 409 },
  )
}

/** The fake server. Returns every request it got, as "GET /path?query". */
function stubBackend({ features, notes = true, forms = true }: Backend = {}): string[] {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      requests.push(`${request.method} ${url.pathname}${url.search}`)
      const answer = (): Response => {
        switch (url.pathname) {
          case '/api/v1/auth/me':
            return Response.json(
              features
                ? {
                    auth_required: true,
                    user: {
                      id: '11111111-2222-3333-4444-555555555555',
                      email: 'jo@example.test',
                      username: 'jo',
                      name: 'Jo Sample',
                      position: null,
                      role: 'staff',
                      apps: [...new Set(features.map((feature) => feature.split('.')[0]))],
                      features,
                    },
                    session: null,
                  }
                : { auth_required: false, user: null, session: null },
            )
          case `${NOTES}/options`:
            return Response.json({
              enabled: notes,
              ai_enabled: false,
              sending_ready: true,
              waiting_for: null,
              outcomes: ['Connected', 'No answer'],
              fields: [],
              soft_seconds: 180,
              max_chars: 6000,
              voice_tool: 'browser_service',
            })
          case `${NOTES}/summary`:
            return notes
              ? Response.json({ to_confirm: 3, needs_look: 0, logged_today: 0 })
              : switchedOff('call_notes_off')
          case `${MEETINGS}/summary`:
            return forms
              ? Response.json({ need_pre_read: 1, draft_ready: 0 })
              : switchedOff('meeting_forms_off')
          default:
            return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
        }
      }
      return Promise.resolve(answer())
    }),
  )
  return requests
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const result = renderWithProviders(<RouterProvider router={router} />, {
    withRouter: false,
    queryClient: createTestQueryClient(),
  })
  return { ...result, router }
}

function mainMenu() {
  return within(screen.getByRole('navigation', { name: 'Main menu' }))
}

function crumbs(): string[] {
  const nav = screen.getByRole('navigation', { name: 'breadcrumb' })
  return within(nav)
    .getAllByRole('listitem')
    .map((item) => item.textContent)
    .filter((text) => text !== '')
}

describe('the menu, for each set of ticks (choice 4)', () => {
  it.each<[string, Feature[], { companies: boolean; assistant: string[] }]>([
    [
      'Call logs alone',
      ['companies.call_logs'],
      { companies: false, assistant: ['Today', 'Tasks', 'Call logs', 'Weekly report'] },
    ],
    [
      'Meetings alone',
      ['companies.meetings'],
      { companies: false, assistant: ['Today', 'Tasks', 'Meetings'] },
    ],
    ['Companies alone', ['companies.companies'], { companies: true, assistant: [] }],
    [
      'Companies and Call prep',
      ['companies.companies', 'companies.call_prep'],
      { companies: true, assistant: [] },
    ],
    ['Call prep alone', ['companies.call_prep'], { companies: false, assistant: [] }],
    [
      'Companies, Call logs and Meetings',
      ['companies.companies', 'companies.call_logs', 'companies.meetings'],
      {
        companies: true,
        assistant: ['Today', 'Tasks', 'Meetings', 'Call logs', 'Weekly report'],
      },
    ],
  ])('with %s', async (_, features, shows) => {
    asLaptop()
    stubBackend({ features })
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    // Who this is decides the menu: wait until it is drawn for them.
    await waitFor(() => {
      expect(mainMenu().getByRole('link', { name: 'Home' })).toBeInTheDocument()
    })
    const companies = mainMenu().queryByRole('link', { name: 'Companies' })
    if (shows.companies) {
      // One page, so a plain link under Home, not a group.
      expect(companies).toHaveAttribute('href', '/companies')
      expect(mainMenu().queryByRole('group', { name: 'Companies' })).toBeNull()
    } else {
      expect(companies).toBeNull()
    }
    const group = mainMenu().queryByRole('group', { name: 'Assistant' })
    if (shows.assistant.length === 0) {
      expect(group).toBeNull()
      expect(mainMenu().queryByRole('link', { name: 'Today' })).toBeNull()
      return
    }
    expect(group).not.toBeNull()
    const names = within(group as HTMLElement)
      .getAllByRole('link')
      .map((link) => link.textContent)
    // Call logs' row may carry its count ("3"): the name is what it starts with.
    expect(names.map((name) => shows.assistant.find((page) => name?.startsWith(page)))).toEqual(
      shows.assistant,
    )
    // The Lead Finder isn't theirs, and "Relationships" is gone for everyone.
    expect(mainMenu().queryByRole('group', { name: 'Lead Finder' })).toBeNull()
    expect(mainMenu().queryByRole('group', { name: 'Relationships' })).toBeNull()
  })

  it('keeps Meetings and Call logs in the menu while their switches are off', async () => {
    asLaptop()
    stubBackend({ notes: false, forms: false })
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const group = within(mainMenu().getByRole('group', { name: 'Assistant' }))
    expect(group.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      TODAY_PATH,
      TASKS_PATH,
      MEETINGS_PATH,
      CALL_LOGS_PATH,
      WEEKLY_REPORT_PATH,
    ])
  })
})

describe('Today (PLAN-V33 T4-3)', () => {
  it('opens with its title, the greeting under it, and its own tab title', async () => {
    stubBackend({ features: ['companies.call_logs'] })
    renderAt(TODAY_PATH)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Today' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    // The greeting takes the sentence's place, with Since yesterday under it (choice 21).
    expect(screen.getByText(/^Good (morning|afternoon|evening)\b/)).toBeInTheDocument()
    expect(crumbs()).toEqual(['Assistant', 'Today'])
    expect(document.title).toBe('Today - Contour')
  })

  it('is not open to a person with neither the Call logs nor the Meetings tick', async () => {
    stubBackend({ features: ['companies.companies'] })
    renderAt(TODAY_PATH)
    expect(
      await screen.findByText(/^You don't have access to Today\./, undefined, { timeout: LAZY }),
    ).toBeInTheDocument()
  })
})

describe('Tasks (PLAN-V33 T3-4)', () => {
  it('opens with its title, its sentence, and its own tab title, under the Assistant', async () => {
    stubBackend({ features: ['companies.meetings'] })
    renderAt(TASKS_PATH)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tasks' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'All your open HubSpot tasks, with or without a due date, and the ones you finished lately.',
      ),
    ).toBeInTheDocument()
    expect(crumbs()).toEqual(['Assistant', 'Tasks'])
    expect(document.title).toBe('Tasks - Contour')
  })

  it('is not open to a person with neither the Call logs nor the Meetings tick', async () => {
    stubBackend({ features: ['companies.companies'] })
    renderAt(TASKS_PATH)
    expect(
      await screen.findByText(/^You don't have access to Tasks\./, undefined, { timeout: LAZY }),
    ).toBeInTheDocument()
  })

  it('asks HubSpot nothing before it is opened: its address has no prefetch (TBC)', () => {
    const handle = matchRoutes(routes, TASKS_PATH)?.at(-1)?.route.handle as RouteHandle | undefined
    expect(handle?.crumb).toBe('Tasks')
    expect(handle?.prefetch).toBeUndefined()
  })
})

describe('the old addresses (choice 2)', () => {
  it.each([
    // Meetings keeps its view: Past, whose, the owner, the search, the page, an old team=1.
    ['/companies/meetings', MEETINGS_PATH, '', 'Client meetings'],
    [
      '/companies/meetings?when=past&who=team&q=vitera&page=2',
      MEETINGS_PATH,
      '?when=past&who=team&q=vitera&page=2',
      'Client meetings',
    ],
    ['/companies/meetings?team=1', MEETINGS_PATH, '?team=1', 'Client meetings'],
    // A pre-read keeps its id: the morning email's older links still open it.
    [
      `/companies/meetings/${FORM_ID}?from=email`,
      `${MEETINGS_PATH}/${FORM_ID}`,
      '?from=email',
      'Pre-read',
    ],
    // Call logs keeps its tab and History's filters, and Activity's tab Logged opens History.
    [
      '/companies/call-logs?tab=history&q=sample&outcome=Connected&when=week',
      CALL_LOGS_PATH,
      '?tab=history&q=sample&outcome=Connected&when=week',
      'Call logs',
    ],
    ['/companies/call-logs?tab=logged', CALL_LOGS_PATH, '?tab=history', 'Call logs'],
  ])('sends %s on, with its query', async (old, pathname, search, title) => {
    stubBackend()
    const { router } = renderAt(old)
    expect(
      await screen.findByRole('heading', { level: 1, name: title }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(pathname)
    expect(router.state.location.search).toBe(search)
    expect(crumbs()[0]).toBe('Assistant')
    // The old address is replaced, so Back doesn't bounce to it.
    expect(router.state.historyAction).toBe('REPLACE')
    // Never read as a company's own address.
    expect(screen.queryByRole('heading', { level: 1, name: 'Company' })).toBeNull()
  })

  it('keeps the hash too', async () => {
    stubBackend()
    const { router } = renderAt('/companies/call-logs?tab=needs-look#top')
    await screen.findByRole('heading', { level: 1, name: 'Call logs' }, { timeout: LAZY })
    expect(router.state.location.pathname).toBe(CALL_LOGS_PATH)
    expect(router.state.location.search).toBe('?tab=needs-look')
    expect(router.state.location.hash).toBe('#top')
  })

  it('works out each new address in code', () => {
    expect(OLD_PATHS).toEqual([
      '/companies/meetings',
      '/companies/call-logs',
      '/companies/activity',
    ])
    expect(movedTo('/companies/meetings')).toBe('/assistant/meetings')
    expect(movedTo('/companies/meetings/f%201', '?x=1')).toBe('/assistant/meetings/f%201?x=1')
    expect(movedTo('/companies/call-logs', '?tab=logged&log=1')).toBe(
      '/assistant/call-logs?tab=history&log=1',
    )
    expect(movedTo('/companies/activity', '', '#n1')).toBe('/assistant/call-logs#n1')
    // Meetings has no tab called Logged: its query is left alone.
    expect(movedTo('/companies/meetings', '?tab=logged')).toBe('/assistant/meetings?tab=logged')
    // An address that didn't move comes back as it was.
    expect(movedTo('/companies/hs-42', '?q=1')).toBe('/companies/hs-42?q=1')
    expect(movedTo('/companies/meetingsroom')).toBe('/companies/meetingsroom')
  })
})

describe('Ctrl+K (choice 2: found by the old words)', () => {
  async function openCtrlK() {
    asLaptop()
    stubBackend()
    const rendered = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await rendered.user.keyboard('{Control>}k{/Control}')
    const menu = await screen.findByRole('dialog', { name: 'Go to a page' })
    return { ...rendered, menu: within(menu) }
  }

  it('lists Today, the pages and the seven entries under the Assistant', async () => {
    const { menu } = await openCtrlK()
    // The pre-read's entry comes last: it waits for Meetings' counts.
    await menu.findByRole('option', { name: 'Pre-read for a meeting' }, { timeout: LAZY })
    const group = within(menu.getByRole('group', { name: 'Assistant' }))
    expect(group.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Today',
      'Tasks',
      'Meetings',
      'Call logs',
      // The weekly report's page (PLAN-V35 T5-2), with the Call logs tick.
      'Weekly report',
      'Log a call',
      'Calls to confirm',
      // The review card, empty (PLAN-V23 T4-3).
      'Add task',
      'Email the team',
      'Check my mic',
      'Pre-read for a meeting',
    ])
    // Companies is a group of one, before the Assistant, and "Relationships" is gone.
    expect(
      within(menu.getByRole('group', { name: 'Companies' })).getAllByRole('option'),
    ).toHaveLength(1)
    expect(menu.queryByRole('group', { name: 'Relationships' })).toBeNull()
  })

  it('Today’s words name deal steps, not deals: "deals" is the Deals tab’s word (PLAN-V33 T4-5)', () => {
    const today = ASSISTANT.pages.find((page) => page.to === TODAY_PATH)
    expect(today?.keywords).toEqual(['tasks', 'to do', 'daily', 'assistant', 'relationships'])
    expect(today?.purpose).toMatch(/deal steps/)
    expect(today?.purpose).not.toMatch(/nudge/)
  })

  it.each<[string, string[]]>([
    ['relationships', ['Companies', 'Meetings', 'Call logs']],
    ['activity', ['Call logs', 'Log a call', 'Calls to confirm']],
    ['call logs', ['Call logs', 'Log a call', 'Calls to confirm']],
    ['meetings', ['Meetings', 'Pre-read for a meeting']],
    ['assistant', ['Today', 'Tasks', 'Meetings', 'Call logs']],
    ['to do', ['Today', 'Tasks']],
    ['overdue', ['Tasks']],
    ['weekly report', ['Weekly report']],
    ['my week', ['Weekly report']],
  ])('finds by "%s"', async (typed, found) => {
    const { menu, user } = await openCtrlK()
    // The entries come once the switches are known.
    await menu.findByRole('option', { name: 'Pre-read for a meeting' }, { timeout: LAZY })
    await user.type(menu.getByPlaceholderText('Type a page or an action'), typed)
    for (const name of found) {
      expect(await menu.findByRole('option', { name })).toBeInTheDocument()
    }
  })

  it('"Today" opens Today', async () => {
    const { menu, user, router } = await openCtrlK()
    await user.type(menu.getByPlaceholderText('Type a page or an action'), 'today')
    await user.click(await menu.findByRole('option', { name: 'Today' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(TODAY_PATH)
    })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Today' }, { timeout: LAZY }),
    ).toBeInTheDocument()
  })
})

describe('the People tab (choice 4)', () => {
  const person = {
    id: 'bbbbbbbb-2222-3333-4444-555555555555',
    email: 'pat@example.test',
    username: null,
    name: 'Pat Sample',
    position: 'Designer',
    role: 'staff',
    apps: ['companies'],
    features: ['companies.call_logs', 'companies.meetings'],
    hubspot_owner: null,
    active: true,
    last_signed_in_at: null,
    created_at: '2026-11-19T00:00:00Z',
  }

  it('groups Call logs and Meetings under Assistant, and Companies and Call prep under Companies', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': { auth_required: false, user: null, session: null },
      '/api/v1/people': [person],
      [`/api/v1/people/${person.id}`]: { ...person, features: ['companies.call_logs'] },
    })
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    // Both of the Assistant's ticks sit under the one word, in "View access" (20 Dec 2026: the row
    // itself only counts the ticks).
    await user.click(within(table).getByRole('button', { name: "View Pat Sample's access" }))
    const view = await screen.findByRole('dialog', { name: "Pat Sample's access" })
    expect(within(view).getByText('Assistant').closest('li')).toHaveTextContent(
      'AssistantCall logs, onMeetings, on',
    )
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'Edit Pat Sample' }))
    const sheet = await screen.findByRole('dialog')
    const dialog = within(sheet)
    const legends = [...sheet.querySelectorAll('fieldset > legend')].map(
      (legend) => legend.textContent,
    )
    // Reporting's ticks come first, as Reporting does in the menu (PLAN-V30; named so by PLAN-V31).
    // Calendar, Ops and Finance take the menu's places (PLAN-V35 choice 5).
    expect(legends).toEqual([
      'Reporting',
      'Companies',
      'Research',
      'Deals',
      'Assistant',
      // PLAN-V38 choice 1: right after the Assistant, as in the menu.
      'Strategy meeting',
      'Calendar',
      'Lead Finder',
      'Ops',
      'Finance',
    ])
    const ticks = (name: string) =>
      within(dialog.getByRole('group', { name }))
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent)
    expect(ticks('Companies')).toEqual(['Companies', 'Call prep'])
    expect(ticks('Assistant')).toEqual(['Call logs', 'Meetings'])
    expect(ticks('Reporting')).toEqual([
      'Overview',
      'BD pipeline',
      'Sales pipeline',
      'Claims',
      'Card coding',
      'Ops',
      // PLAN-V38 T1-1: the Strategy meeting's report (Part 7).
      'Strategy meeting',
    ])
    expect(FEATURE_GROUPS.map((group) => group.app)).toEqual([
      'dashboards',
      'companies',
      'companies',
      'companies',
      'companies',
      'strategy_meeting',
      'calendar',
      'lead_finder',
      'ops',
      'finance',
    ])

    // The ticks keep their names: no change on the server.
    await user.click(
      within(dialog.getByRole('group', { name: 'Assistant' })).getByRole('checkbox', {
        name: 'Meetings',
      }),
    )
    await waitFor(() => {
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
        features: ['companies.call_logs'],
      })
    })
  })
})

describe('Home (T2-3 gives the Assistant its own card)', () => {
  it('keeps the Lead Finder card first, then Companies, and the Assistant’s card comes last', async () => {
    mockApi({})
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(<HomePage />, { queryClient })
    const assistant = await screen.findByRole('region', { name: 'Assistant' }, { timeout: LAZY })
    const companies = screen.getByRole('region', { name: 'Companies' })
    const leadFinder = screen.getByRole('region', { name: 'Lead Finder' })
    const runsCost = screen.getByRole('region', { name: 'Runs and cost' })
    const after = (one: HTMLElement, other: HTMLElement) =>
      Boolean(one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(leadFinder, companies)).toBe(true)
    // It comes late, where "Upcoming meetings" was, so its coming moves no other card.
    expect(after(runsCost, assistant)).toBe(true)
    expect(within(assistant).getByRole('link', { name: 'Open Today' })).toHaveAttribute(
      'href',
      TODAY_PATH,
    )
  })
})

describe('the rest of the app', () => {
  it('lists the projects as the menu reads: Reporting, Companies, Research, Deals, the Assistant, the Strategy meeting, Calendar, the Lead Finder, then Ops', () => {
    // PLAN-V29 put Research right after Companies (T3-3), then Deals (T5-5) ("Decided in chat", 5).
    // PLAN-V30 choice 18 put Dashboards first, above Home. PLAN-V31 (choices 22 and 24) named it
    // Reporting and put it right after Home: still the first project. PLAN-V35 (choice 5) put
    // Calendar right after the Assistant (T6-9) and Ops right after the Lead Finder (T4-3).
    // PLAN-V38 choice 1 put the Strategy meeting right after the Assistant, before Calendar.
    expect(MODULES.map((module) => module.name)).toEqual([
      'Reporting',
      'Companies',
      'Research',
      'Deals',
      'Assistant',
      'Strategy meeting',
      'Calendar',
      'Lead Finder',
      'Ops',
      // PLAN-V35 choice 5: Finance is last.
      'Finance',
    ])
    expect(ASSISTANT.app).toBe('companies')
  })

  it('opens the new addresses from the app shortcuts, each a real page', () => {
    const manifest = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', '..', 'public', 'manifest.webmanifest'),
        'utf8',
      ),
    ) as { shortcuts: { name: string; url: string }[] }
    expect(manifest.shortcuts.map((shortcut) => shortcut.url)).toEqual([
      TODAY_PATH,
      CALL_LOGS_PATH,
      MEETINGS_PATH,
      '/companies',
      '/start',
    ])
    for (const { url } of manifest.shortcuts) {
      expect(OLD_PATHS.some((old) => url.startsWith(old))).toBe(false)
      expect(matchRoutes(routes, url)?.at(-1)?.route.path, url).not.toBe('*')
    }
  })

  it('Deal review is built as the Deals tab, and its daily task list stays with Today', () => {
    // PLAN-V29 T5-5: it left the projects still to come.
    expect(PLANNED.find((project) => project.id === 'deal-review')).toBeUndefined()
    const deals = MODULES.find((module) => module.id === 'deals')
    expect(deals?.pages.map((page) => page.to)).toEqual(['/deals'])
    expect(deals?.description).not.toMatch(/task list/)
  })
})
