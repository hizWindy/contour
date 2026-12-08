/**
 * A research's own page (PLAN-V29 T3-3, choices 18, 19 and 21), against a fake server in T3-2's
 * shapes and a fake findings stream, at a laptop's width (1440px) and a phone's (390px): findings
 * as they arrive, then the report on the same page; a research that didn't finish.
 *
 * The report read as a brief (PLAN-V32 T3-4, choices 24 to 32): its parts in order; the plain
 * verdict, with the tier and score only in "How we scored it"; the likely project; each fit-out
 * row's finding or "Not found"; what changed; who to call with their HubSpot marks; Growth; In
 * HubSpot; the bottom; a report saved before PLAN-V32; and the header's buttons, each only for the
 * people who may use it, with one Navy button at most. The page's height and the phone's layout
 * are checked in a real browser (`scripts/report-height.js`): jsdom has no layout.
 * Made-up names only: Northwind, Jo Sample, Dana Reid, Priya Nair, Tom Hale. Today is 5 Dec 2026.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { ReportOut } from '@/api/types'
import type { Feature } from '@/auth/can'
import { AI_MADE, CAN_LEAVE } from '@/components/ai-working'
import { makeWrite } from '@/components/hubspot/test-write'
import { followAiWork } from '@/test/ai-work'
import { FakeEventSource } from '@/test/fake-event-source'
import { factIdsShown } from '@/test/fact-ids'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import ReportPage from './report'
import {
  companyReport,
  daysAgo,
  HUBSPOT_ID,
  inHubSpot,
  LEAD_ID,
  meAnswer,
  oldCompanyReport,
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
        await screen.findByRole('heading', { level: 2, name: 'Worth a call now' }),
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
})

// --- The report, read as a brief (PLAN-V32 T3-4) ----------------------------------------------

/** 5 Dec 2026, 1 pm in Melbourne: the fixtures' dates read as the plan's examples. */
const NOW = new Date('2026-12-05T02:00:00Z')

const ALL_TICKS: Feature[] = [
  'companies.research',
  'companies.companies',
  'companies.call_prep',
  'lead_finder.send_to_hubspot',
]

/** The report's page, its answer from the fake server, for this person. */
async function openReport(answer: ReportOut, me: SignIn = { state: 'off' }) {
  mockApi({
    '/api/v1/auth/me':
      me.state === 'signed_in'
        ? meAnswer(me.user.role, me.user.features as Feature[])
        : SIGN_IN_OFF,
    [REPORT]: answer,
  })
  const rendered = renderReport(me, false)
  await screen.findByRole('heading', { level: 1, name: 'Northwind' })
  return rendered
}

/** The header's buttons and links, by name, with their look. */
function buttons(): Record<string, string | null> {
  const header = document.querySelector('[data-slot=page-header]')
  const found: Record<string, string | null> = {}
  for (const button of header?.querySelectorAll('[data-slot=button]') ?? []) {
    const name = button.textContent.replace(/,.*$/, '').trim()
    found[name] = button.getAttribute('data-variant')
  }
  return found
}

/** A person with no HubSpot user, like a designer (PLAN-V23 T3-4). */
function noHubSpotUser(features: Feature[]): SignIn {
  const me = signedInAs('staff', features)
  return me.state === 'signed_in' ? { ...me, user: { ...me.user, hubspot: 'none' } } : me
}

/** The left column's headings, then the side panel's. */
const LEFT = ['Who they are', "How they'd buy a fit-out", 'What changed']
const SIDE = ['Who to call', 'Growth', 'In HubSpot']

