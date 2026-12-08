/**
 * Research's button on other pages (PLAN-V29 T3-4, choice 20; one clear button since PLAN-V36
 * T4-1, choice 15), against a fake server in the contract's shapes, at a laptop's width (1440px)
 * and a phone's (390px):
 *
 * - in the company view it sits at the top, by the company's name (the full page's header and the
 *   dialog's); in the call prep panel under the quick look; on the lead card's HubSpot and research
 *   tab;
 * - a fresh report: "Research: 3 days ago · Open", with "Research again" beside it (not in call
 *   prep, whose own "Research again" makes call prep again); else "Research this company", which
 *   fills the box in;
 * - a Viewer sees a report's Open only, and nothing to start;
 * - call prep's script cites the report's facts (R1 ...) like its other sources, with the Research
 *   tab's icon, and a prep written before the report says so, with Research again;
 * - someone without the Research tick sees no button and no R facts, and nothing is asked.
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
import type { CompanyDetail, LeadDetail, PrepFacts, PrepOut, PrepSource } from '@/api/types'
import { CompanyDialog } from '@/apps/companies/company-dialog'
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
const VIEWER: Feature[] = [...WITHOUT_RESEARCH, 'companies.research']
const AGAIN_HREF = `/research?company=Northwind&city=Melbourne&website=northwind.com.au&again=1`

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
  lead?: LeadDetail
}

/** The fake server. Returns every request it got, as "GET /path?query". */
function stubBackend({
  current = currentReport({ report: reportRow({ id: REPORT_ID }), fresh: true }),
  facts: pack = facts(),
  prep: made = prep(),
  reports = reportPage([reportRow({ id: REPORT_ID })]),
  lead = makeLead({ company: 'Northwind' }),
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
          return Response.json(lead)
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

function renderDialog(me: SignIn = { state: 'off' }) {
  return renderWithProviders(<CompanyDialog companyKey={KEY} onClose={() => undefined} />, {
    queryClient: withMe(me),
  })
}

/** Research's button (or a fresh report's two), once its answer is in. */
async function researchButton(scope: HTMLElement = document.body): Promise<HTMLElement> {
  return waitFor(() => {
    const row = scope.querySelector<HTMLElement>('[data-slot=research-button]')
    expect(row).not.toBeNull()
    expect(row?.querySelector('[data-slot=pending-text]')).toBeNull()
    return row as HTMLElement
  })
}

/** The fresh report's Open, by its whole name for a screen reader. */
const OPEN_NAME = /^Research: 3 days ago Open the research report$/

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  describe('the company page', () => {
    it('shows a fresh report at the top, by the name: Open, with Research again beside it', async () => {
      width()
      const requests = stubBackend()
      renderCompanyPage()
      const title = await screen.findByRole('heading', { level: 1, name: 'Northwind' })

      const row = await researchButton()
      expect(row).toHaveTextContent('Research: 3 days ago · Open')
      const open = within(row).getByRole('link', { name: OPEN_NAME })
      expect(open).toHaveAttribute('href', `/research/${REPORT_ID}`)
      // One button with an icon, not a link in a line of text.
      expect(open).toHaveAttribute('data-slot', 'button')
      expect(open.querySelector('.lucide-telescope')).not.toBeNull()
      expect(within(row).getByRole('link', { name: 'Research again' })).toHaveAttribute(
        'href',
        AGAIN_HREF,
      )
      // In the page's header, with the company's name, above the sections.
      const header = title.closest('header')
      expect(header).not.toBeNull()
      expect(header).toContainElement(row)
      expect(researchAsks(requests)).toEqual([`GET ${API}/research/current?hubspot_id=${KEY}`])
    })

    it('offers "Research this company" when there is no fresh report, with the box filled in', async () => {
      width()
      stubBackend({ current: currentReport({ report: reportRow({ fresh: false }), fresh: false }) })
      renderCompanyPage()
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })

      const row = await researchButton()
      const start = within(row).getByRole('link', { name: 'Research this company' })
      expect(start).toHaveAttribute(
        'href',
        `/research?company=Northwind&city=Melbourne&website=northwind.com.au&hubspot_id=${KEY}`,
      )
      expect(start).toHaveAttribute('data-slot', 'button')
      expect(row).not.toHaveTextContent('Research: ')
      expect(within(row).queryByRole('link', { name: 'Research again' })).toBeNull()
    })

    it('shows a Viewer the report to open, and nothing to start', async () => {
      width()
      stubBackend()
      const first = renderCompanyPage(signedInAs('viewer', VIEWER))
      const row = await researchButton()
      expect(within(row).getByRole('link', { name: OPEN_NAME })).toBeInTheDocument()
      expect(within(row).queryByRole('link', { name: 'Research again' })).toBeNull()
      first.unmount()

      // An older report still opens; with none, there is no button at all.
      stubBackend({ current: currentReport({ report: reportRow({ fresh: false }), fresh: false }) })
      const second = renderCompanyPage(signedInAs('viewer', VIEWER))
      const older = await researchButton()
      expect(within(older).getByRole('link', { name: OPEN_NAME })).toBeInTheDocument()
      expect(within(older).queryByRole('link', { name: 'Research this company' })).toBeNull()
      second.unmount()

      stubBackend({ current: currentReport({ report: null, fresh: false }) })
      renderCompanyPage(signedInAs('viewer', VIEWER))
      await screen.findByRole('heading', { name: 'About' })
      await waitFor(() => {
        expect(document.querySelector('[data-slot=pending-text]')).toBeNull()
      })
      expect(document.querySelector('[data-slot=research-button]')).toBeNull()
    })

    it('shows nothing of Research to someone without its tick, and asks nothing', async () => {
      width()
      const requests = stubBackend()
      renderCompanyPage(signedInAs('staff', WITHOUT_RESEARCH))
      await screen.findByRole('heading', { level: 1, name: 'Northwind' })
      await screen.findByRole('heading', { name: 'About' })

      expect(document.querySelector('[data-slot=research-button]')).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })

  describe('the company dialog', () => {
    it('shows the button at the top, by the name, and not again further down', async () => {
      width()
      stubBackend()
      renderDialog()
      const dialog = await screen.findByRole('dialog', { name: 'Northwind' })
      await within(dialog).findByRole('heading', { name: 'About' })

      const row = await researchButton(dialog)
      expect(within(row).getByRole('link', { name: OPEN_NAME })).toBeInTheDocument()
      expect(within(row).getByRole('link', { name: 'Research again' })).toBeInTheDocument()
      // In the dialog's header, with the name and the other buttons, before the sections.
      const title = within(dialog).getByRole('heading', { name: 'Northwind' })
      expect(title.parentElement?.parentElement).toContainElement(row)
      const about = within(dialog).getByRole('heading', { name: 'About' })
      expect(row.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(dialog.querySelectorAll('[data-slot=research-button]')).toHaveLength(1)
    })

    it('shows nothing of Research to someone without its tick', async () => {
      width()
      const requests = stubBackend()
      renderDialog(signedInAs('staff', WITHOUT_RESEARCH))
      const dialog = await screen.findByRole('dialog', { name: 'Northwind' })
      await within(dialog).findByRole('heading', { name: 'About' })

      expect(dialog.querySelector('[data-slot=research-button]')).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })

  describe('the call prep panel', () => {
    it('shows a fresh report under the quick look, and the script cites its facts as R1', async () => {
      width()
      stubBackend()
      renderPrep()
      const panel = await screen.findByRole('dialog', { name: 'Sam Sample' })

      const button = await researchButton(panel)
      expect(button).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(button).getByRole('link', { name: OPEN_NAME })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      // The panel's own "Research again" makes call prep again, so the button leaves out its own.
      expect(within(button).queryByRole('link', { name: 'Research again' })).toBeNull()
      // The button sits right under the quick look's facts.
      const look = within(panel).getByRole('region', { name: 'Quick look' })
      expect(look.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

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

      expect(panel.querySelector('[data-slot=research-button]')).toBeNull()
      expect(within(panel).queryByText(/^R\d+$/)).toBeNull()
      expect(within(panel).queryByText(/Written before the research report/)).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })

  describe('the lead card', () => {
    it('opens the report made from it while fresh, with Research again beside it', async () => {
      width()
      const requests = stubBackend()
      const { user } = renderLead()
      await user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const tab = screen.getByRole('tabpanel', { name: 'HubSpot and research' })

      const row = await researchButton(tab)
      expect(row).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(row).getByRole('link', { name: OPEN_NAME })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      expect(within(row).getByRole('link', { name: 'Research again' })).toHaveAttribute(
        'href',
        AGAIN_HREF,
      )
      expect(researchAsks(requests)).toEqual([
        `GET ${API}/research/reports?lead_id=${LEAD_ID}&limit=1`,
      ])
    })

    it('offers "Research this company" with the card\'s company when it has no fresh report', async () => {
      width()
      // Neither the card nor the company has a report (PLAN-V36 T4-4 asks for the company's).
      const none = currentReport()
      stubBackend({ reports: reportPage([]), current: none })
      const first = renderLead()
      await first.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const tab = screen.getByRole('tabpanel', { name: 'HubSpot and research' })
      const row = await researchButton(tab)
      expect(within(row).getByRole('link', { name: 'Research this company' })).toHaveAttribute(
        'href',
        '/research?company=Northwind&city=Melbourne&website=acme.com.au',
      )
      first.unmount()

      // One that didn't finish, or an older one, offers a new research too.
      stubBackend({
        reports: reportPage([reportRow({ status: 'failed', fresh: false })]),
        current: none,
      })
      const second = renderLead()
      await second.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const again = await researchButton(
        screen.getByRole('tabpanel', { name: 'HubSpot and research' }),
      )
      expect(within(again).getByRole('link', { name: 'Research this company' })).toBeInTheDocument()
      expect(again).not.toHaveTextContent('Research: ')
      second.unmount()

      // A card linked to a HubSpot company fills the box with that company, as its page does.
      const linked = makeLead({ company: 'Northwind' })
      linked.hubspot = { ...linked.hubspot, status: 'in_hubspot', hubspot_id: KEY }
      stubBackend({ reports: reportPage([]), lead: linked, current: none })
      const third = renderLead()
      await third.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const inHubSpot = await researchButton(
        screen.getByRole('tabpanel', { name: 'HubSpot and research' }),
      )
      expect(
        within(inHubSpot).getByRole('link', { name: 'Research this company' }),
      ).toHaveAttribute(
        'href',
        `/research?company=Northwind&city=Melbourne&website=acme.com.au&hubspot_id=${KEY}`,
      )
    })

    it("opens the company's fresh report when the card has none (PLAN-V36 T4-4)", async () => {
      width()
      // Made from the Research box: not from this card, but the same company.
      const requests = stubBackend({ reports: reportPage([]) })
      const first = renderLead()
      await first.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      const row = await researchButton(
        screen.getByRole('tabpanel', { name: 'HubSpot and research' }),
      )
      expect(row).toHaveTextContent('Research: 3 days ago · Open')
      expect(within(row).getByRole('link', { name: OPEN_NAME })).toHaveAttribute(
        'href',
        `/research/${REPORT_ID}`,
      )
      expect(within(row).getByRole('link', { name: 'Research again' })).toBeInTheDocument()
      expect(researchAsks(requests)).toEqual([
        `GET ${API}/research/reports?lead_id=${LEAD_ID}&limit=1`,
        `GET ${API}/research/current?name=Northwind&city=Melbourne&website=acme.com.au`,
      ])
      first.unmount()

      // A card linked to a HubSpot company asks by its HubSpot id, as the company page does.
      const linked = makeLead({ company: 'Northwind' })
      linked.hubspot = { ...linked.hubspot, status: 'in_hubspot', hubspot_id: KEY }
      const asked = stubBackend({ reports: reportPage([]), lead: linked })
      const second = renderLead()
      await second.user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      await researchButton(screen.getByRole('tabpanel', { name: 'HubSpot and research' }))
      expect(researchAsks(asked)).toContain(`GET ${API}/research/current?hubspot_id=${KEY}`)
    })

    it('shows no button without the Research tick, and asks nothing', async () => {
      width()
      const requests = stubBackend()
      const { user } = renderLead(signedInAs('staff', ['lead_finder.results']))
      await user.click(await screen.findByRole('tab', { name: 'HubSpot and research' }))
      await screen.findByText(/A summary of each page/)
      expect(document.querySelector('[data-slot=research-button]')).toBeNull()
      expect(researchAsks(requests)).toEqual([])
    })
  })
})
