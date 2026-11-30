/**
 * Research's My accounts (PLAN-V29 T4-2, choices 26 and 27), against a fake server in T4-1's
 * shapes, at a laptop's width (1440px) and a phone's (390px): the answer first, the companies to
 * jump on first with their badge, each company's reasons with their source, day and page, the
 * scan's own words (names off), the scan off, the empty list in the server's words, the pages and
 * the month in the address, a Viewer, and the two views as tabs, of which only the open one asks.
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Sample Freight, Jo Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import ResearchPage from './index'
import { noPicks, pick, PICKS, picksPage, scan, SERVER_WORDS, THREE_PICKS } from './test-accounts'
import { meAnswer, REPORT_ID, reportPage, reportRow, signedInAs } from './test-reports'

const REPORTS = '/api/v1/companies/research/reports'
const STAFF = signedInAs('staff', ['companies.companies', 'companies.research'])
const STAFF_ANSWER = meAnswer('staff', ['companies.companies', 'companies.research'])

function Address() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
}

function renderAccounts(route = '/research?view=accounts', me: SignIn = STAFF) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/research" element={<ResearchPage />} />
        <Route path="/research/:reportId" element={<p>The report page</p>} />
        <Route path="/companies/:key" element={<p>The company page</p>} />
      </Routes>
      <Address />
    </>,
    { route, queryClient },
  )
}

function asked(calls: Call[], path: string): URLSearchParams[] {
  return calls
    .filter((call) => call.path === path && call.method === 'GET')
    .map((call) => new URLSearchParams(call.search))
}

function address(): string {
  return screen.getByRole('status', { name: 'Address' }).textContent
}

/** The list, once its rows are in, and its rows (a company each). */
async function picked(): Promise<{ list: HTMLElement; rows: HTMLElement[] }> {
  const list = await screen.findByRole('list', { name: 'Your accounts worth a call' })
  const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-slot="pick"]')]
  return { list, rows }
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  it('says how many are worth a call, and lists them best first, the ones to jump on with their badge', async () => {
    width()
    const calls = mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [PICKS]: picksPage() })
    renderAccounts()

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: '3 companies worth a call in November 2026. 1 to jump on now.',
      }),
    ).toBeInTheDocument()
    const { rows } = await picked()
    expect(rows).toHaveLength(3)
    const [northwind, logistics, freight] = rows as [HTMLElement, HTMLElement, HTMLElement]
    // The server's order: "Jump on this now" first, with its badge; then the score.
    expect(within(northwind).getByRole('heading', { level: 3, name: 'Northwind' })).toBeVisible()
    expect(northwind).toHaveAttribute('data-jump', 'true')
    expect(within(northwind).getByText('Jump on this now')).toBeInTheDocument()
    expect(within(northwind).getByText('Number 1')).toHaveClass('sr-only')
    expect(within(logistics).queryByText('Jump on this now')).toBeNull()
    expect(logistics).not.toHaveAttribute('data-jump')
    // Where it is, how big, when it was last worked.
    expect(
      within(logistics).getByText('Perth · 300 staff · Last activity 12 Oct 2026'),
    ).toBeVisible()
    expect(within(freight).getByText('No activity on record')).toBeInTheDocument()
    // The one request: a page of 50, the newest month that covered me.
    expect(asked(calls, PICKS).map((query) => query.toString())).toEqual(['limit=50&offset=0'])
    // Only the open view asks: the reports aren't.
    expect(asked(calls, REPORTS)).toHaveLength(0)
    expect(screen.getByText('Next scan: 7 Dec 2026.')).toBeInTheDocument()
  })

  it('gives each company’s reasons with where they came from, their day and their page', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [PICKS]: picksPage() })
    const { user } = renderAccounts()

    await picked()
    const why = screen.getByRole('list', { name: 'Why Northwind' })
    const [leader, sign] = within(why).getAllByRole('listitem') as [HTMLElement, HTMLElement]
    expect(within(leader).getByText('A new chief executive started on 3 Nov.')).toBeVisible()
    expect(within(leader).getByText('3 Nov 2026')).toBeInTheDocument()
    // A web page: a new tab, its site shown once (the source is that site).
    const news = within(leader).getByRole('link', { name: /news\.example\.com/ })
    expect(news).toHaveAttribute('href', 'https://news.example.com/northwind-new-ceo')
    expect(news).toHaveAttribute('target', '_blank')
    expect(within(leader).getAllByText('news.example.com')).toHaveLength(1)
    // A report's sign with no page of its own: the report opens here.
    expect(within(sign).getByText('Research')).toBeInTheDocument()
    const report = within(sign).getByRole('link', { name: 'Open the report' })
    expect(report).toHaveAttribute('href', `/research/${REPORT_ID}`)
    expect(report).not.toHaveAttribute('target')
    // A tool's record: the tool's name, then its site.
    const lease = within(screen.getByRole('list', { name: 'Why Sample Logistics Pty Ltd' }))
    expect(lease.getByText('Property Daily')).toBeInTheDocument()
    expect(lease.getByRole('link', { name: /propertydaily\.example\.com/ })).toBeInTheDocument()

    await user.click(report)
    expect(await screen.findByText('The report page')).toBeInTheDocument()
  })

  it('opens a company’s page on Companies from its name', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [PICKS]: picksPage() })
    const { user } = renderAccounts()

    await picked()
    const name = screen.getByRole('link', { name: 'Sample Logistics Pty Ltd' })
    expect(name).toHaveAttribute('href', '/companies/9002')
    await user.click(name)
    expect(await screen.findByText('The company page')).toBeInTheDocument()
    expect(address()).toBe('/companies/9002')
  })

  it('names off: says, in the server’s words, that it was ranked without news', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: picksPage(THREE_PICKS, {
        scan: scan({ news: 'names_off', words: SERVER_WORDS.namesOff }),
      }),
    })
    renderAccounts()

    await picked()
    expect(screen.getByText(SERVER_WORDS.namesOff)).toBeVisible()
    expect(screen.getByText(SERVER_WORDS.namesOff)).toHaveAttribute('data-slot', 'picks-note')
  })

  it('the scan off over an older list: says the list won’t be renewed, and gives no next scan', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: picksPage(THREE_PICKS, { month: '2026-10-01', scan_on: false, next_scan_on: null }),
    })
    renderAccounts()

    await picked()
    expect(
      screen.getByRole('heading', { level: 2, name: /3 companies worth a call in October 2026\./ }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("The monthly scan is off, so this list won't be renewed."),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^Next scan/)).toBeNull()
  })

  it('no Jump: says how many, and no "to jump on now"', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: picksPage(THREE_PICKS.map((one) => ({ ...one, jump: false }))),
    })
    renderAccounts()

    await picked()
    expect(
      screen.getByRole('heading', { level: 2, name: '3 companies worth a call in November 2026.' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Jump on this now')).toBeNull()
  })

  it('empty: says why in the server’s words, in the serif voice, with no list', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [PICKS]: noPicks(SERVER_WORDS.noHubSpotUser) })
    renderAccounts()

    const title = await screen.findByRole('heading', { name: 'No accounts to call yet.' })
    expect(title).toHaveClass('font-serif')
    expect(screen.getByText(SERVER_WORDS.noHubSpotUser)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Your accounts worth a call' })).toBeNull()
  })

  it('empty with the scan off: the server says the scan is off, and who can switch it on', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: noPicks(SERVER_WORDS.scanOff, { scan_on: false, next_scan_on: null }),
    })
    renderAccounts()

    expect(await screen.findByRole('heading', { name: 'No accounts to call yet.' })).toBeVisible()
    expect(screen.getByText(SERVER_WORDS.scanOff)).toBeInTheDocument()
  })

  it('goes through the pages 50 at a time, and the address keeps the page and the month', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: (call: Call) =>
        Response.json(
          picksPage(
            new URLSearchParams(call.search).get('offset') === '50'
              ? [pick({ rank: 51, hubspot_id: '9051', company: 'Sample Freight', jump: false })]
              : THREE_PICKS,
            { month: '2026-10-01', total: 51 },
          ),
        ),
    })
    const { user } = renderAccounts('/research?view=accounts&month=2026-10')

    await picked()
    expect(asked(calls, PICKS)[0]?.get('month')).toBe('2026-10')
    const pages = screen.getByRole('navigation', { name: 'Pages' })
    await user.click(within(pages).getByRole('button', { name: /Next/ }))
    await waitFor(() => {
      expect(asked(calls, PICKS).at(-1)?.toString()).toBe('limit=50&offset=50&month=2026-10')
    })
    expect(await screen.findByText('Number 51')).toBeInTheDocument()
    expect(new URLSearchParams(address().split('?')[1])).toEqual(
      new URLSearchParams('view=accounts&month=2026-10&page=2'),
    )
  })

  it('a Viewer reads it, and without the Companies tick a company is its name, not a link', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': meAnswer('viewer', ['companies.research']),
      [PICKS]: picksPage(),
    })
    renderAccounts('/research?view=accounts', signedInAs('viewer', ['companies.research']))

    const { rows } = await picked()
    expect(rows).toHaveLength(3)
    expect(screen.getByRole('heading', { level: 3, name: 'Northwind' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Northwind' })).toBeNull()
  })

  it('Reports and My accounts are two tabs: the address keeps the open one, and only it asks', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage([reportRow()]),
      [PICKS]: picksPage(),
    })
    const { user } = renderAccounts('/research')

    const views = screen.getByRole('tablist', { name: 'What to show' })
    expect(within(views).getByRole('tab', { name: 'Reports' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await screen.findByRole('table', { name: 'Research reports' })
    expect(asked(calls, PICKS)).toHaveLength(0)

    await user.click(within(views).getByRole('tab', { name: 'My accounts' }))
    await picked()
    expect(address()).toBe('/research?view=accounts')
    expect(asked(calls, PICKS)).toHaveLength(1)
    expect(screen.queryByRole('table', { name: 'Research reports' })).toBeNull()

    await user.click(within(views).getByRole('tab', { name: 'Reports' }))
    expect(await screen.findByRole('table', { name: 'Research reports' })).toBeInTheDocument()
    expect(address()).toBe('/research')
  })

  it('says the list couldn’t be loaded, with Try again', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [PICKS]: () =>
        Response.json(
          { title: 'Server error', status: 500, code: 'internal', detail: 'Try again.' },
          { status: 500 },
        ),
    })
    renderAccounts()

    expect(await screen.findByText(/Your accounts couldn't be loaded\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
