/**
 * Research's Reports (PLAN-V29 T3-3, choice 18), against a fake server in T3-2's shapes, at a
 * laptop's width (1440px) and a phone's (390px): newest first as the server sends them, each row a
 * link to its report and where it stands, one row a company with its earlier tries inside
 * (PLAN-V36 T4-2), Whose (All, Mine, My team) and the search in the request and the address, the
 * reasons Mine or My team are empty, the pages, and sign-in off.
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample.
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
import {
  daysAgo,
  meAnswer,
  OTHER_ID,
  REPORT_ID,
  reportPage,
  reportRow,
  runningRow,
  SIGN_IN_OFF,
  signedInAs,
} from './test-reports'

const REPORTS = '/api/v1/companies/research/reports'
const STAFF = signedInAs('staff', ['companies.companies', 'companies.research'])
const STAFF_ANSWER = meAnswer('staff', ['companies.companies', 'companies.research'])

const NORTHWIND = reportRow()
const SAMPLE_LOGISTICS = reportRow({
  id: '7b2f0c1e-aaaa-bbbb-cccc-dddddddddddd',
  company: 'Sample Logistics Pty Ltd',
  city: 'Perth',
  domain: null,
  result: 'watch',
  tier: 'C',
  started_by: null,
  cost_usd: '0.350000',
})
const FAILED = reportRow({
  id: '7b2f0c1e-eeee-ffff-0000-111111111111',
  company: 'Sample Freight',
  status: 'failed',
  result: null,
  tier: null,
  score: null,
  error: "The research didn't finish. Claude's daily limit is reached. Try again later.",
})

function Address() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
}

function renderReports(route = '/research', me: SignIn = STAFF) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/research" element={<ResearchPage />} />
        <Route path="/research/:reportId" element={<p>The report page</p>} />
      </Routes>
      <Address />
    </>,
    { route, queryClient },
  )
}

function lists(calls: Call[]): URLSearchParams[] {
  return calls
    .filter((call) => call.path === REPORTS && call.method === 'GET')
    .map((call) => new URLSearchParams(call.search))
}

function reports() {
  return within(screen.getByRole('region', { name: 'Reports' }))
}

/** The table, once its rows are in (it shows the rows' shapes while the first page loads). */
async function filledTable(): Promise<HTMLElement> {
  const table = await reports().findByRole('table', { name: 'Research reports' })
  await waitFor(() => {
    expect(within(table).queryAllByRole('link').length).toBeGreaterThan(0)
  })
  return table
}

