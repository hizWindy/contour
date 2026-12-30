/**
 * The Growth part on the company page and in call prep's quick look (PLAN-V30 T1-1): a company
 * with growth numbers, one without, and one whose read failed. Made-up names only, like the e2e
 * fake backend's Sample Freight Pty Ltd.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CompanyDetail, GrowthPart, PrepFacts } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { CompanyView } from './company-view'
import { QuickLook } from './quick-look'

const NUMBERS: GrowthPart = {
  state: 'numbers',
  problem: null,
  numbers: {
    source: 'core_signal',
    source_name: 'Core Signal',
    read_at: '2026-11-27T01:00:00Z',
    read_on: '2026-11-27',
    headcount_now: 240,
    headcount_12m_ago: 197,
    headcount_change_12m: 21.8,
    headcount_au: 180,
    au_scope: 'australia_new_zealand',
    headcount_line: [
      { month: '2026-08-01', count: 220 },
      { month: '2026-09-01', count: 228 },
      { month: '2026-10-01', count: 236 },
      { month: '2026-11-01', count: 240 },
    ],
    open_jobs: 9,
    open_jobs_trend: 'down',
    open_jobs_line: [],
    words: '240 staff, up 22% in 12 months (Core Signal, 27 Nov)',
  },
}
const NONE: GrowthPart = { state: 'none', numbers: null, problem: null }
/** A HubSpot company held back from Core Signal until Levi's OK: none on purpose, with why. */
const HELD: GrowthPart = {
  state: 'none',
  numbers: null,
  problem:
    "The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK.",
}
const FAILED: GrowthPart = {
  state: 'failed',
  numbers: null,
  problem:
    "Core Signal's record for samplefreight.example.com is Southwind Holdings, another company, so its numbers aren't shown.",
}

const OFFICE: CompanyDetail['offices'][number] = {
  label: 'Melbourne',
  city: 'Melbourne',
  street: '1 Sample Street',
  level: null,
  lease_end: null,
  moved_in: null,
  office_m2: null,
  linkedin_staff: null,
  quality: null,
}

function company(growth?: GrowthPart): CompanyDetail {
  return {
    key: '990000103',
    source: 'hubspot',
    name: 'Sample Freight Pty Ltd',
    domain: 'samplefreight.example.com',
    website: null,
    city: 'Melbourne',
    state: 'VIC',
    industry: 'Logistics',
    staff: 210,
    linkedin_staff: null,
    description: null,
    owner: 'Mia',
    lifecycle_stage: null,
    last_talk: null,
    last_talk_note: null,
    next_lease_end: null,
    deal: 'none',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [],
    calls: [],
    people_status: 'ready',
    lead: null,
    ...(growth ? { growth } : {}),
  }
}

function facts(growth?: GrowthPart): PrepFacts {
  return {
    company_key: '990000103',
    company_name: 'Sample Freight Pty Ltd',
    city: 'Melbourne',
    industry: 'Logistics',
    staff: 210,
    owner: 'Mia',
    deal: 'none',
    next_lease_end: null,
    last_talk: null,
    hubspot_url: null,
    person: null,
    phone: null,
    last_call: null,
    facts: [],
    people: [],
    people_status: 'ready',
    prep_enabled: true,
    names_ok: true,
    prep_cap_usd: '0.25',
    ...(growth ? { growth } : {}),
  }
}

