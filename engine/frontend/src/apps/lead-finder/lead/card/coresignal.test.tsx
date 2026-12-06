/**
 * The lead card's Core Signal bits for PLAN-V30 T2-2 and T2-4: a sign from Core Signal names it as
 * its source, with no link (it has no page for each company); the "can pay" booster shows under
 * "In its favour"; and the shrinking dampener shows like the other dampeners. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { DAMPENERS, makeLead } from '../test-lead'
import { ScoreTab } from './tab-score'
import { WhyCallNowTab } from './tab-why'

const CORE_SIGNAL = 'https://coresignal.com/'

function sign(id: string, whatHappened: string, url: string): LeadDetail['triggers'][number] {
  return {
    trigger: {
      id,
      what_happened: whatHappened,
      date: '2026-06-15',
      source_url: url,
      label: 'confirmed',
    },
    group: 'main',
    source_kind: 'other_news',
    points: 18,
    group_points: 15,
    source_points: 0,
    timing_points: 3,
    from_search: false,
  }
}

const CAN_PAY = {
  id: 'can_pay',
  evidence: 'Raised money in June 2026 (Series B, AUD 12,500,000), by Core Signal.',
  source_url: CORE_SIGNAL,
}

function leadWith(changes: Partial<LeadDetail['facts']> = {}, more: Partial<LeadDetail> = {}) {
  const lead = makeLead({
    company: 'Sample Scaling Pty Ltd',
    triggers: [
      sign(
        'capital_raise',
        'Core Signal: raised money in June 2026 (Series B, AUD 12,500,000).',
        CORE_SIGNAL,
      ),
      sign('lease_ending', "Sample Scaling's lease ends in 2028.", 'https://example.com/lease'),
    ],
    ...more,
  })
  return { ...lead, facts: { ...lead.facts, ...changes } }
}

describe('a source with no page for each company', () => {
  it("says Core Signal's name for its home page, and links every other page", () => {
    renderWithProviders(
      <ul>
        <li data-testid="home">
          <SourceLink href={CORE_SIGNAL} />
        </li>
        <li data-testid="www">
          <SourceLink href="https://www.coresignal.com" />
        </li>
        <li data-testid="page">
          <SourceLink href="https://coresignal.com/company/123" />
        </li>
        <li data-testid="news">
          <SourceLink href="https://example.com/news" />
        </li>
      </ul>,
    )
    for (const id of ['home', 'www']) {
      const item = within(screen.getByTestId(id))
      expect(item.getByText('Core Signal')).toBeInTheDocument()
      expect(item.queryByRole('link')).toBeNull()
    }
    expect(within(screen.getByTestId('page')).getByRole('link')).toHaveAttribute(
      'href',
      'https://coresignal.com/company/123',
    )
    expect(within(screen.getByTestId('news')).getByRole('link')).toHaveAttribute(
      'href',
      'https://example.com/news',
    )
  })
})

describe("Why call now's Core Signal sign and boosters (the Signs tab until PLAN-V34 T4-4)", () => {
  it('names Core Signal as the source of its sign, with no link, and links the others', () => {
    mockApi({})
    renderWithProviders(<WhyCallNowTab lead={leadWith()} />)
    const list = within(screen.getByRole('list', { name: 'Signs of an office change' }))
    const raise = list
      .getByText('Core Signal: raised money in June 2026 (Series B, AUD 12,500,000).')
      .closest('li') as HTMLElement
    expect(within(raise).getByText('Core Signal')).toBeInTheDocument()
    expect(within(raise).queryByRole('link')).toBeNull()
    const lease = list
      .getByText("Sample Scaling's lease ends in 2028.")
      .closest('li') as HTMLElement
    expect(within(lease).getByRole('link')).toHaveAttribute('href', 'https://example.com/lease')
  })

  it('shows "can pay" under In its favour, in the rules\' words, with its source', async () => {
    mockApi({
      '/api/v1/lead-finder/rules': {
        criteria: {
          boosters: [{ id: 'can_pay', label: 'Profitable, growing or recently raised money' }],
          triggers: {},
        },
      },
    })
    renderWithProviders(<WhyCallNowTab lead={leadWith({ boosters: [CAN_PAY] })} />)
    const favour = within(screen.getByRole('list', { name: 'In its favour' }))
    expect(favour.getByText(CAN_PAY.evidence)).toBeInTheDocument()
    expect(
      await favour.findByText('Profitable, growing or recently raised money'),
    ).toBeInTheDocument()
    expect(favour.getByText('Core Signal')).toBeInTheDocument()
    expect(favour.queryByRole('link')).toBeNull()
  })

  it('names a booster plainly while the rules are still on their way, and links a web page', () => {
    mockApi({})
    renderWithProviders(
      <WhyCallNowTab
        lead={leadWith({
          boosters: [
            CAN_PAY,
            {
              id: 'no_rival_in_place',
              evidence: 'No fitout firm lists it in a case study.',
              source_url: 'https://example.com/case-studies',
            },
          ],
        })}
      />,
    )
    const favour = within(screen.getByRole('list', { name: 'In its favour' }))
    expect(favour.getByText('Can pay')).toBeInTheDocument()
    expect(favour.getByText('No rival in place')).toBeInTheDocument()
    expect(favour.getByRole('link')).toHaveAttribute('href', 'https://example.com/case-studies')
  })

  it('has no In its favour with no booster', () => {
    mockApi({})
    renderWithProviders(<WhyCallNowTab lead={leadWith({ boosters: [] })} />)
    expect(screen.queryByRole('list', { name: 'In its favour' })).toBeNull()
  })
})

describe('the shrinking dampener (PLAN-V30 T2-4), on Score and checks', () => {
  const SHRINKING = 'Headcount down 10% or more in 12 months'
  const shrinking = (
    changes: Partial<LeadDetail['dampeners'][number]>,
  ): LeadDetail['dampeners'][number] => ({
    id: 'shrinking',
    label: SHRINKING,
    state: 'found',
    strength: 'moderate',
    evidence: 'Core Signal: its headcount in Australia fell 12.5% in 12 months (240 to 210).',
    date: '2026-11-27',
    url: CORE_SIGNAL,
    can_reverse: null,
    ...changes,
  })

  it('shows like the other dampeners: its label, strength, evidence, day and source', () => {
    mockApi({})
    renderWithProviders(<ScoreTab lead={makeLead({ dampeners: [...DAMPENERS, shrinking({})] })} />)
    const found = within(screen.getByRole('list', { name: 'Dampeners found' }))
    const item = found.getByText(SHRINKING).closest('li') as HTMLElement
    expect(within(item).getByText('Moderate: takes off 10 points')).toBeInTheDocument()
    expect(
      within(item).getByText(
        'Core Signal: its headcount in Australia fell 12.5% in 12 months (240 to 210).',
      ),
    ).toBeInTheDocument()
    expect(within(item).getByText('27 Nov 2026')).toBeInTheDocument()
    expect(within(item).getByText('Core Signal')).toBeInTheDocument()
    expect(within(item).queryByRole('link')).toBeNull()
  })

  it('says when it takes nothing off, and lists it as not checked without the numbers', () => {
    mockApi({})
    const waived =
      'Takes nothing off: it is part of a consolidation that creates a move (A merger or takeover).'
    const { unmount } = renderWithProviders(
      <ScoreTab lead={makeLead({ dampeners: [shrinking({ waived })] })} />,
    )
    expect(screen.getByText(waived)).toBeInTheDocument()
    expect(screen.queryByText('Moderate: takes off 10 points')).toBeNull()
    unmount()
    renderWithProviders(
      <ScoreTab
        lead={makeLead({
          dampeners: [
            ...DAMPENERS,
            shrinking({
              state: 'not_checked',
              strength: null,
              evidence: null,
              date: null,
              url: null,
            }),
          ],
        })}
      />,
    )
    expect(
      screen.getByText(`Not checked: Procurement red flags; ${SHRINKING}.`),
    ).toBeInTheDocument()
  })
})
