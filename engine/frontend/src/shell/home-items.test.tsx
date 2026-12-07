/**
 * Other projects' items in Home's "Needs you today" (PLAN-V35 T1-4, choice 7), against a fake
 * server, on a laptop and on a phone:
 *
 * - someone who can open Today gets an item among the top 3, from Today's own answer, with no
 *   request for the items on their own;
 * - someone who can't (no Call logs or Meetings tick) gets their items from `GET /today/items`,
 *   with the same rows, and never asks Today. They get every item, 10 at most, and never a
 *   count of "more": this card is the only place they have for them (PLAN-V35 T1-5);
 * - someone who can open Today keeps the top 3, with "See all in Today" as the way to the rest;
 * - with no item, their Home is what it was: no "Needs you today", and no box;
 * - the card comes after Home's other cards, so its coming moves none of them;
 * - who gets the card is one answer on a laptop and on a phone, whichever projects they see;
 * - and Home asks for the right one ahead, while its code downloads.
 *
 * Made-up names only: the project "sample", Jo Sample, Sample Logistics Pty Ltd.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Today, TodayItem } from '@/api/types'
import { item, task, TEST_NOW, today, waitingItem } from '@/apps/assistant/today/fixtures'
import { signedInAs } from '@/apps/research/test-reports'
import { routes } from '@/router'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { HOME_ORDER, MODULES, PHONE_ORDER } from '@/modules'
import HomePage from './home'
import { openTodayFor } from './home-data'
import { prefetchPage } from './prefetch'

const TODAY = '/api/v1/companies/assistant/today'
const ITEMS = '/api/v1/today/items'

/** Sees the Assistant: the Call logs tick. */
const REP = signedInAs('staff', ['companies.call_logs'])
/** Can't open Today: the Lead Finder's Results only, like an approver with no BD ticks. */
const NO_TODAY = signedInAs('staff', ['lead_finder.results'])
const VIEWER_NO_TODAY = signedInAs('viewer', ['lead_finder.results'])
/** Sees Reporting alone: a project that isn't among the phone's quick actions (`PHONE_ORDER`). */
const REPORTING_ONLY = signedInAs('staff', ['dashboards.bd'])

function Where() {
  const location = useLocation()
  return <p>At {`${location.pathname}${location.search}`}</p>
}

interface Backend {
  today?: Today
  /** What `GET /today/items` answers: none answers 404. */
  items?: TodayItem[]
}

function stubBackend({ today: day, items }: Backend = {}): Call[] {
  return mockApi({
    [TODAY]: day,
    [ITEMS]: items ? { items } : undefined,
    '/api/v1/runs': { items: [], total: 0 },
    '/api/v1/lead-finder/leads/facets': { result: [], trigger: [] },
    '/api/v1/lead-finder/leads': { items: [], total: 0 },
  })
}

function renderHome(signIn: SignIn) {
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

const needsYou = () => screen.getByRole('region', { name: 'Needs you today' })
const asked = (calls: readonly Call[], path: string): number =>
  calls.filter((call) => call.path === path).length

/** Five items, as the server orders them: two for Next up, then three that wait. */
function fiveItems(): TodayItem[] {
  return [
    item({ due_at: '2026-11-18T21:30:00Z' }),
    item({
      id: 'sample:report',
      kind: 'weekly_report',
      title: 'Send the weekly report',
      line: null,
      link: '/sample/report',
    }),
    waitingItem(),
    waitingItem({
      id: 'sample:statement',
      title: 'Card statement to code',
      count: null,
      link: '/sample/statement',
    }),
    waitingItem({ id: 'sample:old', title: 'Old variations', count: 2, link: '/sample/jobs' }),
  ]
}

/** Five more for Next up, so with `fiveWaiting` it is the most the server sends: 5 a place. */
function fiveNextUp(): TodayItem[] {
  return [
    item({ due_at: '2026-11-18T21:30:00Z' }),
    item({ id: 'sample:report', title: 'Send the weekly report', line: null, link: '/sample/a' }),
    item({ id: 'sample:handover', title: 'Finish the handover', line: null, link: '/sample/b' }),
    item({ id: 'sample:quote', title: 'Check the quote', line: null, link: '/sample/c' }),
    item({ id: 'sample:photos', title: 'Add the site photos', line: null, link: '/sample/d' }),
  ]
}

function fiveWaiting(): TodayItem[] {
  return [
    waitingItem(),
    waitingItem({ id: 'sample:w2', title: 'Card statement to code', count: null }),
    waitingItem({ id: 'sample:w3', title: 'Old variations', count: 2 }),
    waitingItem({ id: 'sample:w4', title: 'Jobs with no manager', count: 3 }),
    waitingItem({ id: 'sample:w5', title: 'Timesheets to sign', count: null }),
  ]
}

/** The ten titles, as each row starts, in the server's order. */
const TEN_TITLES = [
  'Fix the claim sent back',
  'Send the weekly report',
  'Finish the handover',
  'Check the quote',
  'Add the site photos',
  '4 Claims to approve',
  'Card statement to code',
  '2 Old variations',
  '3 Jobs with no manager',
  'Timesheets to sign',
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  vi.useRealTimers()
  window.localStorage.clear()
})