describe('the company page’s Growth part', () => {
  it('shows the numbers with the facts, after About and Offices, with the line and the headcount in Australia and New Zealand', () => {
    mockApi({})
    renderWithProviders(
      <CompanyView company={{ ...company(NUMBERS), offices: [OFFICE] }} today="2026-12-02" />,
    )
    // The facts column (PLAN-V40 choice 20): About, Offices with each lease, then Growth.
    const facts = document.querySelector('[data-slot=company-facts]')
    const regions = [...(facts?.querySelectorAll('section') ?? [])].map((region) =>
      region.getAttribute('aria-labelledby'),
    )
    expect(regions).toEqual(['company-about', 'company-offices', 'company-growth'])
    expect(screen.getByText(/^Not on record yet:/)).not.toHaveTextContent('growth')
    const growth = within(screen.getByRole('region', { name: 'Growth' }))
    expect(
      growth.getByText('240 staff, up 22% in 12 months (Core Signal, 27 Nov)'),
    ).toBeInTheDocument()
    expect(
      growth.getByRole('group', { name: /^Headcount each month, Aug 2026 to Nov 2026/ }),
    ).toBeInTheDocument()
    expect(growth.getByText('In Australia and New Zealand')).toBeInTheDocument()
    expect(growth.getByText('9, down on 3 months ago')).toBeInTheDocument()
  })

  it('names growth in the one quiet line when there are none, with no part of its own (PLAN-V40 choice 22)', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company(NONE)} today="2026-12-02" />)
    expect(screen.queryByRole('region', { name: 'Growth' })).toBeNull()
    expect(screen.getByText(/^Not on record yet:/)).toHaveTextContent(/\bgrowth\b/)
  })

  it('says why the numbers are not shown', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company(FAILED)} today="2026-12-02" />)
    expect(screen.getByRole('region', { name: 'Growth' })).toHaveTextContent(
      `No growth numbers from Core Signal. ${FAILED.problem ?? ''}`,
    )
  })

  it('says calmly why there are none when the company is held back, with no icon', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company(HELD)} today="2026-12-02" />)
    const growth = within(screen.getByRole('region', { name: 'Growth' }))
    const line = growth.getByText(/^No growth numbers from Core Signal for this company\./)
    expect(line).toHaveTextContent(
      `No growth numbers from Core Signal for this company. ${HELD.problem ?? ''}`,
    )
    expect(line).toHaveClass('text-muted-foreground')
    expect(line.querySelector('svg')).toBeNull()
  })

  it('has no Growth part when the answer has none at all', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today="2026-12-02" />)
    expect(screen.queryByRole('region', { name: 'Growth' })).toBeNull()
    // Nothing is known about it, so the quiet line doesn't name it either.
    expect(screen.getByText(/^Not on record yet:/)).not.toHaveTextContent('growth')
  })
})

describe("call prep's quick look", () => {
  function terms(): (string | null)[] {
    return within(screen.getByRole('region', { name: 'Quick look' }))
      .getAllByRole('term')
      .map((term) => term.textContent)
  }

  it('ends with Growth: the line, the headcounts and job ads, and a small line chart', () => {
    const { container } = renderWithProviders(
      <QuickLook facts={facts(NUMBERS)} company={undefined} failed={false} today="2026-12-02" />,
    )
    expect(terms()).toEqual(['Owner', 'Deal', 'Staff', 'Next lease end', 'Next meeting', 'Growth'])
    const look = screen.getByRole('region', { name: 'Quick look' })
    expect(look).toHaveTextContent('240 staff, up 22% in 12 months (Core Signal, 27 Nov)')
    expect(look).toHaveTextContent(
      '197 staff 12 months ago · 180 staff in Australia and New Zealand · 9 job ads open, down on 3 months ago',
    )
    expect(container.querySelector('[data-slot=growth-sparkline]')).not.toBeNull()
  })

  it('says "No numbers from Core Signal" when there are none', () => {
    renderWithProviders(
      <QuickLook facts={facts(NONE)} company={undefined} failed={false} today="2026-12-02" />,
    )
    expect(terms().at(-1)).toBe('Growth')
    expect(screen.getByText('No numbers from Core Signal')).toBeInTheDocument()
  })

  it('says why when the read failed', () => {
    renderWithProviders(
      <QuickLook facts={facts(FAILED)} company={undefined} failed={false} today="2026-12-02" />,
    )
    expect(screen.getByText(/^No numbers from Core Signal\./)).toHaveTextContent(
      `No numbers from Core Signal. ${FAILED.problem ?? ''}`,
    )
  })

  it('says calmly why there are none when the company is held back, with no icon', () => {
    renderWithProviders(
      <QuickLook facts={facts(HELD)} company={undefined} failed={false} today="2026-12-02" />,
    )
    const line = screen.getByText(/^No numbers from Core Signal\./)
    expect(line).toHaveTextContent(`No numbers from Core Signal. ${HELD.problem ?? ''}`)
    expect(line).toHaveClass('text-muted-foreground')
    expect(line.parentElement?.querySelector('svg')).toBeNull()
  })

  it("reads the company's record when the facts have no Growth part", () => {
    renderWithProviders(
      <QuickLook facts={facts()} company={company(NUMBERS)} failed={false} today="2026-12-02" />,
    )
    expect(terms().at(-1)).toBe('Growth')
  })
})
