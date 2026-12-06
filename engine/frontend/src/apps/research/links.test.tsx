/**
 * Research's links from other pages (PLAN-V29 T3-4, choice 20), against a fake server in the
 * contract's shapes, at a laptop's width (1440px) and a phone's (390px):
 *
 * - a fresh report shows on the company page and in the call prep panel ("Research: 3 days ago ·
 *   Open"), else "Research this company", which fills the box in;
 * - call prep's script cites the report's facts (R1 ...) like its other sources, with the Research
 *   tab's icon, and a prep written before the report says so, with Research again;
 * - someone without the Research tick sees no report line and no R facts, and nothing is asked;
 * - the lead card's HubSpot and research tab (Findings until PLAN-V34 T4-4) links to the report made
 *   from it.
 *
 * The Assistant's part ("Research Northwind" opens a fresh report, and a research it starts lands
 * in the tab) is in `apps/assistant/card/research.test.tsx`. Made-up names only: Northwind, Jo
 * Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CompanyDetail, PrepFacts, PrepOut, PrepSource } from '@/api/types'
import CompanyPage from '@/apps/companies/company-page'
import { PrepSheet } from '@/apps/companies/prep-sheet'
import LeadPage from '@/apps/lead-finder/lead'
import { LEAD_ID, makeLead } from '@/apps/lead-finder/lead/test-lead'
import type { Feature } from '@/auth/can'
import { factIdsShown } from '@/test/fact-ids'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { currentReport, REPORT_ID, reportPage, reportRow, signedInAs } from './test-reports'

const API = '/api/v1/companies'
const KEY = '301'
const PREP_ID = 'aaaaaaaa-1111-2222-3333-444444444444'
const WITHOUT_RESEARCH: Feature[] = [
  'companies.companies',
  'companies.call_prep',
  'lead_finder.results',
]

function company(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: KEY,
    source: 'hubspot',
    name: 'Northwind',
    domain: 'northwind.com.au',
    website: 'https://northwind.com.au',
    city: 'Melbourne',
    state: 'VIC',
    industry: 'Logistics',
    staff: 320,
    linkedin_staff: null,
    description: null,
    owner: 'Jo Sample',
    lifecycle_stage: null,
    last_talk: null,
    last_talk_note: null,
    next_lease_end: null,
    deal: 'none',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [
      {
        id: '201',
        name: 'Sam Sample',
        title: 'Head of Operations',
        phone: null,
        last_activity: null,
      },
    ],
    calls: [],
    people_status: 'ready',
    lead: null,
    ...changes,
  }
}

const R1: PrepSource = {
  id: 'R1',
  kind: 'report',
  label: 'Research report: sign',
  url: 'https://news.example.com/northwind-hiring',
  date: '2026-10-12',
}

function facts(changes: Partial<PrepFacts> = {}): PrepFacts {
  return {
    company_key: KEY,
    company_name: 'Northwind',
    city: 'Melbourne',
    industry: 'Logistics',
    staff: 320,
    owner: 'Jo Sample',
    deal: 'none',
    next_lease_end: null,
    last_talk: null,
    hubspot_url: null,
    person: { id: '201', name: 'Sam Sample', title: 'Head of Operations' },
    phone: null,
    last_call: null,
    facts: [
      { id: 'R1', text: 'A sign of an office change: hiring 40 staff (12 Oct 2026).', source: R1 },
    ],
    people: [
      {
        id: '201',
        name: 'Sam Sample',
        title: 'Head of Operations',
        phone: null,
        last_activity: null,
      },
    ],
    people_status: 'ready',
    prep_enabled: true,
    names_ok: true,
    prep_cap_usd: '0.25',
    report_id: REPORT_ID,
    ...changes,
  }
}

function prep(changes: Partial<PrepOut> = {}): PrepOut {
  return {
    id: PREP_ID,
    company_key: KEY,
    company_name: 'Northwind',
    person: { id: '201', name: 'Sam Sample', title: 'Head of Operations' },
    kind: 'person',
    trigger: 'person',
    status: 'ready',
    stage: 3,
    error: null,
    script: {
      still_there: 'unknown',
      still_there_note: null,
      news: [],
      opener: [{ text: 'Hi Sam, I hear Northwind is hiring 40 people.', sources: ['R1'] }],
      why_now: [],
      questions: [],
      if_they_say: [],
      goal: null,
      dropped: 0,
    },
    sources: [R1],
    web_checked: false,
    reused: false,
    made_by: 'Jo Sample',
    created_at: new Date(Date.now() - 60_000).toISOString(),
    finished_at: new Date().toISOString(),
    report_used: true,
    ...changes,
  }
}

interface Backend {
  current?: unknown
  facts?: PrepFacts
  prep?: PrepOut
  reports?: unknown
}

/** The fake server. Returns every request it got, as "GET /path?query". */
function stubBackend({
  current = currentReport({ report: reportRow({ id: REPORT_ID }), fresh: true }),
  facts: pack = facts(),
  prep: made = prep(),
  reports = reportPage([reportRow({ id: REPORT_ID })]),
}: Backend = {}): string[] {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const url = new URL(request.url)
      requests.push(`${request.method} ${url.pathname}${url.search}`)
      const path = url.pathname
      const answer = (): Response => {
        if (path === `${API}/research/current`) return Response.json(current)
        if (path === `${API}/research/reports`) return Response.json(reports)
        if (path === `${API}/${KEY}`) return Response.json(company())
        if (path === `${API}/${KEY}/facts`) return Response.json(pack)
        if (path === `${API}/preps` && request.method === 'POST') {
          return Response.json(made, { status: 201 })
        }
        if (path === `${API}/preps/${PREP_ID}`) return Response.json(made)
        if (path === `/api/v1/lead-finder/leads/${LEAD_ID}`) {
          return Response.json(makeLead({ company: 'Northwind' }))
        }
        return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
      }
      return Promise.resolve(answer())
    }),
  )
  return requests
}