describe('Home, for someone who can open Today', () => {
  it("has an item among the top 3, from Today's own answer", async () => {
    asLaptop()
    const calls = stubBackend({
      today: today({
        parts: ['tasks'],
        tasks: [
          task(),
          task({ id: 't2', subject: 'Email the floor plan', group: 'today', overdue: false }),
        ],
        // Late, so it is as urgent as a meeting that starts soon: after the overdue task.
        items: [item({ due_at: '2026-11-18T21:30:00Z' }), waitingItem()],
      }),
    })
    const { user } = renderHome(REP)
    const rows = await within(needsYou()).findAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Call Jo Sample about the quote'),
      expect.stringContaining('Fix the claim sent back'),
      expect.stringContaining('Email the floor plan'),
    ])
    const [, added] = rows as [HTMLElement, HTMLElement]
    expect(added).toHaveTextContent('Add the receipt for the taxi')
    expect(within(added).getByText('Overdue, due today, 8:30 am')).toHaveClass('text-review-ink')
    // What waits is on Today's Waiting on you, not here.
    expect(needsYou()).not.toHaveTextContent('Claims to approve')
    // One read: Today's. The items never come on their own.
    expect(asked(calls, TODAY)).toBe(1)
    expect(asked(calls, ITEMS)).toBe(0)
    // Only one "Needs you today": the Assistant's own.
    expect(screen.getAllByRole('region', { name: 'Needs you today' })).toHaveLength(1)
    await user.click(within(added).getByRole('link'))
    expect(await screen.findByText('At /sample/claims/7f3a')).toBeInTheDocument()
  })

  it('counts an item in the phone Home’s big number, with its own word in the sheet', async () => {
    asPhone()
    const calls = stubBackend({
      today: today({
        parts: ['tasks'],
        tasks: [task()],
        items: [item({ count: 3, button: 'Fix them', title: 'Claims sent back' })],
      }),
    })
    const { user } = renderHome(REP)
    const number = await within(needsYou()).findByRole('button', {
      name: '4 things need you today',
    })
    expect(number).toHaveAccessibleDescription('1 overdue task, 3 Claims sent back')
    await user.click(number)
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    expect(within(sheet).getByRole('link', { name: 'Fix them' })).toHaveAttribute(
      'href',
      '/sample/claims/7f3a',
    )
    expect(within(sheet).getByRole('link', { name: 'See all in Today' })).toBeInTheDocument()
    expect(asked(calls, ITEMS)).toBe(0)
  })

  it('keeps the top 3 on a laptop, with "See all in Today" as the way to the rest', async () => {
    asLaptop()
    stubBackend({ today: today({ items: [...fiveNextUp(), ...fiveWaiting()] }) })
    renderHome(REP)
    const rows = await within(needsYou()).findAllByRole('listitem')
    expect(rows).toHaveLength(3)
    // No count of what is left: the link to Today is the way to it.
    expect(needsYou()).not.toHaveTextContent(/\bmore\b/)
    expect(within(needsYou()).getByRole('link', { name: 'See all in Today' })).toHaveAttribute(
      'href',
      '/assistant',
    )
  })

  it('keeps the top 3 in the phone sheet, with "See all in Today" under them', async () => {
    asPhone()
    stubBackend({ today: today({ items: [...fiveNextUp(), ...fiveWaiting()] }) })
    const { user } = renderHome(REP)
    // Today's own things count too, so the number is more than the 5 items.
    await user.click(
      await within(needsYou()).findByRole('button', { name: /things need you today$/ }),
    )
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(3)
    expect(sheet).not.toHaveTextContent(/\bmore\b/)
    expect(within(sheet).getByRole('link', { name: 'See all in Today' })).toHaveAttribute(
      'href',
      '/assistant',
    )
  })
})

