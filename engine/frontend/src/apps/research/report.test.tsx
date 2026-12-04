/**
 * A research's own page (PLAN-V29 T3-3, choices 18, 19 and 21), against a fake server in T3-2's
 * shapes and a fake findings stream, at a laptop's width (1440px) and a phone's (390px): findings
 * as they arrive, then the report on the same page; the report itself with its sources; a fresh and
 * an older report's "Research again"; a research that didn't finish; and a Viewer.
 * Made-up names only: Northwind, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { AI_MADE, CAN_LEAVE } from '@/components/ai-working'
import { followAiWork } from '@/test/ai-work'
import { FakeEventSource } from '@/test/fake-event-source'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import ReportPage from './report'
import {
  companyReport,
  daysAgo,
  meAnswer,
  REPORT_ID,
  reportOut,
  runEvent,
  SIGN_IN_OFF,
  signedInAs,
} from './test-reports'

const REPORT = `/api/v1/companies/research/reports/${REPORT_ID}`

/** The report's page. `followed`: the top bar follows its research, the person's own. */
function renderReport(me: SignIn = { state: 'off' }, followed = true) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  if (followed) followAiWork(queryClient, { kind: 'research', id: REPORT_ID })
  return renderWithProviders(
    <Routes>
      <Route path="/research/:reportId" element={<ReportPage />} />
    </Routes>,
    { route: `/research/${REPORT_ID}`, queryClient },
  )
}

/** A running report, its body still to come. */
function running() {
  return reportOut({
    status: 'running',
    result: null,
    tier: null,
    score: null,
    report: null,
    cost_usd: '0',
    created_at: daysAgo(0, 2),
    finished_at: null,
    fresh: false,
  })
}

function finding(seq: number, text: string, url: string, next?: string) {
  return runEvent(seq, 'finding', {
    company: 'Northwind',
    text,
    source_url: url,
    ...(next ? { next_question: next } : {}),
  })
}

function navy(): string[] {
  return [...document.querySelectorAll('[data-slot=button][data-variant=default]')].map(
    (button) => button.textContent,
  )
}

