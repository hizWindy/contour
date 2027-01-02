/**
 * Calendar as a project of the website (PLAN-V35 T6-9, choices 4, 5 and 47), in the whole app
 * against the fake backend (`fake-server.ts`): its place in the lists, who sees it, its page
 * leaving the projects still to be developed, Ctrl+K, its card on Home, its rows in the profile
 * menu, and what it asks for ahead. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, matchRoutes, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { Command, CommandList } from '@/components/ui/command'
import { HOME_ORDER, MODULES, PHONE_ORDER, PLANNED } from '@/modules'
import { routes } from '@/router'
import { byBestMatch } from '@/shell/command-order'
import { visibleModules } from '@/shell/visible-modules'
import { SAMPLE_USER } from '@/test/fake-auth'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { bookingServer } from './booking/fake-server'
import CalendarCommands from './commands'
import {
  calendarServer,
  CONNECTION_PATH,
  RANGE_PATH,
  sentTo,
  WEEK_PATH,
  WITH_MEETINGS,
} from './fake-server'
import { NEXT_MONDAY, NOT_CONNECTED, noWeek, NOW } from './fixtures'
import { CALENDAR_MODULE } from './module'
import { prefetchCalendar, prefetchCalendarHome } from './prefetch'
import { connectingDone } from './use-connect'

const LAZY = 5000
const GREETING = /^Good (morning|afternoon|evening)/

function person(role: 'staff' | 'viewer' | 'admin', features: string[]): SignIn {
  return { state: 'signed_in', user: { ...SAMPLE_USER, role, apps: [], features } }
}

const names = (signIn: SignIn): string[] => visibleModules(signIn).map((module) => module.name)

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return {
    ...renderWithProviders(<RouterProvider router={router} />, { withRouter: false }),
    router,
  }
}

const mainMenu = () => within(screen.getByRole('navigation', { name: 'Main menu' }))

beforeEach(() => {
  connectingDone()
})

afterEach(() => {
  connectingDone()
})

describe('Calendar in the lists', () => {
  it('comes after the Assistant and the Strategy meeting in the menu’s list and in Home’s, and brings no phone action', () => {
    // PLAN-V38 choice 1 put the Strategy meeting right after the Assistant, before Calendar.
    const menu = MODULES.map((module) => module.name)
    expect(menu.indexOf('Calendar')).toBe(menu.indexOf('Strategy meeting') + 1)
    expect(menu.indexOf('Strategy meeting')).toBe(menu.indexOf('Assistant') + 1)
    expect(menu.indexOf('Calendar')).toBe(menu.indexOf('Lead Finder') - 1)
    const home = HOME_ORDER.map((module) => module.name)
    // Home's order (choice 5): ..., the Assistant, the Strategy meeting, Calendar, Ops, Finance.
    expect(home.slice(home.indexOf('Assistant'), home.indexOf('Assistant') + 4)).toEqual([
      'Assistant',
      'Strategy meeting',
      'Calendar',
      'Ops',
    ])
    expect(PHONE_ORDER).not.toContain(CALENDAR_MODULE)
    expect(CALENDAR_MODULE.phoneActions).toBeUndefined()
  })

  it('is one page behind its own tick, Stone like Reporting', () => {
    expect(CALENDAR_MODULE.pages.map((page) => [page.to, page.label, page.features])).toEqual([
      ['/calendar', 'Calendar', ['calendar.book']],
    ])
    expect(CALENDAR_MODULE.app).toBe('calendar')
    expect(CALENDAR_MODULE.tone).toBeUndefined()
  })

  it('has left the projects still to be developed: only the Company hub is there', () => {
    expect(PLANNED.map((project) => project.id)).toEqual(['company-hub'])
    expect(MODULES).toContain(CALENDAR_MODULE)
    expect(matchRoutes(routes, '/calendar')?.at(-1)?.route.path).toBe('calendar')
  })

  it('brings "Book a meeting": a quick action on Home and a late Ctrl+K entry, for who may book', () => {
    // PLAN-V35 T6-4 and T6-9: both open the tab with the booking card open. Never for a Viewer.
    expect(CALENDAR_MODULE.homeActions).toEqual([
      expect.objectContaining({ id: 'book-meeting', features: ['calendar.book'], write: true }),
    ])
    expect(CALENDAR_MODULE.commands).toBeDefined()
  })

  it('shows with its tick only: each role may have it, an Admin has every tick', () => {
    expect(names(person('staff', ['companies.companies']))).not.toContain('Calendar')
    expect(names(person('staff', ['calendar.book']))).toEqual(['Calendar'])
    expect(names(person('viewer', ['calendar.book']))).toEqual(['Calendar'])
    expect(names(person('admin', []))).toContain('Calendar')
    expect(names({ state: 'off' })).toContain('Calendar')
  })

  it.each(['calendar', 'open calendar', 'outlook', 'connect outlook', 'diary'])(
    'Ctrl+K finds Calendar first by "%s"',
    (typed) => {
      expect(byBestMatch(MODULES, { state: 'off' }, typed)[0]?.name).toBe('Calendar')
    },
  )
})

describe('"Book a meeting" in Ctrl+K', () => {
  function renderCommands(signIn: SignIn) {
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signIn)
    const go = vi.fn()
    const result = renderWithProviders(
      <Command>
        <CommandList>
          <CalendarCommands go={go} run={vi.fn()} />
        </CommandList>
      </Command>,
      { queryClient },
    )
    return { ...result, go }
  }

  it('opens the Calendar tab with the booking card open', async () => {
    const { user, go } = renderCommands(person('staff', ['calendar.book']))
    await user.click(screen.getByRole('option', { name: 'Book a meeting' }))
    expect(go).toHaveBeenCalledWith('/calendar?book=1')
  })

  it('is not there for a Viewer, or without the Calendar tick', () => {
    renderCommands(person('viewer', ['calendar.book']))
    expect(screen.queryByRole('option', { name: 'Book a meeting' })).toBeNull()
    renderCommands(person('staff', ['companies.companies']))
    expect(screen.queryByRole('option', { name: 'Book a meeting' })).toBeNull()
  })
})

describe('what Calendar asks for ahead', () => {
  function clientFor(signIn: SignIn) {
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), signIn)
    return client
  }

  it('asks for the week in the address while the tab’s code downloads', async () => {
    const server = calendarServer()
    const client = clientFor(person('staff', ['calendar.book']))

    prefetchCalendar({
      client,
      params: {},
      search: new URLSearchParams(`week=${NEXT_MONDAY}`),
    })
    prefetchCalendar({ client, params: {}, search: new URLSearchParams() })

    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH).map((call) => call.search.get('start'))).toEqual([
        NEXT_MONDAY,
        null,
      ])
    })
  })

  it('asks for client meetings too, with the Meetings tick, for the same days (PLAN-V41)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
    const server = calendarServer({ features: WITH_MEETINGS })
    const client = clientFor(person('staff', WITH_MEETINGS))
    const ahead = (search: string): void => {
      prefetchCalendar({ client, params: {}, search: new URLSearchParams(search) })
    }
    const asked = (path: string): string[] =>
      sentTo(server, 'GET', path).map(({ search }) => search.toString())

    ahead('')
    ahead('time=day')
    await waitFor(() => {
      expect(asked(RANGE_PATH)).toEqual([''])
    })
    expect(asked(WEEK_PATH)).toEqual([''])

    // A month is asked for in whole weeks, and a plain address as the last choice kept here.
    ahead('time=month&month=2027-01')
    window.localStorage.setItem('calendar.view', '{"look":"table","time":"month"}')
    ahead('')
    await waitFor(() => {
      expect(asked(RANGE_PATH)).toHaveLength(3)
    })
    window.localStorage.clear()
    expect(asked(RANGE_PATH).slice(1)).toEqual([
      'start=2026-12-28&days=35',
      'start=2026-11-30&days=35',
    ])
    expect(asked(WEEK_PATH)).toEqual(asked(RANGE_PATH))
  })

  it('asks for this week for Home, once', async () => {
    const server = calendarServer()
    const client = clientFor(person('staff', ['calendar.book']))

    prefetchCalendarHome(client)
    prefetchCalendarHome(client)

    await waitFor(() => {
      expect(sentTo(server, 'GET', WEEK_PATH)).toHaveLength(1)
    })
  })

  it('asks for nothing without the tick', async () => {
    const server = calendarServer()
    const client = clientFor(person('staff', ['companies.companies']))

    prefetchCalendar({ client, params: {}, search: new URLSearchParams() })
    prefetchCalendarHome(client)
    await Promise.resolve()

    expect(server.sent).toEqual([])
  })
})

describe('Calendar in the whole app', () => {
  beforeEach(() => {
    asLaptop()
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  })

  it('is a plain link in the menu, a card on Home with today’s events, and opens its week', async () => {
    calendarServer()
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })

    const link = mainMenu().getByRole('link', { name: 'Calendar' })
    expect(link).toHaveAttribute('href', '/calendar')
    expect(mainMenu().queryByRole('group', { name: 'Calendar' })).toBeNull()

    const card = await screen.findByRole('region', { name: 'Calendar' }, { timeout: LAZY })
    expect(
      await within(card).findByRole('heading', { level: 3, name: 'Today' }, { timeout: LAZY }),
    ).toBeVisible()
    expect(within(card).getByText('Northwind fit-out meeting')).toBeInTheDocument()
    // Calendar is built: it isn't under "To be developed" any more.
    expect(
      within(screen.getByRole('region', { name: 'To be developed' })).queryByText('Calendar'),
    ).toBeNull()

    await user.click(link)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Calendar' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('button', { name: /^Northwind fit-out meeting/ }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(link).toHaveAttribute('aria-current', 'page')
  })

  it('has "Book a meeting" among Home’s quick actions, and it opens the booking card', async () => {
    const server = bookingServer()
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    const actions = await screen.findByRole('region', { name: 'Quick actions' }, { timeout: LAZY })
    const book = within(actions).getByRole('link', { name: 'Book a meeting' })
    expect(book).toHaveAttribute('href', '/calendar?book=1')

    await user.click(book)
    const dialog = await screen.findByRole('dialog', { name: 'Book a meeting' }, { timeout: LAZY })
    expect(
      await within(dialog).findByRole('button', { name: 'Book it' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(server.drafts()).toHaveLength(1)
    })
  })

  it('keeps "Book a meeting" off Home for a Viewer', async () => {
    calendarServer({ role: 'viewer' })
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await screen.findByRole('region', { name: 'Calendar' }, { timeout: LAZY })
    expect(screen.queryByRole('link', { name: 'Book a meeting' })).toBeNull()
  })

  it('opens the tab on the Connect prompt for someone not connected, with no grid first', async () => {
    const server = calendarServer({ connection: NOT_CONNECTED, week: noWeek('not_connected') })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    // The frame has read whether Outlook is connected.
    await waitFor(
      () => {
        expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(1)
      },
      { timeout: LAZY },
    )
    const card = await screen.findByRole('region', { name: 'Calendar' }, { timeout: LAZY })
    expect(
      await within(card).findByRole(
        'button',
        { name: 'Connect Outlook calendar' },
        { timeout: LAZY },
      ),
    ).toBeEnabled()

    await user.click(mainMenu().getByRole('link', { name: 'Calendar' }))
    expect(
      await screen.findByRole(
        'heading',
        { level: 2, name: 'Connect your Outlook calendar to see your week here.' },
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="week-grid"]')).toBeNull()
  })

  it('has its rows in the profile menu', async () => {
    calendarServer({ connection: NOT_CONNECTED, week: noWeek('not_connected') })
    const { user } = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })

    // The side menu's account button (jsdom draws the top bar's too).
    const [account] = screen.getAllByRole('button', { name: /Jo Sample/ })
    if (!account) throw new Error('No account button')
    await user.click(account)
    const menu = await screen.findByRole('menu')
    expect(
      await within(menu).findByRole(
        'menuitem',
        { name: 'Connect Outlook calendar' },
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    // Before "Change password" and "Sign out".
    const items = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent)
    expect(items.indexOf('Connect Outlook calendar')).toBeLessThan(items.indexOf('Change password'))
  })

  it('is nowhere for someone without the tick, and nothing of Calendar’s is asked for', async () => {
    const server = calendarServer({ features: ['companies.companies'] })
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: GREETING }, { timeout: LAZY })
    await screen.findByRole('region', { name: 'Companies' }, { timeout: LAZY })

    expect(mainMenu().queryByRole('link', { name: 'Calendar' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Calendar' })).toBeNull()
    expect(server.sent.filter((call) => call.path.includes('/calendar'))).toEqual([])
  })

  it('says the page is not open to someone without the tick who types its address', async () => {
    const server = calendarServer({ features: ['companies.companies'] })
    renderAt('/calendar')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Not open to you' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(server.sent.filter((call) => call.path.includes('/calendar'))).toEqual([])
  })
})