describe("Home, for someone who can't open Today", () => {
  it.each([
    ['staff', NO_TODAY],
    ['a Viewer', VIEWER_NO_TODAY],
  ])('shows %s their items from the open route, and never asks Today', async (_, signIn) => {
    asLaptop()
    const calls = stubBackend({ items: fiveItems(), today: today() })
    const { user } = renderHome(signIn)
    const rows = await within(
      await screen.findByRole('region', { name: 'Needs you today' }),
    ).findAllByRole('listitem')
    // Every one, in the server's order: Next up's, then what waits.
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Fix the claim sent back'),
      expect.stringContaining('Send the weekly report'),
      expect.stringContaining('4 Claims to approve'),
      expect.stringContaining('Card statement to code'),
      expect.stringContaining('2 Old variations'),
    ])
    const [sentBack, , claims] = rows as [HTMLElement, HTMLElement, HTMLElement]
    expect(sentBack).toHaveTextContent('Add the receipt for the taxi')
    expect(within(sentBack).getByText('Overdue, due today, 8:30 am')).toHaveClass('text-review-ink')
    expect(within(claims).getByRole('link')).toHaveAttribute('href', '/sample/approve')
    expect(claims).toHaveTextContent('The oldest has waited 8 days')
    // Nothing is left behind a count, and there is no way into Today, which they can't open.
    expect(needsYou()).not.toHaveTextContent(/\bmore\b/)
    expect(screen.queryByRole('link', { name: 'See all in Today' })).toBeNull()
    expect(asked(calls, ITEMS)).toBe(1)
    expect(asked(calls, TODAY)).toBe(0)
    await user.click(within(sentBack).getByRole('link'))
    expect(await screen.findByText('At /sample/claims/7f3a')).toBeInTheDocument()
  })

  it('comes after the other cards, so its coming moves none of them', async () => {
    asLaptop()
    stubBackend({ items: [waitingItem()] })
    renderHome(NO_TODAY)
    const card = await screen.findByRole('region', { name: 'Needs you today' })
    const leadFinder = screen.getByRole('region', { name: 'Lead Finder' })
    expect(leadFinder.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const grid = leadFinder.closest('.grid')
    expect(grid?.lastElementChild?.contains(card)).toBe(true)
    // On a row of its own (the first column of the next free row), so the Lead Finder's card
    // beside it never grows to its height.
    expect(grid?.lastElementChild).toHaveClass('lg:col-start-1')
    expect(needsYou()).not.toHaveTextContent(/\bmore\b/)
  })

  it('shows all 10 on a laptop when the server sends the most it can: 5 a place', async () => {
    asLaptop()
    stubBackend({ items: [...fiveNextUp(), ...fiveWaiting()] })
    renderHome(NO_TODAY)
    const rows = await within(
      await screen.findByRole('region', { name: 'Needs you today' }),
    ).findAllByRole('listitem')
    expect(rows).toHaveLength(10)
    rows.forEach((row, index) => {
      expect(row).toHaveTextContent(TEN_TITLES[index] ?? 'no such row')
    })
    expect(needsYou()).not.toHaveTextContent(/\bmore\b/)
    expect(document.querySelector('a[href="/assistant"]')).toBeNull()
  })

  it('lists all 10 in the phone sheet, each with its one button', async () => {
    asPhone()
    stubBackend({ items: [...fiveNextUp(), ...fiveWaiting()] })
    const { user } = renderHome(NO_TODAY)
    const card = await screen.findByRole('region', { name: 'Needs you today' })
    // 5 + (4 + 1 + 2 + 3 + 1) things.
    await user.click(within(card).getByRole('button', { name: '16 things need you today' }))
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    const items = within(sheet).getAllByRole('listitem')
    expect(items).toHaveLength(10)
    items.forEach((row, index) => {
      expect(row).toHaveTextContent(TEN_TITLES[index] ?? 'no such row')
      expect(within(row).getAllByRole('link')).toHaveLength(1)
    })
    expect(sheet).not.toHaveTextContent(/\bmore\b/)
    expect(within(sheet).queryByRole('link', { name: 'See all in Today' })).toBeNull()
  })

  it.each([
    ['no item', { items: [] as TodayItem[] }],
    ['an answer that fails', {}],
  ])('is the Home it was with %s: no Needs you today, and no box', async (_, backend) => {
    asLaptop()
    const calls = stubBackend(backend)
    renderHome(NO_TODAY)
    const leadFinder = await screen.findByRole('region', { name: 'Lead Finder' })
    await waitFor(() => {
      expect(asked(calls, ITEMS)).toBeGreaterThan(0)
    })
    await waitFor(() => {
      expect(calls.length).toBeGreaterThan(1)
    })
    expect(screen.queryByRole('region', { name: 'Needs you today' })).toBeNull()
    expect(screen.queryByText('Needs you today')).toBeNull()
    // Its place is empty, and taken out of the grid.
    const last = leadFinder.closest('.grid')?.lastElementChild
    expect(last?.className).toContain('empty:hidden')
    expect(last?.childElementCount).toBe(0)
    expect(asked(calls, TODAY)).toBe(0)
  })

  it('draws a row with no link for a link that is not a page of this app', async () => {
    asLaptop()
    stubBackend({ items: [item({ link: 'https://example.test/claims' }), waitingItem()] })
    renderHome(NO_TODAY)
    const rows = await within(
      await screen.findByRole('region', { name: 'Needs you today' }),
    ).findAllByRole('listitem')
    const [bad, good] = rows as [HTMLElement, HTMLElement]
    expect(bad).toHaveTextContent('Fix the claim sent back')
    expect(within(bad).queryByRole('link')).toBeNull()
    expect(within(good).getByRole('link')).toHaveAttribute('href', '/sample/approve')
    expect(document.querySelector('a[href^="http"], a[href="/assistant"]')).toBeNull()
  })

  it('shows the big number and the sheet on a phone, each item with its one button', async () => {
    asPhone()
    const calls = stubBackend({ items: fiveItems() })
    const { user } = renderHome(NO_TODAY)
    const card = await screen.findByRole('region', { name: 'Needs you today' })
    // 1 + 1 + 4 + 1 + 2 things.
    const number = within(card).getByRole('button', { name: '9 things need you today' })
    expect(number).toHaveAccessibleDescription(
      'Fix the claim sent back, Send the weekly report, 4 Claims to approve and 3 more',
    )
    // After "Your work": last on the phone Home.
    const work = screen.getByRole('region', { name: 'Your work' })
    expect(work.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(number)
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    const items = within(sheet).getAllByRole('listitem')
    expect(items).toHaveLength(5)
    expect(within(items[0]).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/sample/claims/7f3a',
    )
    expect(within(items[2]).getByRole('link', { name: 'Approve' })).toHaveAttribute(
      'href',
      '/sample/approve',
    )
    expect(sheet).not.toHaveTextContent(/\bmore\b/)
    expect(within(sheet).queryByRole('link', { name: 'See all in Today' })).toBeNull()
    expect(asked(calls, TODAY)).toBe(0)
    await user.click(within(items[2]).getByRole('link', { name: 'Approve' }))
    expect(await screen.findByText('At /sample/approve')).toBeInTheDocument()
  })

  it('has no card on a phone with no item', async () => {
    asPhone()
    const calls = stubBackend({ items: [] })
    renderHome(NO_TODAY)
    const work = await screen.findByRole('region', { name: 'Your work' })
    await waitFor(() => {
      expect(asked(calls, ITEMS)).toBeGreaterThan(0)
    })
    expect(screen.queryByText('Needs you today')).toBeNull()
    const last = work.closest('.glass-cards')?.lastElementChild
    expect(last?.className).toContain('empty:hidden')
    expect(last?.childElementCount).toBe(0)
  })
})