describe.each([
  ['a laptop (1280px)', asLaptop, [...LEFT, ...SIDE]],
  ['a phone (390px)', asPhone, [...SIDE, ...LEFT]],
])('the report, read as a brief, on %s', (_, width, columns) => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    width()
  })

  it('reads in the order it shows: the header, the answer, the two columns, then the bottom', async () => {
    await openReport(inHubSpot())
    const header = document.querySelector('[data-slot=page-header]')
    expect(header).toHaveTextContent(
      'Logistics · about 340 staff · Melbourne · northwind.com.au (opens in a new tab) · researched 2 Dec by Jo Sample',
    )
    expect(
      within(header as HTMLElement).getByRole('link', { name: /northwind\.com\.au/ }),
    ).toHaveAttribute('href', 'https://northwind.com.au/')
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Worth a call now', ...columns, 'How we scored it', 'All sources'])
    // A report with the brief's parts has no line asking for a new research.
    expect(screen.queryByText(/Research again to add/)).toBeNull()
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('answers in plain words, with the tier and score only in How we scored it', async () => {
    const { user } = await openReport(reportOut())
    const answer = screen.getByRole('region', { name: 'The answer' })
    expect(within(answer).getByText('Pass')).toHaveAttribute('data-slot', 'badge')
    expect(within(answer).getByRole('heading', { level: 2 })).toHaveTextContent('Worth a call now')
    expect(
      within(answer).getByText(
        'Hiring 40 people in Melbourne, its lease ends in March 2028, and no new office or advisor is picked yet.',
      ),
    ).toBeInTheDocument()
    expect(within(answer).getByRole('link', { name: /news\.example\.com/ })).toHaveAttribute(
      'href',
      'https://news.example.com/northwind-hiring',
    )
    // Lead Finder words stay out of the first read (choice 29).
    expect(document.body).not.toHaveTextContent(/Tier B|score 68|points/)

    const scored = screen.getByRole('button', { name: 'How we scored it' })
    expect(scored).toHaveAttribute('aria-expanded', 'false')
    await user.click(scored)
    const fold = scored.closest('[data-slot=collapsible]') as HTMLElement
    expect(fold).toHaveTextContent(/Tier B.*score 68.*Medium confidence/)
    const signs = within(fold).getByRole('list', { name: 'Signs of growth or an office change' })
    expect(within(signs).getAllByRole('listitem')[0]).toHaveTextContent(
      'Fast growth25 pointsVery strongFrom the search, not checked by the research',
    )
    expect(within(fold).getByRole('list', { name: 'In its favour' })).toBeInTheDocument()
  })

  it.each([
    ['director_review', 'Check with a director first', 'Director review'],
    ['watch', 'Not yet, check again later', 'Watch'],
  ] as const)(
    "says a %s plainly, its badge keeping Contour's word",
    async (result, verdict, badge) => {
      await openReport(reportOut({ result, report: companyReport({ result }) }))
      const answer = screen.getByRole('region', { name: 'The answer' })
      expect(within(answer).getByRole('heading', { level: 2 })).toHaveTextContent(verdict)
      expect(within(answer).getByText(badge)).toHaveAttribute('data-slot', 'badge')
    },
  )

  it('gives a Drop its reason to be left out', async () => {
    await openReport(
      reportOut({
        result: 'drop',
        report: companyReport({
          result: 'drop',
          result_label: 'Not now',
          tier: 'discard',
          left_out: 'Law firm. Its site says it is a law firm.',
        }),
      }),
    )
    const answer = screen.getByRole('region', { name: 'The answer' })
    expect(within(answer).getByRole('heading', { level: 2 })).toHaveTextContent('Not a fit for now')
    expect(within(answer).getByText('Law firm. Its site says it is a law firm.')).toBeVisible()
  })

  it('keeps the AI-made mark, the cost and the other reports under the answer (PLAN-V31)', async () => {
    await openReport(reportOut({ style: 'deep' }))
    const answer = screen.getByRole('region', { name: 'The answer' })
    expect(within(answer).getByText(AI_MADE).closest('[data-slot=ai-made]')).toHaveAttribute(
      'data-by',
      'ai',
    )
    expect(within(answer).getByText('Cost US$0.41. Deep research.')).toBeInTheDocument()
    expect(within(answer).getByRole('link', { name: 'All reports of Northwind' })).toHaveAttribute(
      'href',
      '/research?q=Northwind',
    )
    // Who researched it and when is said once, in the header.
    expect(screen.getAllByText(/researched 2 Dec/i)).toHaveLength(1)
    // Fresh: no line about its age.
    expect(within(answer).queryByText(/days old/)).toBeNull()
  })

  it('shows the likely project as the lead card says it, or that the size isn’t known', async () => {
    await openReport(reportOut())
    const project = document.querySelector('[data-slot=likely-project]') as HTMLElement
    expect(project).toHaveTextContent(
      'Likely projectAbout 3,400 m² · about A$5.1M340 staff × 10 m² × A$1,500 per m². A guide, not a quote.',
    )
  })

  it('says "Size not known yet" without a size', async () => {
    await openReport(reportOut({ report: companyReport({ size: null }) }))
    const project = document.querySelector('[data-slot=likely-project]') as HTMLElement
    expect(project).toHaveTextContent('Likely projectSize not known yet')
  })

  it('gives each fit-out row its finding and source, or "Not found", never leaving one out', async () => {
    await openReport(reportOut())
    const part = screen.getByRole('region', { name: "How they'd buy a fit-out" })
    const rows = [...part.querySelectorAll('[data-row]')].map((row) => [
      row.getAttribute('data-row'),
      row.textContent,
    ])
    expect(rows).toEqual([
      [
        'office',
        'Office and leaseLevel 4, 12 Sample Street, Melbourne2,500 m² · about 7 m² a person · lease ends Mar 2028Property Daily (opens in a new tab)',
      ],
      [
        'fitout',
        'Last fit-outMar 2018, 8 years old · in its office since 2015More than 5 years at one addressnews.example.com (opens in a new tab)Property Daily (opens in a new tab)',
      ],
      ['advisors', 'AdvisorsNot found'],
      ['buying', 'How they buyHires firms directly.news.example.com (opens in a new tab)'],
      [
        'plans',
        'Workplace plansAsked staff back to the office four days a week.A refit where they are is a job too.news.example.com (opens in a new tab)',
      ],
      [
        'cares',
        'They care aboutIts careers page talks about culture and a 5 star NABERS rating.news.example.com (opens in a new tab)',
      ],
    ])
    const office = part.querySelector('[data-row=office]') as HTMLElement
    expect(within(office).getByRole('link', { name: /Property Daily/ })).toHaveAttribute(
      'href',
      'https://property.example.com/northwind-lease',
    )
  })

  it('lists what changed, newest first, with each source by name', async () => {
    await openReport(reportOut())
    const changed = screen.getByRole('list', { name: 'What changed' })
    expect(
      within(changed)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      '14 NovNew CEO, from a larger rival.news.example.com (opens in a new tab)',
      '12 OctHiring 40 staff in Melbourne this year.news.example.com (opens in a new tab)',
      '20 SepWon a national contract with a large retailer.news.example.com (opens in a new tab)',
    ])
  })

  it('names who to call with their HubSpot marks, then Growth, for a company not in HubSpot', async () => {
    await openReport(reportOut())
    const people = screen.getByRole('list', { name: 'Who to call' })
    expect(
      within(people)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Dana Reid · Chief Executive OfficerNot in HubSpot yetnews.example.com (opens in a new tab)',
      'Priya Nair · Head of PropertyNot in HubSpot yetnews.example.com (opens in a new tab)',
      'Facilities managerNo name found yet',
    ])
    // Each mark has its icon, never its colour alone.
    for (const mark of people.querySelectorAll('[data-slot=hubspot-mark]')) {
      expect(mark.querySelector('svg')).not.toBeNull()
    }
    const growth = screen.getByRole('region', { name: 'Growth' })
    expect(
      within(growth).getByText('340 staff, up 13% in 12 months (Core Signal, 27 Nov)'),
    ).toBeVisible()
    expect(growth).toHaveTextContent('Open roles12 office roles in Melbourne')
    expect(growth).toHaveTextContent('Money raisedRaised A$20M from investors in August.')
    // Not in HubSpot: no In HubSpot part.
    expect(screen.queryByRole('region', { name: 'In HubSpot' })).toBeNull()
  })

  it('shows a HubSpot company’s owner, last contact and deals, with links to HubSpot', async () => {
    await openReport(inHubSpot())
    const people = screen.getByRole('list', { name: 'Who to call' })
    const priya = within(people).getAllByRole('listitem')[1]
    expect(priya).toHaveTextContent(
      /^Priya Nair · Head of PropertyIn HubSpot.* · last call 3 Nov, no answer/,
    )
    expect(within(priya).getByRole('link', { name: /In HubSpot/ })).toHaveAttribute(
      'href',
      'https://app.hubspot.com/contacts/1/record/0-1/77',
    )
    const hubspot = screen.getByRole('region', { name: 'In HubSpot' })
    expect(hubspot).toHaveTextContent('OwnerTom HaleLast contact3 NovOpen deals1')
    expect(within(hubspot).getByRole('link', { name: /Open in HubSpot/ })).toHaveAttribute(
      'href',
      `https://app.hubspot.com/contacts/1/company/${HUBSPOT_ID}`,
    )
  })

  it('keeps the HubSpot words but no HubSpot link for a person with no HubSpot user', async () => {
    await openReport(inHubSpot(), noHubSpotUser(ALL_TICKS))
    expect(screen.getByRole('list', { name: 'Who to call' })).toHaveTextContent(
      'In HubSpot · last call 3 Nov, no answer',
    )
    expect(screen.queryByRole('link', { name: /In HubSpot/ })).toBeNull()
    expect(screen.getByRole('region', { name: 'In HubSpot' })).toHaveTextContent('Tom Hale')
    for (const link of document.querySelectorAll('a[href]')) {
      expect(link.getAttribute('href')).not.toMatch(/hubspot\.com/)
    }
  })

  it('ends with what isn’t known yet, then How we scored it and All sources, closed', async () => {
    const { user } = await openReport(reportOut())
    expect(document.querySelector('[data-slot=not-known]')).toHaveTextContent(
      'Not known yet: who decides.',
    )
    const sources = screen.getByRole('button', { name: 'All sources' })
    expect(sources).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'What each source said' })).toBeNull()
    await user.click(sources)
    const fold = sources.closest('[data-slot=collapsible]') as HTMLElement
    // Each fact with its source, and dates in short words (choice 29).
    expect(fold).toHaveTextContent('Lease endMar 2028Property DailyConfirmed')
    expect(fold).toHaveTextContent('Office size2,500 m²Property Daily')
    expect(fold).not.toHaveTextContent('2028-03')
    const said = within(fold).getByRole('list', { name: 'What each source said' })
    expect(within(said).getByRole('link')).toHaveAttribute(
      'href',
      'https://news.example.com/northwind-second-office',
    )
    expect(said).toHaveTextContent('1 Aug 2025')
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('reads a report saved before PLAN-V32: its own parts, "Not found", and one quiet line', async () => {
    await openReport(reportOut({ report: oldCompanyReport(), who_to_call: [], growth: null }))
    expect(screen.getByText("Research again to add who to call and how they'd buy.")).toBeVisible()
    // Its summary is the one point on who they are; its Why now is the answer.
    expect(screen.getByRole('list', { name: 'Who they are' })).toHaveTextContent(
      'Northwind is hiring 40 staff in Melbourne this year and has outgrown its office.',
    )
    expect(
      screen.getByText('It is growing fast, and its lease ends within two years.'),
    ).toBeVisible()
    const part = screen.getByRole('region', { name: "How they'd buy a fit-out" })
    expect([...part.querySelectorAll('[data-found=false]')]).toHaveLength(5)
    expect(screen.getByRole('region', { name: 'Who to call' })).toHaveTextContent('Not found')
    expect(document.querySelector('[data-slot=likely-project]')).toHaveTextContent(
      'Size not known yet',
    )
    expect(screen.getByRole('region', { name: 'Growth' })).toHaveTextContent(
      'Open rolesNot foundMoney raisedNot found',
    )
  })
})

