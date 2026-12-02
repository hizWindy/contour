/**
 * The lead card's Growth part (PLAN-V30 T1-1): in the Overview, after Size, for a company with
 * growth numbers, one without, and one whose read failed. Made-up names only, like the e2e fake
 * backend's Sample Scaling, Sample Steady and Sample Unread.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { GrowthFacts } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { makeLead } from '../test-lead'
import { OverviewTab } from './tab-overview'

const GROWTH: GrowthFacts = {
  source: 'core_signal',
  source_name: 'Core Signal',
  read_at: '2026-11-27T01:00:00Z',
  read_on: '2026-11-27',
  headcount_now: 270,
  headcount_12m_ago: 240,
  headcount_change_12m: 12.5,
  headcount_au: 235,
  headcount_au_12m_ago: 190,
  au_scope: 'australia',
  headcount_line: [
    { month: '2026-09-01', count: 262 },
    { month: '2026-10-01', count: 267 },
    { month: '2026-11-01', count: 270 },
  ],
  open_jobs: 16,
  open_jobs_trend: 'up',
  open_jobs_line: [],
  words: '270 staff, up 12% in 12 months (Core Signal, 27 Nov)',
  added_sign: 'fast_growth',
  company: 'Sample Scaling Pty Ltd',
  url: 'https://coresignal.com/',
  website: 'samplescaling.example.com',
}

function growthSection(): HTMLElement {
  const title = screen.getByText('Growth', { selector: '[data-slot=card-title]' })
  const card = title.closest<HTMLElement>('[data-slot=card]')
  if (!card) throw new Error('No Growth card')
  return card
}

describe("the lead card's Growth part", () => {
  it('shows the numbers, the line and Australia against 12 months ago, right after Size', () => {
    renderWithProviders(
      <OverviewTab lead={makeLead({ company: 'Sample Scaling Pty Ltd', growth: GROWTH })} />,
    )
    const titles = screen
      .getAllByText(/./, { selector: '[data-slot=card-title]' })
      .map((title) => title.textContent)
    expect(titles.indexOf('Growth')).toBe(titles.indexOf('Size') + 1)
    const growth = within(growthSection())
    expect(
      growth.getByText('270 staff, up 12% in 12 months (Core Signal, 27 Nov)'),
    ).toBeInTheDocument()
    expect(
      growth.getByRole('group', { name: /^Headcount each month, Sep 2026 to Nov 2026/ }),
    ).toBeInTheDocument()
    expect(growth.getByText('16, up on 3 months ago')).toBeInTheDocument()
    expect(growth.getByText('235 staff, up from 190 in 12 months')).toBeInTheDocument()
    // Core Signal has no page for each company: the line names it, and there is no link.
    expect(growth.queryByRole('link')).toBeNull()
  })

  it('says calmly when Core Signal has no numbers for the company', () => {
    renderWithProviders(
      <OverviewTab
        lead={makeLead({ company: 'Sample Steady Pty Ltd', growth: null, growth_problem: null })}
      />,
    )
    expect(
      within(growthSection()).getByText('No growth numbers from Core Signal for this company.'),
    ).toBeInTheDocument()
  })

  it('says why the read gave none', () => {
    renderWithProviders(
      <OverviewTab
        lead={makeLead({
          company: 'Sample Unread Pty Ltd',
          growth: null,
          growth_problem: "Core Signal took too long. It didn't answer in time.",
        })}
      />,
    )
    expect(growthSection()).toHaveTextContent(
      "No growth numbers from Core Signal. Core Signal took too long. It didn't answer in time.",
    )
    expect(growthSection().querySelector('svg.lucide-circle-alert')).not.toBeNull()
  })

  it('says calmly why a HubSpot company has none: it waits for Levi’s OK, so no icon', () => {
    const why =
      "The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK."
    // `growth_state` is the API's since PLAN-V30's polish: added here as the server sends it.
    const lead = {
      ...makeLead({ company: 'Sample Held Pty Ltd', growth: null, growth_problem: why }),
      growth_state: 'none' as const,
    }
    renderWithProviders(<OverviewTab lead={lead} />)
    const growth = within(growthSection())
    const line = growth.getByText(/^No growth numbers from Core Signal for this company\./)
    expect(line).toHaveTextContent(`No growth numbers from Core Signal for this company. ${why}`)
    expect(line).toHaveClass('text-muted-foreground')
    // No warning icon: a failed read has one, a hold has nothing to fix.
    expect(growthSection().querySelector('svg.lucide-circle-alert')).toBeNull()
  })

  it('has no Growth part on a card made before PLAN-V30, which has neither field', () => {
    renderWithProviders(<OverviewTab lead={makeLead()} />)
    expect(screen.queryByText('Growth', { selector: '[data-slot=card-title]' })).toBeNull()
  })
})
