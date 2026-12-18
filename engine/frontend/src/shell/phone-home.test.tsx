/**
 * Home on a phone (PLAN-V33 T5-2, choices 30 to 32 and 34), at 390px against a fake server: the
 * parts in order, each row of "Your work" opening its project, the big number and what a screen
 * reader hears, the sheet with the top 3 and their one button each, the quick actions only for
 * someone they are open to (Log a call in Start a run's place, A3), Speak as the one Navy button,
 * Home's own top row, and Home unchanged from 640px up. Made-up names only: Northwind, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Route, RouterProvider, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { options as callNoteOptions } from '@/apps/assistant/card/fixtures'
import { LOG_A_CALL_HREF } from '@/apps/assistant/paths'
import { meeting, step, task, TEST_NOW, today, VITERA } from '@/apps/assistant/today/fixtures'
import { closeVoiceBar, isVoiceBarOpen } from '@/apps/assistant/voice/store'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { picksPage } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import { strategyNow } from '@/apps/strategy-meeting/now-fixtures'
import type { Feature } from '@/auth/can'
import { routes } from '@/router'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone, asWidth } from '@/test/screen'
import HomePage from './home'

const TASKS = '/api/v1/companies/assistant/tasks'
const CALL_NOTE_OPTIONS = '/api/v1/companies/call-notes/options'

// Pages load lazily in the whole app: one can take more than a second.
const LAZY = 5000
const SLOW = LAZY * 4

const SUMMARY = {
  since: '2026-10-21',
  total_cost_usd: '12.50',
  total_runs: 2,
  days: [{ date: '2026-11-19', runs: 2, cost_usd: '12.50' }],
}

interface Backend {
  today?: Today
  picks?: unknown
  deals?: unknown
  more?: Record<string, unknown>
}

/** The fake server: Today, the picks and the deals as asked; Runs and cost's spend. */
function stubBackend({ today: day, picks, deals, more = {} }: Backend = {}): Call[] {
  return mockApi({
    '/api/v1/companies/assistant/today': day,
    '/api/v1/companies/accounts/picks': picks,
    '/api/v1/companies/deals': deals,
    '/api/v1/runs/summary': SUMMARY,
    ...more,
  })
}

/** Where a link went. */
function Where() {
  const location = useLocation()
  return <p>At {`${location.pathname}${location.search}`}</p>
}

// The backend names Finance as a project with an open page, as the live one does (PLAN-V35
// choice 4), so My claims shows.
function withFinance(signIn: SignIn): SignIn {
  return signIn.state === 'signed_in' ? { ...signIn, openApps: ['finance'] } : signIn
}

const PLATFORM_ADMIN = withFinance(signedInAs('platform_admin', []))

/** Home at "/" on a phone, with every page it links to saying where it is. */
function renderHome(signIn: SignIn = PLATFORM_ADMIN) {
  asPhone()
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="*" element={<Where />} />
    </Routes>,
    { queryClient },
  )
}

/** True when `b` comes after `a` on the page. */
function follows(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
}

const needsYou = () => screen.getByRole('region', { name: 'Needs you today' })
const quickActions = () => screen.getByRole('region', { name: 'Quick actions' })
const yourWork = () => screen.getByRole('region', { name: 'Your work' })