describe('the report on a phone (choice 32)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    asPhone()
  })

  it('puts the side panel under the answer, and the columns stack', async () => {
    await openReport(inHubSpot())
    const side = document.querySelector('[data-slot=report-side]') as HTMLElement
    const columns = side.parentElement as HTMLElement
    // One column under 1280px, the two side by side from there.
    expect(columns).toHaveClass('grid', 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]')
    // The code has the side panel first too, so the keyboard meets it where the eye does.
    expect(columns.firstElementChild).toBe(side)
    // No CSS `order` moves a column: only the code's order counts.
    const moved = [...columns.children].filter((part) => /(^|[\s:])order-/.test(part.className))
    expect(moved).toEqual([])
  })

  it('puts the side panel after the left column on a laptop', async () => {
    asLaptop()
    await openReport(inHubSpot())
    const side = document.querySelector('[data-slot=report-side]') as HTMLElement
    const columns = side.parentElement as HTMLElement
    expect(columns.lastElementChild).toBe(side)
    expect(columns.firstElementChild).toHaveTextContent('Who they are')
  })
})

describe('the header’s buttons (choice 24)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    asLaptop()
  })

  it('gives a fresh good lead not in HubSpot all three, with Open call prep the Navy one', async () => {
    await openReport(reportOut())
    expect(buttons()).toEqual({
      'Open call prep': 'default',
      'Add to HubSpot': 'outline',
      'Research again': 'ghost',
    })
    expect(screen.getByRole('link', { name: /Open call prep/ })).toHaveAttribute(
      'href',
      `/companies/${encodeURIComponent(`lead:${LEAD_ID}`)}?prep=1`,
    )
    expect(screen.getByRole('link', { name: 'Research again' })).toHaveAttribute(
      'href',
      '/research?company=Northwind&city=Melbourne&website=northwind.com.au&again=1',
    )
    expect(navy()).toEqual(['Open call prep'])
  })

  it('opens call prep by the HubSpot id, with no Add to HubSpot, for a HubSpot company', async () => {
    await openReport(inHubSpot())
    expect(buttons()).toEqual({ 'Open call prep': 'default', 'Research again': 'ghost' })
    expect(screen.getByRole('link', { name: /Open call prep/ })).toHaveAttribute(
      'href',
      `/companies/${HUBSPOT_ID}?prep=1`,
    )
  })

  it('makes Research again the Navy one once the report is older', async () => {
    await openReport(
      reportOut({ fresh: false, finished_at: daysAgo(45), created_at: daysAgo(45, 5) }),
    )
    expect(
      screen.getByText("This report is 45 days old. Research again for today's view."),
    ).toBeVisible()
    expect(buttons()).toEqual({
      'Open call prep': 'outline',
      'Add to HubSpot': 'outline',
      'Research again': 'default',
    })
    expect(navy()).toEqual(['Research again'])
  })

  it('has no call prep for a Watch not in HubSpot (TBC)', async () => {
    await openReport(reportOut({ result: 'watch', report: companyReport({ result: 'watch' }) }))
    expect(buttons()).toEqual({ 'Add to HubSpot': 'outline', 'Research again': 'outline' })
    expect(navy()).toEqual([])
  })

  it.each([
    ['all the ticks', 'staff', ALL_TICKS, ['Open call prep', 'Add to HubSpot', 'Research again']],
    ['the Research tick only', 'staff', ['companies.research'], ['Research again']],
    [
      // No Lead Finder tick at all: the server wouldn't open the found company (code review).
      'no Lead Finder tick, so no "send to HubSpot" either',
      'staff',
      ['companies.research', 'companies.companies', 'companies.call_prep'],
      ['Research again'],
    ],
    [
      'no Companies tick',
      'staff',
      ['companies.research', 'companies.call_prep', 'lead_finder.send_to_hubspot'],
      ['Add to HubSpot', 'Research again'],
    ],
    ['every tick, as a Viewer', 'viewer', ALL_TICKS, []],
  ] as const)('shows a person with %s only theirs', async (_, role, features, shown) => {
    await openReport(reportOut(), signedInAs(role, [...features]))
    expect(Object.keys(buttons())).toEqual(shown)
    expect(navy().length).toBeLessThanOrEqual(1)
  })

  it('opens call prep for a HubSpot company without the Lead Finder tick', async () => {
    const features: Feature[] = ['companies.research', 'companies.companies', 'companies.call_prep']
    await openReport(inHubSpot(), signedInAs('staff', features))
    expect(buttons()).toEqual({ 'Open call prep': 'default', 'Research again': 'ghost' })
    expect(screen.getByRole('link', { name: /Open call prep/ })).toHaveAttribute(
      'href',
      `/companies/${HUBSPOT_ID}?prep=1`,
    )
  })

  it('opens the lead card’s HubSpot preview for the report’s lead', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': SIGN_IN_OFF,
      [REPORT]: reportOut(),
      [`/api/v1/lead-finder/leads/${LEAD_ID}/hubspot/preview`]: makeWrite({
        subject: `lead:${LEAD_ID}`,
      }),
    })
    const { user } = renderReport({ state: 'off' }, false)
    await user.click(await screen.findByRole('button', { name: 'Add to HubSpot' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Send Northwind to HubSpot?' })
    expect(dialog).toBeInTheDocument()
    await waitFor(() => {
      expect(
        calls.filter((call) => call.path.endsWith('/hubspot/preview')).map((call) => call.method),
      ).toEqual(['POST'])
    })
    // Nothing is sent until the person confirms.
    expect(calls.some((call) => call.path.endsWith('/hubspot/send'))).toBe(false)
  })

  it('gives a research that didn’t finish only Research again, the Navy one', async () => {
    await openReport(
      reportOut({
        status: 'failed',
        report: null,
        result: null,
        tier: null,
        score: null,
        fresh: false,
        error: "The research didn't finish. Claude's daily limit is reached. Try again later.",
      }),
    )
    expect(buttons()).toEqual({ 'Research again': 'default' })
    // No "researched" words for a research that didn't finish.
    expect(document.querySelector('[data-slot=page-header]')).toHaveTextContent(
      'Melbourne · northwind.com.au',
    )
    expect(document.querySelector('[data-slot=page-header]')).not.toHaveTextContent(/researched/)
  })
})