function withMe(me: SignIn) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return queryClient
}

function researchAsks(requests: string[]): string[] {
  return requests.filter((request) => request.includes('/companies/research/'))
}

function renderCompanyPage(me: SignIn = { state: 'off' }) {
  return renderWithProviders(
    <Routes>
      <Route path="/companies/:key" element={<CompanyPage />} />
    </Routes>,
    { route: `/companies/${KEY}`, queryClient: withMe(me) },
  )
}

function renderPrep(me: SignIn = { state: 'off' }) {
  return renderWithProviders(
    <PrepSheet
      target={{
        companyKey: KEY,
        companyName: 'Northwind',
        person: { id: '201', name: 'Sam Sample', title: 'Head of Operations' },
      }}
      onClose={() => undefined}
      onChangeTarget={() => undefined}
    />,
    { queryClient: withMe(me) },
  )
}

function renderLead(me: SignIn = { state: 'off' }) {
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${LEAD_ID}`, queryClient: withMe(me) },
  )
}

/** The research line, once its answer is in. */
async function researchLine(scope: HTMLElement = document.body): Promise<HTMLElement> {
  return waitFor(() => {
    const line = scope.querySelector<HTMLElement>('[data-slot=research-link]')
    expect(line).not.toBeNull()
    expect(line?.querySelector('[data-slot=pending-text]')).toBeNull()
    return line as HTMLElement
  })
}

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  describe('the company page', () => {
    it('shows a fresh report: "Research: 3 days ago · Open", asked by its HubSpot id', async () => {
      width()
      const requests = stubBackend()
      renderCompanyPage()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })

      const line = await researchLine()
      expect(line).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(line).getByRole('link', { name: 'Open the research report' })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      expect(researchAsks(requests)).toEqual([`GET ${API}/research/current?hubspot_id=${KEY}`])
    })

    it('offers "Research this company" when there is no fresh report, with the box filled in', async () => {
      width()
      stubBackend({ current: currentReport({ report: reportRow({ fresh: false }), fresh: false }) })
      renderCompanyPage()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })

      const line = await researchLine()
      expect(within(line).getByRole('link', { name: 'Research this company' })).toHaveAttribute(
        'href',
        `/research?company=Northwind&city=Melbourne&website=northwind.com.au&hubspot_id=${KEY}`,
      )
      expect(line).not.toHaveTextContent('Research: ')
    })

    it('shows nothing of Research to someone without its tick, and asks nothing', async () => {
      width()
      const requests = stubBackend()
      renderCompanyPage(signedInAs('staff', WITHOUT_RESEARCH))
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })
      await screen.findByRole('heading', { name: 'About' })

      expect(document.querySelector('[data-slot=research-link]')).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })

  describe('the call prep panel', () => {
    it('shows a fresh report under the quick look, and the script cites its facts as R1', async () => {
      width()
      stubBackend()
      renderPrep()
      const panel = await screen.findByRole('dialog', { name: 'Sam Sample' })

      const line = await researchLine(panel)
      expect(line).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(line).getByRole('link', { name: 'Open the research report' })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      // The line sits right under the quick look's facts.
      const look = within(panel).getByRole('region', { name: 'Quick look' })
      expect(look.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      // Call prep's own script, citing the report: its plain source line (PLAN-V32 T1-3), and the
      // Research tab's icon.
      const opener = await within(panel).findByText('Hi Sam, I hear Northwind is hiring 40 people.')
      const row = opener.closest('li') ?? opener.parentElement
      expect(row).not.toBeNull()
      expect(
        within(row as HTMLElement).getByRole('button', {
          name: /^Source: Research report, 12 Oct( 2026)?$/,
        }),
      ).toBeInTheDocument()
      expect(factIdsShown(panel)).toEqual([])
      expect(panel.querySelector('.lucide-telescope')).not.toBeNull()
      // A prep written with the report says nothing of being older.
      expect(within(panel).queryByText(/Written before the research report/)).toBeNull()
    })

    it('says a prep was written before the report, with Research again, and makes none by itself', async () => {
      width()
      const requests = stubBackend({ prep: prep({ report_used: false, sources: [] }) })
      renderPrep()
      const panel = await screen.findByRole('dialog', { name: 'Sam Sample' })

      expect(
        await within(panel).findByText(
          'Written before the research report. Research again to use it.',
        ),
      ).toBeInTheDocument()
      expect(within(panel).getByRole('button', { name: 'Research again' })).toBeEnabled()
      // One prep was asked for as the panel opened, never a second (a refresh) by itself.
      const posts = requests.filter((request) => request === `POST ${API}/preps`)
      expect(posts).toHaveLength(1)
    })

    it('shows someone without the Research tick no report line and no R facts', async () => {
      width()
      // The server leaves the report out for them: no R facts, no report id, a prep without it.
      const requests = stubBackend({
        facts: facts({ facts: [], report_id: null }),
        prep: prep({
          report_used: false,
          sources: [
            {
              id: 'F1',
              kind: 'hubspot',
              label: 'HubSpot: Melbourne office',
              url: null,
              date: null,
            },
          ],
          script: {
            ...prep().script!,
            opener: [{ text: 'Hi Sam, how is the Melbourne office?', sources: ['F1'] }],
          },
        }),
      })
      renderPrep(signedInAs('staff', WITHOUT_RESEARCH))
      const panel = await screen.findByRole('dialog', { name: 'Sam Sample' })
      await within(panel).findByText('Hi Sam, how is the Melbourne office?')

      expect(panel.querySelector('[data-slot=research-link]')).toBeNull()
      expect(within(panel).queryByText(/^R\d+$/)).toBeNull()
      expect(within(panel).queryByText(/Written before the research report/)).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })

  describe('the lead card', () => {
    it('links its HubSpot and research tab to the report made from it', async () => {
      width()
      const requests = stubBackend()
      const { user } = renderLead()
      await user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const findings = screen.getByRole('tabpanel', { name: 'HubSpot and research' })

      const line = await researchLine(findings)
      expect(line).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(line).getByRole('link', { name: 'Open the research report' })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      expect(researchAsks(requests)).toEqual([
        `GET ${API}/research/reports?lead_id=${LEAD_ID}&limit=1`,
      ])
    })

    it('shows no link when the card has no report, and none without the Research tick', async () => {
      width()
      stubBackend({ reports: reportPage([]) })
      const first = renderLead()
      await first.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      await screen.findByText(/A summary of each page/)
      expect(document.querySelector('[data-slot=research-link]')).toBeNull()
      first.unmount()

      const requests = stubBackend()
      const second = renderLead(signedInAs('staff', ['lead_finder.results']))
      await second.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      await screen.findByText(/A summary of each page/)
      expect(document.querySelector('[data-slot=research-link]')).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })
})