describe('the AI working piece', () => {
  it("promises no notice for a research the top bar doesn't follow, like a teammate's (PLAN-V31 choice 20)", async () => {
    mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: () => Response.json(running()) })
    renderReport(undefined, false)
    const card = await screen.findByRole('region', { name: 'Researching Northwind' })
    expect(within(card).queryByText(CAN_LEAVE)).toBeNull()
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  describe('findings as they arrive', () => {
    it('shows each finding with its source, then the report on the same page', async () => {
      width()
      let answer = running()
      mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: () => Response.json(answer) })
      renderReport()

      // The shared "AI is working" piece (PLAN-V31 T2-3) is the card's heading, and it says
      // nothing of its own to a screen reader: the page's one line does.
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Researching Northwind' }),
      ).toHaveAttribute('data-slot', 'ai-working-title')
      const card = screen.getByRole('region', { name: 'Researching Northwind' })
      expect(within(card).getByText(CAN_LEAVE)).toBeInTheDocument()
      expect(card.querySelectorAll('[aria-live], [role=status], [role=alert]')).toHaveLength(0)
      expect(card.textContent).not.toMatch(/loading/i)
      expect(
        screen.getByText('Checking the web. The first finding shows here as it arrives.'),
      ).toBeInTheDocument()
      await waitFor(() => {
        expect(FakeEventSource.instances).toHaveLength(1)
      })
      const stream = FakeEventSource.last()
      expect(stream.url).toBe(`/api/v1/companies/research/reports/${REPORT_ID}/findings?after=0`)
      // A screen reader hears one line as it goes, never each finding.
      expect(
        screen.getByText('Researching Northwind. Each finding shows as it arrives.'),
      ).toHaveClass('sr-only')

      act(() => {
        stream.emitOpen()
        stream.emitMessage(
          finding(
            1,
            'Northwind hired 40 staff this year.',
            'https://news.example.com/northwind-hiring',
            'A second office?',
          ),
        )
        stream.emitMessage(
          finding(
            2,
            'Northwind signed no new lease.',
            'https://www.property.example.com/northwind',
          ),
        )
      })
      const list = screen.getByRole('list', { name: 'Findings so far' })
      const lines = within(list).getAllByRole('listitem')
      expect(lines.map((line) => line.textContent)).toEqual([
        'Found: Northwind hired 40 staff this year (news.example.com (opens in a new tab)). Now checking: A second office?',
        'Found: Northwind signed no new lease (property.example.com (opens in a new tab)).',
      ])
      expect(within(lines[0]).getByRole('link')).toHaveAttribute(
        'href',
        'https://news.example.com/northwind-hiring',
      )

      // The run ends: the page reads the report, and the report takes the findings' place.
      answer = reportOut()
      act(() => {
        stream.emitMessage(
          runEvent(3, 'company_done', {
            name: 'Northwind',
            lead_id: '99999999-2222-3333-4444-555555555555',
            result: 'pass',
            score: 68,
            cost_usd: '0.41',
            hubspot_status: 'new',
          }),
        )
        stream.emitMessage(runEvent(4, 'run_finished', { status: 'done', cost_usd: '0.41' }))
      })
      expect(
        await screen.findByText(
          'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
        ),
      ).toBeInTheDocument()
      expect(screen.queryByRole('list', { name: 'Findings so far' })).toBeNull()
      expect(screen.getByText('The report on Northwind is ready.')).toHaveClass('sr-only')
      expect(stream.closedByClient).toBe(true)
      expect(FakeEventSource.instances).toHaveLength(1)
    })

    it('says the research finished while its report is filled (PLAN-V31 T2-3)', async () => {
      width()
      mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: () => Response.json(running()) })
      renderReport()
      await screen.findByRole('heading', { level: 2, name: 'Researching Northwind' })
      await waitFor(() => {
        expect(FakeEventSource.instances).toHaveLength(1)
      })
      const stream = FakeEventSource.last()
      act(() => {
        stream.emitOpen()
        stream.emitMessage(runEvent(1, 'run_finished', { status: 'done', cost_usd: '0.41' }))
      })
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Finished researching Northwind' }),
      ).toBeInTheDocument()
      expect(screen.getByText('The research is done. Its report is on its way.')).toBeVisible()
      // Only true while it ran: that you can leave.
      expect(screen.queryByText(CAN_LEAVE)).toBeNull()
    })

    it('says so when it couldn’t research the company, then shows why it didn’t finish', async () => {
      width()
      let answer = running()
      mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: () => Response.json(answer) })
      renderReport()
      await screen.findByRole('heading', { level: 2, name: 'Researching Northwind' })
      await waitFor(() => {
        expect(FakeEventSource.instances).toHaveLength(1)
      })
      const stream = FakeEventSource.last()

      act(() => {
        stream.emitMessage(
          runEvent(1, 'company_skipped', {
            name: 'Northwind',
            reason: "Claude's daily limit is reached",
            count: 1,
          }),
        )
      })
      expect(
        screen.getByText("Northwind couldn't be researched: Claude's daily limit is reached."),
      ).toBeInTheDocument()

      answer = reportOut({
        status: 'failed',
        report: null,
        result: null,
        tier: null,
        score: null,
        fresh: false,
        error: "The research didn't finish. Claude's daily limit is reached. Try again later.",
      })
      act(() => {
        stream.emitMessage(runEvent(2, 'run_finished', { status: 'done', cost_usd: '0.02' }))
      })
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "The research of Northwind didn't finish.",
        }),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          "The research didn't finish. Claude's daily limit is reached. Try again later.",
        ),
      ).toBeInTheDocument()
      // Research again is the next step.
      expect(navy()).toEqual(['Research again'])
    })
  })

  describe('the report', () => {
    it('answers first: the result, the tier line, the summary, when and what it cost', async () => {
      width()
      mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: reportOut() })
      renderReport()

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Northwind' }),
      ).toBeInTheDocument()
      expect(screen.getByText('Melbourne · northwind.com.au · Logistics')).toBeInTheDocument()
      const headline = screen.getByRole('region', { name: 'Pass' })
      expect(within(headline).getByText('Pass')).toBeInTheDocument()
      // "B · 68 · Medium" (the lead card's headline), read as "Tier B, score 68, Medium confidence".
      expect(headline).toHaveTextContent(/Tier B.*score 68.*Medium confidence/)
      expect(
        within(headline).getByText('Researched 3 days ago by Jo Sample. Cost US$0.41.'),
      ).toBeInTheDocument()
      // The AI-made mark (PLAN-V31 T2-5): nobody edits a report, so it stays the AI's.
      expect(within(headline).getByText(AI_MADE).closest('[data-slot=ai-made]')).toHaveAttribute(
        'data-by',
        'ai',
      )
      // Fresh: no line about its age.
      expect(within(headline).queryByText(/days old/)).toBeNull()
      // The company's other reports, older ones too, are its history: the list, by its name.
      expect(
        within(headline).getByRole('link', { name: 'All reports of Northwind' }),
      ).toHaveAttribute('href', '/research?q=Northwind')
    })

    it('shows the work: Why now, the signs, the facts and what each source said, with their links', async () => {
      width()
      mockApi({ '/api/v1/auth/me': SIGN_IN_OFF, [REPORT]: reportOut() })
      renderReport()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })

      expect(
        screen.getByText('It is growing fast, and its lease ends within two years.'),
      ).toBeInTheDocument()
      expect(screen.getByText('Medium confidence')).toBeInTheDocument()
      expect(screen.getByText('“How are you fitting the new team in?”')).toBeInTheDocument()
      expect(screen.getByText('Who runs the move.')).toBeInTheDocument()

      // Signs, strongest first, each with its points; one the research didn't check says so.
      const signs = screen.getByRole('list', { name: 'Signs of growth or an office change' })
      const items = within(signs).getAllByRole('listitem')
      expect(items[0]).toHaveTextContent('Northwind is hiring 40 staff in Melbourne this year.')
      expect(items[0]).toHaveTextContent('25 points')
      expect(items[0]).toHaveTextContent('From the search, not checked by the research')
      expect(items[1]).toHaveTextContent('The lease on its Melbourne office ends in 2027.')
      expect(items[1]).toHaveTextContent('Property Daily')

      // Facts, each with where it came from.
      expect(screen.getByText('Staff in the city')).toBeInTheDocument()
      expect(screen.getByText('320')).toBeInTheDocument()
      expect(screen.getByText('Signal Hire')).toBeInTheDocument()
      expect(screen.getByText('About 3,000 m²')).toBeInTheDocument()

      // What each source said, with its page.
      const said = screen.getByRole('list', { name: 'What each source said' })
      expect(within(said).getByRole('link')).toHaveAttribute(
        'href',
        'https://news.example.com/northwind-second-office',
      )

      // Fresh: Research again is the quiet button, and it fills the box in with the company.
      const again = screen.getByRole('link', { name: 'Research again' })
      expect(again).toHaveAttribute('data-variant', 'outline')
      expect(again).toHaveAttribute(
        'href',
        '/research?company=Northwind&city=Melbourne&website=northwind.com.au&again=1',
      )
      expect(navy()).toEqual([])
    })

    it('lets a long sign name wrap in its badge, so a phone shows all of it (the M1 browser check)', async () => {
      width()
      const name = 'Big new contract or project award that means a large increase in office staff'
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [REPORT]: reportOut({
          report: companyReport({
            signs: [
              {
                kind: 'big_contract',
                label: name,
                what_happened: 'Northwind won a contract that needs 60 more office staff.',
                date: '2026-11-02',
                strength: 'high',
                points: 20,
                source: 'web',
                source_url: 'https://news.example.com/northwind-contract',
                checked: true,
              },
            ],
          }),
        }),
      })
      renderReport()
      const badge = await screen.findByText(name)
      // Still the outline badge, but its words may take more than one line: one line kept at a
      // fixed height cut the name off at "...a large incre" at 390px.
      expect(badge).toHaveAttribute('data-slot', 'badge')
      expect(badge).toHaveAttribute('data-variant', 'outline')
      expect(badge).toHaveClass('whitespace-normal', 'h-auto', 'min-h-6')
      expect(badge).not.toHaveClass('whitespace-nowrap')
      expect(badge).not.toHaveClass('h-6')
    })

    it('says how old an older report is, and Research again is the next step', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [REPORT]: reportOut({ fresh: false, finished_at: daysAgo(45), created_at: daysAgo(45, 5) }),
      })
      renderReport()
      expect(
        await screen.findByText("This report is 45 days old. Research again for today's view."),
      ).toBeInTheDocument()
      expect(navy()).toEqual(['Research again'])
    })

    it('says why the research left the company out, when it did', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': SIGN_IN_OFF,
        [REPORT]: reportOut({
          result: 'drop',
          report: companyReport({
            result: 'drop',
            result_label: 'Drop',
            tier: 'discard',
            left_out: 'Law firm. Its site says it is a law firm.',
          }),
        }),
      })
      renderReport()
      expect(
        await screen.findByText('Law firm. Its site says it is a law firm.'),
      ).toBeInTheDocument()
      expect(screen.getByText('Left out:')).toBeInTheDocument()
    })

    it('gives a Viewer the report, with no Research again', async () => {
      width()
      mockApi({
        '/api/v1/auth/me': meAnswer('viewer', ['companies.research']),
        [REPORT]: reportOut({ fresh: false }),
      })
      renderReport(signedInAs('viewer', ['companies.research']))
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })
      expect(screen.queryByRole('link', { name: 'Research again' })).toBeNull()
    })
  })
})
