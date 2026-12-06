/**
 * Part 6's "More to show" on the lead card (PLAN-V34 T6-3, choices 40 to 43): What to pitch on
 * Size and office, with Contour's most alike job and a link to the look-alikes.
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import LeadPage from '../index'
import { fact, LEAD_ID, makeLead, WHY_NOW } from '../test-lead'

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