function address(): string {
  return screen.getByRole('status', { name: 'Address' }).textContent
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  it('lists the reports newest first, as the server sends them, each row a link to its report', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage([runningRow(), NORTHWIND, SAMPLE_LOGISTICS, FAILED], { total: 4 }),
    })
    renderReports()

    const table = await filledTable()
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getAllByRole('link')[0]?.textContent)).toEqual([
      'Northwind',
      'Northwind',
      'Sample Logistics Pty Ltd',
      'Sample Freight',
    ])
    const [running, done, other, failed] = rows as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ]
    expect(within(running).getByRole('link', { name: 'Northwind' })).toHaveAttribute(
      'href',
      `/research/${OTHER_ID}`,
    )
    expect(within(running).getByText('Researching')).toBeInTheDocument()
    expect(within(done).getByRole('link', { name: 'Northwind' })).toHaveAttribute(
      'href',
      `/research/${REPORT_ID}`,
    )
    expect(within(done).getByText('Pass')).toBeInTheDocument()
    expect(within(done).getByText('Melbourne · northwind.com.au')).toBeInTheDocument()
    expect(within(done).getByText('Jo Sample')).toBeInTheDocument()
    expect(within(done).getByText('US$0.41')).toBeInTheDocument()
    // Who started it is kept by name; with sign-in off, or an account gone, it isn't known.
    expect(within(other).getByText('Not known')).toBeInTheDocument()
    expect(within(other).getByText('Watch')).toBeInTheDocument()
    expect(within(failed).getByText("Didn't finish")).toBeInTheDocument()
    // The first page, everyone's.
    expect(lists(calls)[0]?.toString()).toBe('who=all&limit=25&offset=0')
  })

  it('opens a report from a click anywhere on its row', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [REPORTS]: reportPage([NORTHWIND]) })
    const { user } = renderReports()
    const table = await filledTable()

    await user.click(within(table).getByText('Jo Sample'))
    expect(await screen.findByText('The report page')).toBeInTheDocument()
    expect(address()).toBe(`/research/${REPORT_ID}`)
  })

  it('shows a company tried more than once as one row, with its earlier tries inside (PLAN-V36 T4-2)', async () => {
    width()
    const tryId = (n: number) => `7b2f0c1e-9999-0000-0000-${String(n).padStart(12, '0')}`
    const stopped = reportRow({
      id: tryId(1),
      status: 'failed',
      result: null,
      tier: null,
      score: null,
      fresh: false,
      error: 'The research was stopped before it finished. Start it again to get a report.',
      created_at: daysAgo(4, 5),
      finished_at: daysAgo(4),
    })
    const restarted = reportRow({
      ...stopped,
      id: tryId(2),
      error: 'The research stopped when the backend restarted. Start it again to get a report.',
      created_at: daysAgo(5, 5),
      finished_at: daysAgo(5),
    })
    const older = reportRow({ id: tryId(3), fresh: false, created_at: daysAgo(40, 5) })
    const many = Array.from({ length: 10 }, (_, n) => ({ ...stopped, id: tryId(10 + n) }))
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage([
        { ...NORTHWIND, tries: 4, earlier: [stopped, restarted, older] },
        { ...SAMPLE_LOGISTICS, tries: 13, earlier: many },
        { ...FAILED, tries: 1, earlier: [] },
      ]),
    })
    const { user } = renderReports()
    const table = await filledTable()
    const [northwind, sample, failed] = within(table).getAllByRole('row').slice(1) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ]
    // One row a company: its newest research, and how many tries came before it.
    expect(within(northwind).getByText('Pass')).toBeInTheDocument()
    expect(within(failed).queryByRole('button', { name: /earlier tr/ })).toBeNull()
    const toggle = within(northwind).getByRole('button', { name: '3 earlier tries' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(northwind).queryByRole('list')).toBeNull()

    await user.click(toggle)
    // Opening them never opens the row's own report.
    expect(address()).toBe('/research')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const tries = within(northwind).getByRole('list', { name: 'Earlier tries for Northwind' })
    const links = within(tries).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [stopped, restarted, older].map((row) => `/research/${row.id}`),
    )
    expect(within(links[0]).getByText("Didn't finish")).toBeInTheDocument()
    expect(links[0]).toHaveTextContent('4 days ago · Jo Sample')
    expect(within(links[2]).getByText('Pass')).toBeInTheDocument()

    // The server sends the 10 newest earlier tries, and says how many there were.
    await user.click(within(sample).getByRole('button', { name: '12 earlier tries' }))
    const sampleTries = within(sample).getByRole('list', {
      name: 'Earlier tries for Sample Logistics Pty Ltd',
    })
    expect(within(sampleTries).getAllByRole('link')).toHaveLength(10)
    expect(within(sampleTries).getByText('And 2 older tries.')).toBeInTheDocument()

    // An earlier try opens its own report.
    await user.click(links[1])
    expect(await screen.findByText('The report page')).toBeInTheDocument()
    expect(address()).toBe(`/research/${restarted.id}`)
  })

  it('tells two companies in one row apart, and a click in the tries opens nothing (PLAN-V36 T4-4)', async () => {
    width()
    const tryId = (n: number) => `7b2f0c1e-8888-0000-0000-${String(n).padStart(12, '0')}`
    // The same name and city asked, but the research found another company: Perth, in HubSpot.
    const other = reportRow({
      id: tryId(1),
      city: 'Perth',
      domain: null,
      hubspot_id: '301',
      created_at: daysAgo(6, 5),
    })
    const alike = reportRow({ id: tryId(2), fresh: false, created_at: daysAgo(40, 5) })
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage([{ ...NORTHWIND, tries: 4, earlier: [other, alike] }]),
    })
    const { user } = renderReports()
    const table = await filledTable()
    await user.click(within(table).getByRole('button', { name: '3 earlier tries' }))
    const tries = within(table).getByRole('list', { name: 'Earlier tries for Northwind' })
    const [first, second] = within(tries).getAllByRole('link') as [HTMLElement, HTMLElement]
    expect(within(first).getByText('Perth · No website · In HubSpot')).toBeInTheDocument()
    expect(second).toHaveTextContent(/· Jo Sample$/)
    expect(second).not.toHaveTextContent(/Melbourne|HubSpot|No website/)

    // "And 1 older try." is words, not a link: a click on it stays on the list.
    await user.click(within(tries).getByText('And 1 older try.'))
    expect(address()).toBe('/research')
    expect(screen.queryByText('The report page')).toBeNull()
  })

  it('picks whose reports with Whose: Mine asks for mine, and the address keeps it', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: (call: Call) => {
        const who = new URLSearchParams(call.search).get('who')
        return Response.json(
          who === 'mine'
            ? reportPage([reportRow({ mine: true })], { who: 'mine' })
            : reportPage([NORTHWIND, SAMPLE_LOGISTICS]),
        )
      },
    })
    const { user } = renderReports()
    const whose = await reports().findByRole('radiogroup', { name: 'Whose reports' })
    expect(
      within(whose)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['All', 'Mine', 'My team'])

    await user.click(within(whose).getByRole('radio', { name: 'Mine' }))
    await waitFor(() => {
      expect(lists(calls).at(-1)?.get('who')).toBe('mine')
    })
    expect(address()).toBe('/research?who=mine')
    expect(within(whose).getByRole('radio', { name: 'Mine' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('says why My team is empty, in the server’s words, with Show all reports', async () => {
    width()
    const reason = 'You are in no HubSpot team, so My team has nobody to show.'
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: (call: Call) =>
        Response.json(
          new URLSearchParams(call.search).get('who') === 'team'
            ? reportPage([], { who: 'team', empty_reason: reason })
            : reportPage([NORTHWIND]),
        ),
    })
    const { user } = renderReports('/research?who=team')

    expect(await reports().findByText('No reports to show here.')).toHaveClass('font-serif')
    expect(reports().getByText(reason)).toBeInTheDocument()
    await user.click(reports().getByRole('button', { name: 'Show all reports' }))

    await filledTable()
    expect(lists(calls).at(-1)?.get('who')).toBe('all')
    expect(address()).toBe('/research')
  })

  it('says Mine is empty plainly when the server can pick, but there are none', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage([], { who: 'mine' }),
    })
    renderReports('/research?who=mine')
    expect(await reports().findByText('No reports of yours yet.')).toBeInTheDocument()
    expect(reports().getByRole('button', { name: 'Show all reports' })).toBeInTheDocument()
  })

  it('finds a report by its company or website, with one request a pause', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: (call: Call) =>
        Response.json(
          new URLSearchParams(call.search).get('q') === 'northwind'
            ? reportPage([NORTHWIND])
            : reportPage([NORTHWIND, SAMPLE_LOGISTICS]),
        ),
    })
    const { user } = renderReports()
    await filledTable()

    await user.type(reports().getByRole('searchbox', { name: 'Find a report' }), 'northwind')
    await waitFor(() => {
      expect(lists(calls).at(-1)?.get('q')).toBe('northwind')
    })
    // Not one a key: the first list, then the settled search (a pause in typing may add one).
    expect(lists(calls).length).toBeLessThanOrEqual(3)
    expect(address()).toBe('/research?q=northwind')
    await waitFor(() => {
      expect(reports().queryByText('Sample Logistics Pty Ltd')).toBeNull()
    })
  })

  it('says plainly when nothing matches the search', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [REPORTS]: reportPage([]) })
    renderReports('/research?q=zzzz')
    expect(await reports().findByText('No report matches "zzzz".')).toBeInTheDocument()
    expect(reports().getByText('Check the spelling, or search by the website.')).toBeInTheDocument()
  })

  it('pages through the reports, 25 at a time', async () => {
    width()
    const many = Array.from({ length: 25 }, (_, index) =>
      reportRow({ id: `7b2f0c1e-1111-2222-3333-${String(index).padStart(12, '0')}` }),
    )
    const calls = mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: reportPage(many, { total: 30 }),
    })
    const { user } = renderReports()
    await filledTable()
    expect(reports().getByText('Showing 1 to 25 of 30')).toBeInTheDocument()

    await user.click(reports().getByRole('button', { name: 'Next' }))
    await waitFor(() => {
      expect(lists(calls).at(-1)?.get('offset')).toBe('25')
    })
    expect(address()).toBe('/research?page=2')
  })

  it('says nothing is there yet in the serif voice', async () => {
    width()
    mockApi({ '/api/v1/auth/me': STAFF_ANSWER, [REPORTS]: reportPage([]) })
    renderReports()
    expect(await reports().findByText('No reports yet.')).toHaveClass('font-serif')
    expect(
      reports().getByText('Research a company above, and its report shows here.'),
    ).toBeInTheDocument()
  })

  it('shows everyone’s with sign-in off, with no Whose to pick', async () => {
    width()
    const calls = mockApi({
      '/api/v1/auth/me': SIGN_IN_OFF,
      [REPORTS]: reportPage([NORTHWIND]),
    })
    renderReports('/research?who=mine', { state: 'off' })
    await filledTable()
    expect(reports().queryByRole('radiogroup', { name: 'Whose reports' })).toBeNull()
    expect(lists(calls)[0]?.get('who')).toBe('all')
  })

  it('says when the reports can’t be read, with Try again', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': STAFF_ANSWER,
      [REPORTS]: () =>
        Response.json(
          { title: 'Something went wrong', status: 500, detail: 'Try again in a minute.' },
          { status: 500 },
        ),
    })
    renderReports()
    expect(await reports().findByText("The reports couldn't be loaded.")).toBeInTheDocument()
    expect(reports().getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