/** The quick actions' names, in order. */
function actionNames(): string[] {
  return within(quickActions())
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

/** The big number: the button a screen reader hears as "N things need you today". */
function bigNumber(name: string | RegExp = /things? needs? you today$/) {
  return within(needsYou()).findByRole('button', { name })
}

/** A day with one of each kind Next up's list knows, and nothing else. */
function eachKind(): Today {
  return today({
    parts: ['tasks', 'meetings', 'calls', 'deals'],
    tasks: [task()],
    meetings: [],
    calls: { to_confirm: 2, needs_look: 0 },
    deals: [],
    deal_steps: [step()],
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  vi.useRealTimers()
  window.localStorage.clear()
  act(() => {
    closeVoiceBar()
  })
})

describe('Home on a phone (390px, PLAN-V33 T5-2)', () => {
  it('reads the greeting, Needs you today, the quick actions, Your work, then Runs and cost', async () => {
    stubBackend({ today: today() })
    renderHome()
    await bigNumber()
    const greeting = screen.getByRole('heading', { level: 1 })
    const cost = screen.getByRole('region', { name: 'Runs and cost' })
    expect(follows(greeting, needsYou())).toBe(true)
    expect(follows(needsYou(), quickActions())).toBe(true)
    expect(follows(quickActions(), yourWork())).toBe(true)
    expect(follows(yourWork(), cost)).toBe(true)
    // Its link to Admin is 44px tall on touch, as everything you tap (choice 39).
    expect(
      within(cost).getByRole('link', { name: 'Open Runs and cost in Admin' }).className,
    ).toContain('touch:min-h-11')
    // None of the laptop's parts: its cards, and "To be developed", which is in the Menu.
    expect(screen.queryByRole('region', { name: 'Lead Finder' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Companies' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'To be developed' })).toBeNull()
  })

  it('shows Runs and cost to the Platform admin only', async () => {
    stubBackend({ today: today() })
    renderHome(signedInAs('admin', []))
    await bigNumber()
    expect(screen.queryByRole('region', { name: 'Runs and cost' })).toBeNull()
  })
})

describe('Your work on a phone', () => {
  const ROWS = [
    { name: 'Reporting', to: '/reporting' },
    { name: 'Companies', to: '/companies' },
    { name: 'Research', to: '/research' },
    { name: 'Deals', to: '/deals' },
    // PLAN-V35 T6-9: one page, so it sits with the plain links, as in the side menu.
    { name: 'Calendar', to: '/calendar' },
    // Ops has one page (PLAN-V35 T4-3), so it sits with the plain links, as in the side menu.
    { name: 'Ops', to: '/ops/jobs' },
    { name: 'Assistant', to: '/assistant' },
    // PLAN-V38 choice 1: four pages, so it sits with the groups, right after the Assistant.
    { name: 'Strategy meeting', to: '/strategy-meeting' },
    { name: 'Lead Finder', to: '/results' },
    { name: 'Finance', to: '/finance/claims' },
  ]

  it('has a row for each project, in the side menu’s order, each at least 72px tall', () => {
    stubBackend()
    renderHome()
    const links = within(yourWork()).getAllByRole('link')
    expect(
      links.map((link) => ({
        name: link.getAttribute('aria-labelledby')
          ? document.getElementById(link.getAttribute('aria-labelledby') ?? '')?.textContent
          : null,
        to: link.getAttribute('href'),
      })),
    ).toEqual(ROWS)
    for (const link of links) {
      expect(link).toHaveClass('min-h-18')
      // Its icon, its name, its status line and an arrow.
      expect(link.querySelectorAll('svg')).toHaveLength(2)
    }
  })

  it.each(ROWS)('opens $name', async ({ name, to }) => {
    stubBackend()
    const { user } = renderHome()
    await user.click(within(yourWork()).getByRole('link', { name }))
    expect(await screen.findByText(`At ${to}`)).toBeInTheDocument()
  })

  it('reads each row’s status line as its description, with the number in bold', async () => {
    stubBackend({ deals: { items: [], total: 2, limit: 1, offset: 0 } })
    renderHome()
    const deals = within(yourWork()).getByRole('link', { name: 'Deals' })
    await waitFor(() => {
      expect(deals).toHaveAccessibleDescription('2 deals need a next step')
    })
    expect(within(deals).getByText('2 deals').tagName).toBe('STRONG')
  })

  it('reads the Strategy meeting’s line from where its week is, as Home’s card says it', async () => {
    stubBackend({ more: { '/api/v1/strategy-meeting/now': strategyNow() } })
    renderHome()
    const row = within(yourWork()).getByRole('link', { name: 'Strategy meeting' })
    await waitFor(() => {
      expect(row).toHaveAccessibleDescription('Your updates for tomorrow · 2 to check')
    })
    expect(within(row).getByText('2 to check').tagName).toBe('STRONG')
  })

  it('shows the name and the arrow only when a status line can’t load', async () => {
    const calls = stubBackend({
      deals: () => Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 }),
    })
    renderHome()
    await waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/companies/deals')).toBe(true)
    })
    const deals = within(yourWork()).getByRole('link', { name: 'Deals' })
    await waitFor(() => {
      expect(deals.querySelector('[data-slot="status-room"]')).toBeNull()
    })
    expect(deals).toHaveAccessibleDescription('')
    expect(deals).toHaveTextContent(/^Deals$/)
  })

  it('opens the Lead Finder on Start for someone who can’t see Results', () => {
    stubBackend()
    renderHome(signedInAs('staff', ['lead_finder.start_run']))
    expect(within(yourWork()).getByRole('link', { name: 'Lead Finder' })).toHaveAttribute(
      'href',
      '/start',
    )
  })
})

describe('Needs you today on a phone', () => {
  it('counts Next up’s list without the company worth a call, as a screen reader hears it', async () => {
    // An overdue task, a meeting at 10:00 (within 2 hours), a task due today, 3 calls to confirm
    // and a company worth a call: 6 things, and the company isn't one.
    stubBackend({
      today: today({ meetings: [meeting()], deals: [] }),
      picks: picksPage(),
    })
    renderHome()
    const number = await bigNumber('6 things need you today')
    // The number rolls (the motion kit's RollingNumber) in `text-figure`, with its word beside it.
    expect(number.querySelector('.text-figure')).toHaveTextContent(/^6/)
    expect(within(number).getByText('things')).toHaveClass('text-section')
    expect(number).toHaveAccessibleDescription(
      '1 overdue task, 1 meeting at 10:00 am, 1 task due today and 3 more',
    )
  })

  it('reads one thing in the singular, and names each kind with its count', async () => {
    stubBackend({ today: eachKind() })
    const { unmount } = renderHome()
    // The overdue task, the Off track deal step and 2 calls to confirm.
    expect(await bigNumber('4 things need you today')).toHaveAccessibleDescription(
      '1 overdue task, 1 deal step, 2 calls to confirm',
    )
    unmount()

    stubBackend({
      today: today({
        tasks: [task()],
        meetings: [],
        calls: { to_confirm: 0, needs_look: 1 },
        deals: [],
      }),
    })
    renderHome()
    const one = await bigNumber('1 thing needs you today')
    expect(within(one).getByText('thing')).toBeInTheDocument()
    expect(one).toHaveAccessibleDescription('1 overdue task')
  })

  it('says "Nothing needs you today." with no number on a clear day', async () => {
    stubBackend({
      today: today({ tasks: [], meetings: [], calls: { to_confirm: 0, needs_look: 0 }, deals: [] }),
      picks: picksPage(),
    })
    renderHome()
    expect(await within(needsYou()).findByText('Nothing needs you today.')).toHaveClass(
      'font-serif',
    )
    expect(within(needsYou()).queryByRole('button')).toBeNull()
    expect(within(needsYou()).getByRole('link', { name: 'See all in Today' })).toHaveAttribute(
      'href',
      '/assistant',
    )
  })

  it('says "Nothing needs you right now." as Today does, while a meeting is still to come', async () => {
    stubBackend({
      today: today({
        tasks: [],
        meetings: [
          meeting({ starts_at: '2026-11-19T15:00:00+11:00', ends_at: '2026-11-19T16:00:00+11:00' }),
        ],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
      }),
    })
    renderHome()
    expect(await within(needsYou()).findByText('Nothing needs you right now.')).toHaveClass(
      'font-serif',
    )
    expect(within(needsYou()).queryByText('Nothing needs you today.')).toBeNull()
  })

  it('opens a sheet with the top 3, each with its one button, and See all in Today', async () => {
    stubBackend({ today: eachKind() })
    const { user } = renderHome()
    await user.click(await bigNumber())
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    const items = within(sheet).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    const [overdue, dealStep, calls] = items as [HTMLElement, HTMLElement, HTMLElement]
    expect(overdue).toHaveTextContent('Call Jo Sample about the quote')
    // Described by its title, after what its icon says ("Call:").
    expect(within(overdue).getByRole('button', { name: 'Done' })).toHaveAccessibleDescription(
      /^Call:\s?Call Jo Sample about the quote$/,
    )
    expect(within(dealStep).getByRole('link', { name: 'Add a step' })).toHaveAttribute(
      'href',
      '/deals/501',
    )
    expect(within(calls).getByRole('link', { name: 'Confirm' })).toHaveAttribute(
      'href',
      callLogsHref('to_confirm'),
    )
    expect(within(sheet).getByRole('link', { name: 'See all in Today' })).toHaveAttribute(
      'href',
      '/assistant',
    )

    await user.click(within(sheet).getByRole('link', { name: 'See all in Today' }))
    expect(await screen.findByText('At /assistant')).toBeInTheDocument()
  })

  it('gives a meeting, a pre-read and the company worth a call Open', async () => {
    stubBackend({
      today: today({
        parts: ['meetings', 'pre_reads'],
        tasks: [],
        meetings: [meeting({ company: VITERA })],
        pre_reads: [
          {
            form_id: '0f3c9a2e-1111-2222-3333-555555555555',
            company: { key: '301', name: 'Northwind Pty Ltd' },
            title: 'Fitout brief',
            starts_at: '2026-11-20T10:00:00+11:00',
            sent_by: 'Jo Sample',
          },
        ],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
      }),
      picks: picksPage(),
    })
    const { user } = renderHome(
      signedInAs('staff', ['companies.meetings', 'companies.companies', 'companies.research']),
    )
    await user.click(await bigNumber('2 things need you today'))
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    const opens = within(sheet).getAllByRole('link', { name: 'Open' })
    expect(opens.map((link) => link.getAttribute('href'))).toEqual([
      '/assistant',
      '/assistant/meetings/0f3c9a2e-1111-2222-3333-555555555555',
      '/companies/9001',
    ])
  })

  it('closes the sheet on Done, marks the task done, and its toast can undo it', async () => {
    // The server's Today follows the task: done, it leaves; opened again, it is back.
    let done = false
    const change = (to: boolean) => () => {
      done = to
      return new Response(null, { status: 204 })
    }
    const calls = stubBackend({
      more: {
        '/api/v1/companies/assistant/today': () => {
          const day = eachKind()
          return Response.json(done ? { ...day, tasks: [] } : day)
        },
        [`${TASKS}/t1/done`]: change(true),
        [`${TASKS}/t1/reopen`]: change(false),
      },
    })
    const { user } = renderHome()
    await user.click(await bigNumber('4 things need you today'))
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    await user.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Needs you today' })).toBeNull()
    })
    expect(await bigNumber('3 things need you today')).toBeInTheDocument()
    await waitFor(() => {
      expect(calls.filter((call) => call.path === `${TASKS}/t1/done`)).toHaveLength(1)
    })
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await bigNumber('4 things need you today')).toBeInTheDocument()
    await waitFor(() => {
      expect(calls.filter((call) => call.path === `${TASKS}/t1/reopen`)).toHaveLength(1)
    })
  })

  it('gives a Viewer Open for a task, never Done', async () => {
    stubBackend({ today: eachKind() })
    const { user } = renderHome(
      signedInAs('viewer', ['companies.call_logs', 'companies.companies', 'companies.deals']),
    )
    await user.click(await bigNumber())
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    expect(within(sheet).queryByRole('button', { name: 'Done' })).toBeNull()
    expect(within(sheet).getAllByRole('link', { name: 'Open' })[0]).toHaveAttribute(
      'href',
      '/companies/201',
    )
  })
})

