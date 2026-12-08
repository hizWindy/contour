/**
 * Research's box (PLAN-V29 T3-3, choices 18 and 19), against a fake server in T3-2's shapes, at a
 * laptop's width (1440px) and a phone's (390px): the search box, what we already have (free), the
 * one question with its cost, the start with its Idempotency-Key, a Viewer, and a refusal. Since
 * PLAN-V32 T3-5 the search box is one wide bar, with City and Website under "More details", and it
 * still asks 250 ms after typing stops, or at once on Enter. Made-up names only: Northwind, Jo
 * Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import ResearchPage from './index'
import {
  currentReport,
  meAnswer,
  OTHER_ID,
  REPORT_ID,
  reportPage,
  reportRow,
  runningRow,
  SIGN_IN_OFF,
  signedInAs,
} from './test-reports'

const CURRENT = '/api/v1/companies/research/current'
const REPORTS = '/api/v1/companies/research/reports'
const NEW_ID = '7b2f0c1e-9999-aaaa-bbbb-cccccccccccc'

/** Where the router is, so a test can see the page that opened. */
function Address() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
}

/**
 * The page as the app draws it: behind the sign-in guard, so who is signed in is known before it
 * draws (the guard's own job; here the answer is in the cache already).
 */
function renderBox(route = '/research', me: SignIn = { state: 'off' }) {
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

function asks(calls: Call[]): Call[] {
  return calls.filter((call) => call.path === CURRENT)
}

function starts(calls: Call[]): Call[] {
  return calls.filter((call) => call.path === REPORTS && call.method === 'POST')
}

/** The Navy buttons and links on screen: a screen has one, the next step. */
function navy(): string[] {
  return [...document.querySelectorAll('[data-slot=button][data-variant=default]')].map(
    (button) => button.textContent,
  )
}

function box() {
  return within(screen.getByRole('region', { name: 'Research a company' }))
}

/** What we already have, under the fields (the screen reader's own line is outside it). */
function known() {
  return within(screen.getByRole('region', { name: 'What we already have' }))
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  describe('the search box', () => {
    it('asks what we already have once the name settles, not at every key, and for free', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox()
      expect(
        await known().findByText("Type a company's name to see what we already have. It's free."),
      ).toBeInTheDocument()

      await user.type(box().getByLabelText('Company name'), 'Northwind')
      await user.click(box().getByRole('button', { name: 'More details' }))
      await user.type(box().getByLabelText('City, if known'), 'Melbourne')

      expect(await known().findByText('Research Northwind? About US$0.38.')).toBeInTheDocument()
      // One ask for the name and the city as they settled, never one a key.
      await waitFor(() => {
        expect(asks(calls).at(-1)?.search).toBe('?name=Northwind&city=Melbourne')
      })
      expect(asks(calls).length).toBeLessThanOrEqual(2)
      // The company goes in the address, so Back and a reload keep it.
      expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
        '/research?company=Northwind&city=Melbourne',
      )
      expect(navy()).toEqual(['Start research'])
    })

    it('asks at once from a link that comes filled in, like Home’s box', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind&city=Perth&website=northwind.com.au')

      expect(await known().findByText('Research Northwind? About US$0.38.')).toBeInTheDocument()
      expect(box().getByLabelText('Company name')).toHaveValue('Northwind')
      // A city or a website from the link opens "More details", so both show.
      expect(box().getByRole('button', { name: 'More details' })).toHaveAttribute(
        'aria-expanded',
        'true',
      )
      expect(box().getByLabelText('City, if known')).toHaveValue('Perth')
      expect(box().getByLabelText('Website, if known')).toHaveValue('northwind.com.au')
      expect(asks(calls)).toHaveLength(1)
      expect(asks(calls)[0]?.search).toBe('?name=Northwind&city=Perth&website=northwind.com.au')
    })

    it('is one wide search bar, with City and Website under More details, closed at first', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox()
      const bar = box().getByRole('textbox', { name: 'Company name' })
      expect(bar).toHaveAttribute('placeholder', 'Company name, like Northwind')
      // The bar is the box's one field at first.
      expect(box().getAllByRole('textbox')).toEqual([bar])
      const more = box().getByRole('button', { name: 'More details' })
      expect(more).toHaveAttribute('aria-expanded', 'false')
      expect(box().queryByLabelText('City, if known')).toBeNull()

      await user.click(more)
      expect(more).toHaveAttribute('aria-expanded', 'true')
      await user.type(box().getByLabelText('City, if known'), 'Perth')
      expect(box().getByLabelText('Website, if known')).toHaveValue('')
      // Folded with a value in it, it says the value: nothing it asks with is out of sight.
      await user.click(more)
      expect(box().getByRole('button', { name: 'More details: Perth' })).toHaveAttribute(
        'aria-expanded',
        'false',
      )
      await waitFor(() => {
        expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
          '/research?city=Perth',
        )
      })
    })

    it('asks 250 ms after typing stops, not before, and at once on Enter', async () => {
      width()
      startManualClock()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox()
      const bar = box().getByRole('textbox', { name: 'Company name' })
      const settle = async (ms: number): Promise<void> => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms)
        })
      }

      await user.type(bar, 'Northwind')
      await settle(249)
      expect(asks(calls)).toEqual([])
      await settle(1)
      expect(asks(calls).map((call) => call.search)).toEqual(['?name=Northwind'])

      // Enter asks at once, with no wait.
      await user.type(bar, ' Freight{Enter}')
      await settle(0)
      expect(asks(calls).map((call) => new URLSearchParams(call.search).get('name'))).toEqual([
        'Northwind',
        'Northwind Freight',
      ])
      // And the wait that follows asks nothing more.
      await settle(300)
      expect(asks(calls)).toHaveLength(2)
    })

    it('keeps a HubSpot company only with the name it came with', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox('/research?company=Northwind&hubspot_id=301')
      await known().findByText('Research Northwind? About US$0.38.')
      expect(asks(calls)[0]?.search).toBe('?name=Northwind&hubspot_id=301')

      await user.type(box().getByLabelText('Company name'), ' Freight')
      await waitFor(() => {
        const asked = new URLSearchParams(asks(calls).at(-1)?.search)
        expect([...asked.entries()]).toEqual([['name', 'Northwind Freight']])
      })
    })
  })

  describe('what we already have', () => {
    it('opens a fresh report at once: Open the report is the next step, a new research the quiet one', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport({ report: reportRow(), fresh: true }),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind')

      expect(await known().findByText('Research: 3 days ago')).toBeInTheDocument()
      expect(box().getByText('Pass')).toBeInTheDocument()
      expect(box().getByRole('link', { name: 'Open the report' })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      expect(box().getByRole('button', { name: 'Start research' })).toHaveAttribute(
        'data-variant',
        'outline',
      )
      expect(navy()).toEqual(['Open the report'])
    })

    it('makes the question the next step when a report’s Research again opened the box', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport({ report: reportRow(), fresh: true }),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox('/research?company=Northwind&again=1')
      expect(await known().findByText('Research: 3 days ago')).toBeInTheDocument()
      expect(navy()).toEqual(['Start research'])

      // A new company typed in: the box is the box again.
      await user.click(box().getByRole('button', { name: 'More details' }))
      await user.type(box().getByLabelText('City, if known'), 'Perth')
      await waitFor(() => {
        expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
          '/research?company=Northwind&city=Perth',
        )
      })
      await waitFor(() => {
        expect(navy()).toEqual(['Open the report'])
      })
    })

    it('says when the current report is older than the days a report stays fresh', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport({
          report: reportRow({ fresh: false, finished_at: '2026-09-02T01:00:00Z' }),
          fresh: false,
        }),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind')

      expect(await known().findByText('Older than 30 days.')).toBeInTheDocument()
      expect(known().getByText('Research: 2 Sept 2026')).toBeInTheDocument()
      expect(navy()).toEqual(['Start research'])
    })

    it('follows a research of the company going now, and asks nothing', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport({ running: runningRow() }),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind')

      expect(
        await known().findByText('Being researched now: started 2 minutes ago by Jo Sample.'),
      ).toBeInTheDocument()
      expect(box().getByRole('link', { name: 'Follow it' })).toHaveAttribute(
        'href',
        `/research/${OTHER_ID}`,
      )
      expect(box().queryByRole('button', { name: 'Start research' })).toBeNull()
      expect(known().queryByText('Research Northwind? About US$0.38.')).toBeNull()
      expect(navy()).toEqual(['Follow it'])
    })

    it('shows what we know of the company first, each line with its source (T3-4)', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport({
          report: reportRow(),
          fresh: true,
          known: [
            {
              kind: 'hubspot',
              text: 'Northwind is in HubSpot. Last worked 3 Oct.',
              day: '2026-10-03',
              source: 'HubSpot',
              url: null,
            },
            {
              kind: 'lease_end',
              text: 'Property Daily, 3 Oct: lease ends March 2028.',
              day: '2026-10-03',
              source: 'Property Daily',
              url: 'https://www.propertydaily.example.com/northwind-lease',
            },
            // The report's own line says it once (DESIGN.md "Say it once").
            {
              kind: 'report',
              text: 'Research, 27 Nov: a B lead.',
              day: '2026-11-27',
              source: 'Research',
              url: null,
            },
          ],
        }),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind')

      const list = await known().findByRole('list', { name: 'What we know' })
      const lines = within(list).getAllByRole('listitem')
      expect(lines.map((line) => line.textContent)).toEqual([
        'Northwind is in HubSpot. Last worked 3 Oct.',
        expect.stringContaining('Property Daily, 3 Oct: lease ends March 2028.'),
      ])
      expect(within(lines[1]).getByRole('link')).toHaveAttribute(
        'href',
        'https://www.propertydaily.example.com/northwind-lease',
      )
      // Then the report's line, and the question.
      expect(known().getByText('Research: 3 days ago')).toBeInTheDocument()
      expect(known().queryByText('Research, 27 Nov: a B lead.')).toBeNull()
      expect(known().getByText('Research Northwind? About US$0.38.')).toBeInTheDocument()
    })

    it('says plainly when there is no research of it yet', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind')
      expect(await known().findByText('No research of this company yet.')).toHaveClass('font-serif')
    })
  })

  describe('the cost question and the start', () => {
    it('starts one research with the box’s key, then opens its page', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: (call: Call) =>
          call.method === 'POST'
            ? Response.json({ report: runningRow({ id: NEW_ID }), started: true }, { status: 201 })
            : Response.json(reportPage([])),
      })
      const { user } = renderBox('/research?company=Northwind&city=Melbourne')
      const button = await box().findByRole('button', { name: 'Start research' })
      await waitFor(() => {
        expect(button).toBeEnabled()
      })

      await user.click(button)

      expect(await screen.findByText('The report page')).toBeInTheDocument()
      expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
        `/research/${NEW_ID}`,
      )
      expect(starts(calls)).toHaveLength(1)
      expect(starts(calls)[0]?.body).toEqual({ company: 'Northwind', city: 'Melbourne' })
      expect(starts(calls)[0]?.headers?.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/)
    })

    it('starts at once while another research goes (PLAN-V36 T1-4): nothing waits for it', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        // A research of another company is going, and so may a Lead Finder run: the server
        // starts this one at once all the same
        [REPORTS]: (call: Call) =>
          call.method === 'POST'
            ? Response.json({ report: runningRow({ id: NEW_ID }), started: true }, { status: 201 })
            : Response.json(reportPage([runningRow({ company: 'Boxhill Software' })])),
      })
      const { user } = renderBox('/research?company=Northwind&city=Melbourne')
      const button = await box().findByRole('button', { name: 'Start research' })
      await waitFor(() => {
        expect(button).toBeEnabled()
      })

      await user.click(button)

      expect(await screen.findByText('The report page')).toBeInTheDocument()
      expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
        `/research/${NEW_ID}`,
      )
      expect(starts(calls)).toHaveLength(1)
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('sends the same key again after a refusal, and says the problem in its own words', async () => {
      width()
      let refuse = true
      const calls = mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: (call: Call) => {
          if (call.method !== 'POST') return Response.json(reportPage([]))
          if (refuse) {
            refuse = false
            return Response.json(
              {
                title: 'Runs are busy',
                status: 409,
                detail: 'Too many runs are going at once (20). Try again in a few minutes.',
                code: 'too_many_runs',
              },
              { status: 409 },
            )
          }
          return Response.json(
            { report: runningRow({ id: NEW_ID }), started: true },
            { status: 201 },
          )
        },
      })
      const { user } = renderBox('/research?company=Northwind')
      const button = await box().findByRole('button', { name: 'Start research' })
      await waitFor(() => {
        expect(button).toBeEnabled()
      })

      await user.click(button)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Runs are busy. Too many runs are going at once (20). Try again in a few minutes.',
      )
      expect(screen.queryByText('The report page')).toBeNull()

      await user.click(box().getByRole('button', { name: 'Start research' }))
      expect(await screen.findByText('The report page')).toBeInTheDocument()
      const [first, second] = starts(calls)
      expect(second?.headers?.get('idempotency-key')).toBe(first?.headers?.get('idempotency-key'))
    })

    it('starts nothing for a name still being typed: the last answer stays, dimmed', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: (call: Call) =>
          Response.json(
            currentReport({
              question: `Research ${new URLSearchParams(call.search).get('name') ?? ''}? About US$0.38.`,
            }),
          ),
        [REPORTS]: reportPage([]),
      })
      const { user } = renderBox('/research?company=Northwind')
      await known().findByText('Research Northwind? About US$0.38.')

      await user.type(box().getByLabelText('Company name'), ' Freight')
      // Until the new name has its answer, the old one starts nothing.
      expect(box().getByRole('button', { name: 'Start research' })).toBeDisabled()
      expect(
        await known().findByText('Research Northwind Freight? About US$0.38.'),
      ).toBeInTheDocument()
      await waitFor(() => {
        expect(box().getByRole('button', { name: 'Start research' })).toBeEnabled()
      })
    })

    it('shows the page that is already going when the server says so', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [CURRENT]: currentReport(),
        [REPORTS]: (call: Call) =>
          call.method === 'POST'
            ? Response.json({ report: runningRow(), started: false })
            : Response.json(reportPage([])),
      })
      const { user } = renderBox('/research?company=Northwind')
      const button = await box().findByRole('button', { name: 'Start research' })
      await waitFor(() => {
        expect(button).toBeEnabled()
      })
      await user.click(button)

      expect(await screen.findByText('The report page')).toBeInTheDocument()
      expect(screen.getByRole('status', { name: 'Address' })).toHaveTextContent(
        `/research/${OTHER_ID}`,
      )
      // The toast says it (its live region may carry the words too).
      expect(
        await screen.findAllByText('A research of Northwind was already going, so this is it.'),
      ).not.toHaveLength(0)
    })
  })

  describe('who may', () => {
    it('lets a Viewer read what we have, with no start button', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': meAnswer('viewer', ['companies.research']),
        [CURRENT]: currentReport({ report: reportRow({ fresh: false }), fresh: false }),
        [REPORTS]: reportPage([]),
      })
      renderBox('/research?company=Northwind', signedInAs('viewer', ['companies.research']))

      expect(await known().findByText('Research: 3 days ago')).toBeInTheDocument()
      expect(box().queryByRole('button', { name: 'Start research' })).toBeNull()
      expect(known().queryByText('Research Northwind? About US$0.38.')).toBeNull()
      expect(
        known().getByText(
          'Viewers can look but not change things. Ask Al Sample if you need more.',
        ),
      ).toBeInTheDocument()
      // Reading what we have is theirs: the next step is the report.
      expect(navy()).toEqual(['Open the report'])
      expect(starts(calls)).toHaveLength(0)
    })

    it('says the page is not open to someone without the Research tick, and asks nothing', async () => {
      width()
      const calls = mockApi({
        '/api/v1/auth/me': meAnswer('staff', ['companies.companies', 'companies.call_prep']),
        [CURRENT]: currentReport(),
        [REPORTS]: reportPage([]),
      })
      renderBox(
        '/research?company=Northwind',
        signedInAs('staff', ['companies.companies', 'companies.call_prep']),
      )

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Not open to you' }),
      ).toBeInTheDocument()
      expect(calls.filter((call) => call.path.startsWith('/api/v1/companies/research'))).toEqual([])
    })
  })
})
