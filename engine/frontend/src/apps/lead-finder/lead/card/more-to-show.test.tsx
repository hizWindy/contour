/**
 * Part 6's "More to show" on the lead card (PLAN-V34 T6-3, choices 40 to 43): who runs their
 * tender on Who to call; when to call on Why call now; what to pitch on Size and office, with
 * Contour's most alike job and a link to the look-alikes; and can they pay on Facts. Each new fact
 * shows with its day, how sure it is and its page; "Not known yet" when no note says; and nothing
 * on a card researched before the question was asked.
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import LeadPage from '../index'
import { fact, FULL_RECORD, LEAD_ID, makeLead, WHY_NOW } from '../test-lead'

const NO_PROFILE = { basis: 'none', note: 'No profile yet.', deals: [], leads: [] }

/** Two clients with deals that read alike, the most alike first, as the backend sends them. */
const ALIKE = {
  basis: 'profile',
  note: null,
  deals: [
    {
      hubspot_id: '501',
      name: 'Northwind Partners',
      city: 'Perth',
      industry: 'Professional services',
      deal_names: ['Level 9 fitout', 'Level 3 refresh'],
      deal_status: 'closedwon',
      similarity: 0.82,
    },
    {
      hubspot_id: '502',
      name: 'Harbour Group',
      city: 'Sydney',
      industry: null,
      deal_names: [],
      deal_status: null,
      similarity: 0.71,
    },
  ],
  leads: [],
}

/** Opens the lead's page on `tab`, with the look-alikes `similar`. */
function renderCard(
  lead: LeadDetail,
  { similar, tab = 'size' }: { similar?: unknown; tab?: string } = {},
) {
  mockApi({
    [`/api/v1/lead-finder/leads/${LEAD_ID}`]: lead,
    [`/api/v1/lead-finder/leads/${LEAD_ID}/similar`]: similar ?? NO_PROFILE,
    '/api/v1/lead-finder/rules': {
      version: 'r1',
      criteria: { triggers: { consultant_window_months: 18 }, boosters: [] },
      watchlist: { tbc: [] },
    },
  })
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadPage />} />
    </Routes>,
    { route: `/leads/${LEAD_ID}?tab=${tab}` },
  )
}

/** The test lead with `facts` changed, and the lead's other `changes`. */
function withFacts(
  facts: Partial<LeadDetail['facts']>,
  changes: Partial<LeadDetail> = {},
): LeadDetail {
  const lead = makeLead(changes)
  return { ...lead, facts: { ...lead.facts, ...facts } }
}

/** The row named `name` in `table`. */
function row(table: HTMLElement, name: string): HTMLElement {
  return within(table).getByRole('rowheader', { name }).closest('tr') as HTMLElement
}

async function pitchTable(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'What to pitch to Acme Software, with sources' })
}