describe('the quick actions on a phone', () => {
  it('are Speak, Your updates, Find a company, Start a run and New claim, in that order, with their names under them', () => {
    stubBackend()
    renderHome()
    expect(actionNames()).toEqual([
      'Speak',
      'Your updates',
      'Find a company',
      'Start a run',
      'New claim',
    ])
    // Your updates opens Status updates (PLAN-V38 T7-2, choice 41).
    expect(within(quickActions()).getByRole('link', { name: 'Your updates' })).toHaveAttribute(
      'href',
      '/strategy-meeting/updates',
    )
    // New claim opens My claims with the form open (PLAN-V35 T2-4). Four sit in a row, and the
    // fifth under them (how it sits is TBC at Al-khair's look).
    expect(within(quickActions()).getByRole('link', { name: 'New claim' })).toHaveAttribute(
      'href',
      '/finance/claims?new=1',
    )
    expect(within(quickActions()).getByRole('list')).toHaveClass('grid-cols-4')
    expect(within(quickActions()).getByRole('link', { name: 'Start a run' })).toHaveAttribute(
      'href',
      '/start',
    )
    for (const square of quickActions().querySelectorAll('[data-slot="action-square"]')) {
      expect(square).toHaveClass('size-16', 'rounded-lg')
      expect(square).not.toHaveClass('rounded-full')
    }
  })

  it('has Speak as the one Navy button', async () => {
    stubBackend({ today: today() })
    renderHome()
    await bigNumber()
    const navy = document.querySelectorAll('.bg-primary, [data-variant="default"]')
    expect(navy).toHaveLength(1)
    expect(within(quickActions()).getByRole('button', { name: 'Speak' })).toContainElement(
      navy[0] as HTMLElement,
    )
  })

  it('opens the voice bar from Speak, as V does', async () => {
    stubBackend()
    const { user } = renderHome()
    await user.click(within(quickActions()).getByRole('button', { name: 'Speak' }))
    expect(isVoiceBarOpen()).toBe(true)
  })

  it('opens a sheet with the search from Find a company, and Enter opens Companies', async () => {
    stubBackend()
    const { user } = renderHome()
    await user.click(within(quickActions()).getByRole('button', { name: 'Find a company' }))
    const sheet = await screen.findByRole('dialog', { name: 'Find a company' })
    const box = within(sheet).getByRole('searchbox', { name: 'Find a company and prep a call' })
    await waitFor(() => {
      expect(box).toHaveFocus()
    })
    await user.type(box, 'Northwind{Enter}')
    expect(await screen.findByText('At /companies?q=Northwind')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Find a company' })).toBeNull()
  })

  it.each<{ who: string; signIn: SignIn; names: string[] }>([
    {
      who: 'a Viewer: no Speak, Start a run or Log a call, which change things',
      signIn: signedInAs('viewer', [
        'companies.call_logs',
        'companies.companies',
        'lead_finder.start_run',
      ]),
      names: ['Find a company'],
    },
    {
      who: 'someone who logs calls but can’t start a run: Log a call in its place',
      signIn: signedInAs('staff', ['companies.call_logs']),
      names: ['Speak', 'Log a call'],
    },
    {
      who: 'someone who may start a run and log calls: Start a run, not Log a call',
      signIn: signedInAs('staff', ['companies.call_logs', 'lead_finder.start_run']),
      names: ['Speak', 'Start a run'],
    },
    {
      who: 'someone with Meetings only: Speak, and no Log a call',
      signIn: signedInAs('staff', ['companies.meetings']),
      names: ['Speak'],
    },
    {
      who: 'someone without the Assistant',
      signIn: signedInAs('staff', ['companies.companies', 'lead_finder.start_run']),
      names: ['Find a company', 'Start a run'],
    },
  ])('shows each only to someone it is open to: $who', async ({ signIn, names }) => {
    // Call notes are on, so Log a call may show (T5-5).
    stubBackend({ more: { [CALL_NOTE_OPTIONS]: callNoteOptions() } })
    renderHome(signIn)
    await waitFor(() => {
      expect(actionNames()).toEqual(names)
    })
  })

  it('opens Call logs with a new call from Log a call', async () => {
    stubBackend({ more: { [CALL_NOTE_OPTIONS]: callNoteOptions() } })
    renderHome(signedInAs('staff', ['companies.call_logs']))
    const log = await within(quickActions()).findByRole('link', { name: 'Log a call' })
    expect(log).toHaveAttribute('href', LOG_A_CALL_HREF)
    expect(LOG_A_CALL_HREF).toBe(callLogsHref('to_confirm', { log: true }))
  })

  it.each([
    { why: 'call notes are off', answer: callNoteOptions({ enabled: false }) },
    { why: 'the switch can’t be read', answer: undefined },
  ])('leaves Log a call out while $why, as Ctrl+K does (PLAN-V33 T5-5)', async ({ answer }) => {
    const calls = stubBackend({ more: answer ? { [CALL_NOTE_OPTIONS]: answer } : {} })
    renderHome(signedInAs('staff', ['companies.call_logs']))
    // Its place goes once the switch is known: a tap would land on "Call notes are switched off".
    await waitFor(() => {
      expect(quickActions().querySelector('[data-slot="action-waiting"]')).toBeNull()
    })
    expect(calls.some((call) => call.path === CALL_NOTE_OPTIONS)).toBe(true)
    expect(actionNames()).toEqual(['Speak'])
    expect(within(quickActions()).queryByRole('link', { name: 'Log a call' })).toBeNull()
  })

  it('keeps Log a call’s place, unseen, while the switch is on its way, so nothing moves (T5-5)', async () => {
    stubBackend({ more: { [CALL_NOTE_OPTIONS]: callNoteOptions() } })
    const answered = globalThis.fetch
    let answer: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      answer = resolve
    })
    vi.stubGlobal('fetch', async (request: Request) => {
      if (new URL(request.url).pathname === CALL_NOTE_OPTIONS) await held
      return answered(request)
    })
    renderHome(signedInAs('staff', ['companies.call_logs']))

    // While it waits: Speak, then Log a call's place, held by an unseen copy no one can reach.
    const list = within(quickActions()).getByRole('list')
    await waitFor(() => {
      expect(list.querySelector('[data-slot="action-waiting"]')).not.toBeNull()
    })
    const place = list.querySelector('[data-slot="action-waiting"]')
    expect(place).toHaveAttribute('aria-hidden', 'true')
    expect(place).toHaveClass('invisible')
    expect(place).toHaveTextContent('Log a call')
    expect(place?.querySelector('a, button')).toBeNull()
    expect(actionNames()).toEqual(['Speak'])
    expect(list.children).toHaveLength(2)

    // Call notes are on: Log a call takes that same place.
    answer()
    const log = await within(quickActions()).findByRole('link', { name: 'Log a call' })
    expect(list.children).toHaveLength(2)
    expect(list.children[1]).toContainElement(log)
    expect(list.querySelector('[data-slot="action-waiting"]')).toBeNull()
  })

  it('has no quick actions for someone none is open to', () => {
    stubBackend()
    renderHome(signedInAs('staff', ['lead_finder.results', 'companies.deals']))
    expect(screen.queryByRole('region', { name: 'Quick actions' })).toBeNull()
  })
})