describe('who gets the card', () => {
  /** Four items, as an approver with one report might have. */
  const fourItems = (): TodayItem[] => fiveItems().slice(0, 4)

  it('is one answer for every screen: it goes by all the projects', () => {
    const names = (signIn: SignIn | undefined): string[] =>
      openTodayFor(signIn).map((app) => app.id)
    // Reporting isn't in the phone's order, and its tick alone is still "sees a project".
    expect(PHONE_ORDER.some((app) => app.app === 'dashboards')).toBe(false)
    expect(HOME_ORDER.some((app) => app.app === 'dashboards')).toBe(true)
    // Home's order has every project, and the phone's doesn't.
    const ids = (list: readonly { id: string }[]): string[] => list.map((app) => app.id).sort()
    expect(ids(HOME_ORDER)).toEqual(ids(MODULES))
    expect(ids(PHONE_ORDER)).not.toEqual(ids(MODULES))
    for (const who of [REPORTING_ONLY, NO_TODAY, VIEWER_NO_TODAY]) {
      expect(names(who)).toEqual(['assistant'])
    }
    // Sees Today, sees no project, not known yet, or sign-in off: no card.
    expect(names(REP)).toEqual([])
    expect(names(signedInAs('staff', []))).toEqual([])
    expect(names(undefined)).toEqual([])
    expect(names({ state: 'off' })).toEqual([])
    expect(names({ state: 'signed_out', reason: null, detail: null })).toEqual([])
  })

  it('shows a Staff person with one report their 4 items on a laptop', async () => {
    asLaptop()
    const calls = stubBackend({ items: fourItems() })
    renderHome(REPORTING_ONLY)
    const rows = await within(
      await screen.findByRole('region', { name: 'Needs you today' }),
    ).findAllByRole('listitem')
    expect(rows).toHaveLength(4)
    expect(rows[0]).toHaveTextContent('Fix the claim sent back')
    // Under Reporting's card, on a row of its own: Reporting's card doesn't grow when it comes.
    const place = screen
      .getByRole('region', { name: 'Reporting' })
      .closest('.grid')?.lastElementChild
    expect(place?.contains(needsYou())).toBe(true)
    expect(place).toHaveClass('lg:col-start-1')
    expect(asked(calls, ITEMS)).toBe(1)
    expect(asked(calls, TODAY)).toBe(0)
  })

  it('shows the same person the same 4 items on a phone', async () => {
    asPhone()
    const calls = stubBackend({ items: fourItems() })
    const { user } = renderHome(REPORTING_ONLY)
    const card = await screen.findByRole('region', { name: 'Needs you today' })
    // 1 + 1 + 4 + 1 things.
    await user.click(within(card).getByRole('button', { name: '7 things need you today' }))
    const sheet = await screen.findByRole('dialog', { name: 'Needs you today' })
    expect(within(sheet).getAllByRole('listitem')[0]).toHaveTextContent('Fix the claim sent back')
    expect(asked(calls, ITEMS)).toBe(1)
    expect(asked(calls, TODAY)).toBe(0)
  })
})