describe('What to pitch, on Size and office (PLAN-V34 T6-3)', () => {
  it('says the last fitout and how long ago, the space it will need, and the worth, once', async () => {
    const base = makeLead()
    renderCard(
      makeLead({
        facts: {
          ...base.facts,
          last_fitout: fact('2019-08'),
          size_needed_m2: fact(1500, 'estimated'),
          growth_by: fact('2027-06', 'estimated'),
        },
      }),
    )
    const pitch = await pitchTable()
    expect(row(pitch, 'Last move or fitout')).toHaveTextContent(
      /^Last move or fitoutAugust 2019, \d+ years agoConfirmedClaudeafr\.com/,
    )
    expect(row(pitch, 'Space it says it needs')).toHaveTextContent(
      /^Space it says it needsAbout 1,500 m² by 2027-06EstimatedClaude/,
    )
    // With no Why now, the fitout's worth from the score's size.
    expect(row(pitch, 'Fitout worth')).toHaveTextContent(
      'About A$3,750,000, at the minimum rate per m²',
    )
    // Said once: the Office section keeps the bars and the move-in, and nothing of these.
    const panel = screen.getByRole('tabpanel', { name: 'Size and office' })
    const office = within(panel).getByRole('table', {
      name: 'The office of Acme Software, with sources',
    })
    expect(within(office).queryByRole('rowheader', { name: 'Last move or fitout' })).toBeNull()
    expect(within(panel).getAllByText(/August 2019/)).toHaveLength(1)
    expect(within(panel).getAllByText(/3,750,000/)).toHaveLength(1)
  })

  it("gives Why now's size and worth, and says what isn't known yet", async () => {
    renderCard(makeLead({ why_now: WHY_NOW }))
    const pitch = await pitchTable()
    expect(row(pitch, 'Size and worth')).toHaveTextContent(
      /^Size and worthAbout 1,200 m², about \$1\.8M fitout/,
    )
    expect(within(pitch).queryByRole('rowheader', { name: 'Fitout worth' })).toBeNull()
    expect(row(pitch, 'Last move or fitout')).toHaveTextContent(
      /^Last move or fitoutNot known yet$/,
    )
    expect(row(pitch, 'Space it says it needs')).toHaveTextContent(
      /^Space it says it needsNot known yet$/,
    )
  })

  it("names Contour's most alike job, and Look-alikes → opens them", async () => {
    const { user } = renderCard(makeLead(), { similar: ALIKE })
    await pitchTable()
    expect(await screen.findByText('Like Northwind Partners (Level 9 fitout)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Look-alikes →' }))
    const tab = screen.getByRole('tab', { name: 'HubSpot and research' })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(tab).toHaveFocus()
    const panel = screen.getByRole('tabpanel', { name: 'HubSpot and research' })
    expect(within(panel).getByRole('list', { name: 'Similar clients' })).toHaveTextContent(
      'Northwind Partners',
    )
  })

  it('says so when no Contour job reads alike yet', async () => {
    renderCard(makeLead())
    await pitchTable()
    expect(await screen.findByText('No Contour job reads alike yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Look-alikes →' })).toBeInTheDocument()
  })
})

describe('the building and its green rating, in What to pitch (PLAN-V34 T6-3)', () => {
  it('names the building and floors, and the green rating, each with how sure and its page', async () => {
    renderCard(
      withFacts({
        building: fact('Levels 9 and 10, Sample House'),
        green: fact('5.5 star NABERS Energy', 'estimated'),
      }),
    )
    const pitch = await pitchTable()
    expect(row(pitch, 'Building')).toHaveTextContent(
      /^BuildingLevels 9 and 10, Sample HouseConfirmedClaudeafr\.com/,
    )
    expect(row(pitch, 'Green rating or goal')).toHaveTextContent(
      /^Green rating or goal5\.5 star NABERS EnergyEstimatedClaudeafr\.com/,
    )
  })

  it('says Not known yet, and leaves the building to the property record when it names one', async () => {
    renderCard(withFacts({ building: fact(null), green: fact(null) }, FULL_RECORD))
    const pitch = await pitchTable()
    // The property record below names Level 12, Acme Tower: said once, there.
    expect(within(pitch).queryByRole('rowheader', { name: 'Building' })).toBeNull()
    expect(row(pitch, 'Green rating or goal')).toHaveTextContent(
      /^Green rating or goalNot known yet$/,
    )
  })

  it('says the building is not known yet when nothing names it', async () => {
    renderCard(withFacts({ building: fact(null) }))
    expect(row(await pitchTable(), 'Building')).toHaveTextContent(/^BuildingNot known yet$/)
  })

  it('has neither line on a card researched before the questions', async () => {
    renderCard(makeLead())
    const pitch = await pitchTable()
    expect(within(pitch).queryByRole('rowheader', { name: 'Building' })).toBeNull()
    expect(within(pitch).queryByRole('rowheader', { name: 'Green rating or goal' })).toBeNull()
  })
})

describe('Who runs their tender, on Who to call (PLAN-V34 T6-3)', () => {
  it('names the firm and its role, with its day, how sure and its page', async () => {
    renderCard(withFacts({ tender_firm: fact('Sample Advisory (tenant advisor)') }), {
      tab: 'who',
    })
    const panel = await screen.findByRole('tabpanel', { name: 'Who to call' })
    const firm = within(panel).getByText('Sample Advisory (tenant advisor)')
    expect(firm.parentElement).toHaveTextContent(
      /^Who runs their tenderSample Advisory \(tenant advisor\)1 Oct 2026Confirmedafr\.com/,
    )
  })

  it('says Not known yet when no note names one', async () => {
    renderCard(withFacts({ tender_firm: fact(null) }), { tab: 'who' })
    const panel = await screen.findByRole('tabpanel', { name: 'Who to call' })
    expect(within(panel).getByText('Who runs their tender').parentElement).toHaveTextContent(
      /^Who runs their tenderNot known yet$/,
    )
  })

  it('has no part on a card researched before the question', async () => {
    renderCard(makeLead(), { tab: 'who' })
    const panel = await screen.findByRole('tabpanel', { name: 'Who to call' })
    expect(within(panel).queryByText('Who runs their tender')).toBeNull()
  })
})