describe('Home’s top row on a phone', () => {
  const EVERY_TICK: Feature[] = [
    'companies.call_logs',
    'companies.companies',
    'lead_finder.start_run',
    'lead_finder.results',
  ]

  function stubSignedIn(): void {
    const signIn = signedInAs('staff', EVERY_TICK)
    stubBackend({
      today: today(),
      more: {
        '/api/v1/auth/me': {
          auth_required: true,
          user: signIn.state === 'signed_in' ? signIn.user : null,
          session: null,
          platform_admin_name: 'Al Sample',
        },
      },
    })
  }

  function renderAppAt(path: string) {
    const router = createMemoryRouter(routes, { initialEntries: [path] })
    return {
      ...renderWithProviders(<RouterProvider router={router} />, { withRouter: false }),
      router,
    }
  }

  const row = () => document.querySelector<HTMLElement>('[data-slot="home-row"]')

  it(
    'has the account menu on the left, "Contour" in the middle and search on the right, each 44px',
    async () => {
      asPhone()
      stubSignedIn()
      renderAppAt('/')
      await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
      const top = await waitFor(() => {
        const found = row()
        expect(found).not.toBeNull()
        return found as HTMLElement
      })
      const account = await within(top).findByRole('button', { name: 'Account menu, Jo Sample' })
      const name = within(top).getByText('Contour')
      const search = within(top).getByRole('button', { name: 'Go to a page' })
      expect(follows(account, name)).toBe(true)
      expect(follows(name, search)).toBe(true)
      for (const button of [account, search])
        expect(button).toHaveClass('touch:h-11', 'max-sm:w-11')
      // No breadcrumbs, and no Speak: it is one of Home's quick actions.
      expect(within(top).queryByRole('navigation')).toBeNull()
      expect(within(top).queryByRole('button', { name: /^Speak/ })).toBeNull()
    },
    SLOW,
  )

  it(
    'is on Home only: other pages keep their bar, with its breadcrumbs',
    async () => {
      asPhone()
      stubSignedIn()
      renderAppAt('/runs')
      expect(
        await screen.findByRole('navigation', { name: 'breadcrumb' }, { timeout: LAZY }),
      ).toBeInTheDocument()
      expect(row()).toBeNull()
    },
    SLOW,
  )

  it.each([640, 768, 1280, 1440])(
    'isn’t there at %ipx',
    async (width) => {
      asWidth(width)
      stubSignedIn()
      renderAppAt('/')
      await screen.findByRole('heading', { level: 1 }, { timeout: LAZY })
      expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toBeInTheDocument()
      expect(row()).toBeNull()
    },
    SLOW,
  )

  it(
    'holds the top bar’s own menus: one opened on Home stays open on the next page',
    async () => {
      asPhone()
      stubSignedIn()
      const { user, router } = renderAppAt('/')
      const top = await waitFor(() => {
        const found = row()
        expect(found).not.toBeNull()
        return found as HTMLElement
      })
      await user.click(within(top).getByRole('button', { name: 'Go to a page' }))
      expect(await screen.findByRole('dialog', { name: 'Go to a page' })).toBeInTheDocument()
      await act(async () => {
        await router.navigate('/runs')
      })
      // The bar has its breadcrumbs again (hidden from a screen reader while the menu is open).
      await waitFor(
        () => {
          expect(row()).toBeNull()
        },
        { timeout: LAZY },
      )
      expect(screen.getByRole('navigation', { name: 'breadcrumb', hidden: true })).toBeVisible()
      expect(screen.getByRole('dialog', { name: 'Go to a page' })).toBeInTheDocument()
      // Closed there, it is closed for the next page too.
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Go to a page' })).toBeNull()
      })
    },
    SLOW,
  )
})

describe('Home from 640px up (PLAN-V33 choice 30)', () => {
  it.each([640, 768, 1280, 1440])('is unchanged at %ipx', async (width) => {
    asWidth(width)
    stubBackend({ today: today() })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), PLATFORM_ADMIN)
    renderWithProviders(<HomePage />, { queryClient })
    expect(await within(needsYou()).findAllByRole('listitem')).toHaveLength(3)
    expect(within(quickActions()).getByRole('link', { name: 'Start a run' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Lead Finder' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'To be developed' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Your work' })).toBeNull()
    expect(within(needsYou()).queryByRole('button', { name: /need you today$/ })).toBeNull()
  })
})