describe("Home's reads, started while its code downloads", () => {
  function homeAsksFor(me: SignIn): Call[] {
    const calls = stubBackend({ today: today(), items: [] })
    const client = createTestQueryClient()
    client.setQueryData(queryKeys.auth.me(), me)
    prefetchPage(routes, { pathname: '/', search: '' }, client)
    return calls
  }

  it.each([
    ['the Lead Finder', NO_TODAY],
    ['Reporting alone', REPORTING_ONLY],
  ])("asks for the items alone for someone who can't open Today, with %s", async (_, me) => {
    const calls = homeAsksFor(me)
    await waitFor(() => {
      expect(asked(calls, ITEMS)).toBe(1)
    })
    expect(asked(calls, TODAY)).toBe(0)
  })

  it('asks for Today, and never the items alone, for someone who can open it', async () => {
    const calls = homeAsksFor(REP)
    await waitFor(() => {
      expect(asked(calls, TODAY)).toBe(1)
    })
    expect(asked(calls, ITEMS)).toBe(0)
  })

  it('asks for neither while nobody knows who this is, or with no project open', () => {
    const calls = stubBackend({ today: today(), items: [] })
    const client = createTestQueryClient()
    prefetchPage(routes, { pathname: '/', search: '' }, client)
    client.setQueryData(queryKeys.auth.me(), signedInAs('staff', []))
    prefetchPage(routes, { pathname: '/', search: '' }, client)
    expect(asked(calls, ITEMS)).toBe(0)
    expect(asked(calls, TODAY)).toBe(0)
  })

  it('asks for Today where sign-in is off: everyone sees the Assistant', async () => {
    const calls = homeAsksFor({ state: 'off' })
    await waitFor(() => {
      expect(asked(calls, TODAY)).toBe(1)
    })
    expect(asked(calls, ITEMS)).toBe(0)
  })
})