/** The test lead's sign, as a return-to-office rule. */
function returnToOffice(): LeadDetail['triggers'][number] {
  const [sign] = makeLead().triggers
  return {
    ...sign,
    trigger: {
      ...sign.trigger,
      id: 'return_to_office',
      what_happened: 'Acme asks its staff to be in the office four days a week.',
    },
  }
}

describe('When to call, on Why call now (PLAN-V34 T6-3)', () => {
  it('shows the sublease with its page, and which signs say when, without repeating them', async () => {
    const lead = withFacts(
      { sublease: fact('Level 12, about 1,200 m²', 'estimated') },
      { triggers: [...makeLead().triggers, returnToOffice()] },
    )
    renderCard(lead, { tab: 'why' })
    const when = await screen.findByLabelText('When to call')
    expect(when).toHaveTextContent(
      /^Space for subleaseLevel 12, about 1,200 m²1 Oct 2026Estimatedafr\.com/,
    )
    expect(when).toHaveTextContent('Return-to-office ruleYes, a sign above')
    expect(when).toHaveTextContent(/Merger or takeoverNone found$/)
    // The rule itself is said once, as a sign.
    const panel = screen.getByRole('tabpanel', { name: 'Why call now' })
    expect(within(panel).getAllByText(/four days a week/)).toHaveLength(1)
  })

  it('says Not known yet for a sublease no note mentions', async () => {
    renderCard(withFacts({ sublease: fact(null) }), { tab: 'why' })
    expect(await screen.findByLabelText('When to call')).toHaveTextContent(
      /^Space for subleaseNot known yetReturn-to-office ruleNone found/,
    )
  })

  it('has no sublease line on a card researched before the question', async () => {
    renderCard(makeLead(), { tab: 'why' })
    const when = await screen.findByLabelText('When to call')
    expect(when).not.toHaveTextContent('Space for sublease')
    expect(when).toHaveTextContent(/^Return-to-office ruleNone found/)
  })
})

/** ASIC's published notices, searched for the company, as the backend's test has them. */
const ASIC = 'https://publishednotices.asic.gov.au/browsesearch-notices/?company=sample'

describe('Can they pay, on Facts (PLAN-V34 T6-3)', () => {
  /** The Can they pay card on Facts. */
  async function canTheyPay(): Promise<HTMLElement> {
    const panel = await screen.findByRole('tabpanel', { name: 'Facts' })
    return within(panel).getByText('Can they pay').closest('[data-slot="card"]') as HTMLElement
  }

  it("says no insolvency notice in 3 years, with ASIC's page", async () => {
    renderCard(
      withFacts({
        insolvency_notice: {
          value: false,
          label: 'confirmed',
          source_url: ASIC,
          source_date: '2026-12-01',
        },
      }),
      { tab: 'facts' },
    )
    const part = await canTheyPay()
    expect(part).toHaveTextContent(
      /^Can they payNo insolvency notice in 3 years · ASIC1 Dec 2026Confirmedpublishednotices\.asic\.gov\.au/,
    )
    expect(within(part).getByRole('link')).toHaveAttribute('href', ASIC)
  })

  it('says a notice was found, naming no source it is not', async () => {
    renderCard(withFacts({ insolvency_notice: fact(true) }), { tab: 'facts' })
    expect(await canTheyPay()).toHaveTextContent(
      /^Can they payAn insolvency or administration notice in the last 3 years1 Oct 2026Confirmedafr\.com/,
    )
  })

  it('says Not known yet when no note says', async () => {
    renderCard(withFacts({ insolvency_notice: fact(null) }), { tab: 'facts' })
    expect(await canTheyPay()).toHaveTextContent(/^Can they payInsolvency notices: Not known yet$/)
  })

  it('has no part on a card researched before the question', async () => {
    renderCard(makeLead(), { tab: 'facts' })
    const panel = await screen.findByRole('tabpanel', { name: 'Facts' })
    expect(within(panel).queryByText('Can they pay')).toBeNull()
  })
})
