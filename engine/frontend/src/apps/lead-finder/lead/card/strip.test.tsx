/**
 * The strip of five key numbers (PLAN-V34 T4-2, choice 25), with the made-up lead that fills every
 * field (`../full-lead.ts`): Northwind Advisory in Perth, B · 67.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { fullLead } from '../full-lead'
import { fact } from '../test-lead'
import { Strip } from './strip'
import { officeSize } from './top-words'

function tile(slot: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)
  if (!found) throw new Error(`no ${slot}`)
  return found
}

/** A lead with nothing known for the four tiles after the score. */
function emptyLead(): LeadDetail {
  const lead = fullLead()
  return {
    ...lead,
    facts: {
      ...lead.facts,
      city: fact(null),
      staff_in_city: fact(null),
      staff_projected: fact(null),
      office_m2: fact(null),
      decision_makers: [],
    },
    fact_sources: [],
    headcount: null,
    space: null,
    office: null,
    office_m2: null,
    office_m2_estimated: false,
    signalhire_people: [],
    signalhire_movers: [],
    coresignal_company: null,
    people: [],
    contact_role: null,
    growth: null,
    growth_problem: null,
    growth_state: 'none',
  }
}

describe('the strip (PLAN-V34 T4-2)', () => {
  it('shows the five tiles for the made-up lead', async () => {
    const onOpenWho = vi.fn()
    const { user } = renderWithProviders(<Strip lead={fullLead()} onOpenWho={onOpenWho} />)
    const strip = screen.getByRole('region', { name: 'Key numbers' })
    expect(
      within(strip)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Score', 'Staff in Perth', 'Growth in 12 months', 'Office', 'Talk to first'])

    const score = tile('strip-score')
    expect(within(tile('tier-headline')).getByText('B')).toBeVisible()
    expect(within(tile('tier-headline')).getByText('67')).toBeVisible()
    expect(tile('tier-headline')).toHaveTextContent(/Tier B.*score 67.*Medium confidence/)
    expect(within(score).getByText('Nurture')).toBeInTheDocument()
    expect(
      within(score).getByText('It was 77, Tier A, before the dampener took off 10.'),
    ).toBeInTheDocument()
    expect(within(score).getByText('New: the first research of this company.')).toBeInTheDocument()
    expect(within(score).getByText(/so most key facts are checked\.$/)).toBeInTheDocument()

    const staff = tile('strip-staff')
    expect(within(staff).getByText('45')).toBeInTheDocument()
    expect(within(staff).getByText('From Signal Hire')).toBeInTheDocument()
    expect(within(staff).getByText('About 74 in 2 years')).toBeInTheDocument()

    const growth = tile('strip-growth')
    expect(within(growth).getByText('+36%')).toBeInTheDocument()
    expect(growth.querySelector('[data-slot="growth-sparkline"]')).not.toBeNull()
    expect(within(growth).getByText('94 to 128 · Core Signal')).toBeInTheDocument()

    const office = tile('strip-office')
    expect(within(office).getByText('520 m²')).toBeInTheDocument()
    expect(within(office).getByText('Confirmed, from Property Daily')).toBeInTheDocument()
    expect(within(office).getByText('About 740 m² needed in 2 years')).toBeInTheDocument()

    const talk = tile('strip-talk')
    expect(within(talk).getByText('Jo Sample')).toBeInTheDocument()
    expect(within(talk).getByText('Head of Operations')).toBeInTheDocument()
    expect(within(talk).getByText('Role to ask for: Head of Property')).toBeInTheDocument()
    await user.click(within(talk).getByRole('button', { name: '4 people to call →' }))
    expect(onOpenWho).toHaveBeenCalledOnce()
  })

  it('says "Not known yet" for each missing value', () => {
    renderWithProviders(<Strip lead={emptyLead()} onOpenWho={vi.fn()} />)
    for (const slot of ['strip-staff', 'strip-growth', 'strip-office', 'strip-talk']) {
      expect(within(tile(slot)).getByText('Not known yet')).toBeInTheDocument()
    }
    expect(within(tile('strip-staff')).getByText('Staff in the city')).toBeInTheDocument()
    expect(within(tile('strip-staff')).queryByText(/in 2 years/)).toBeNull()
    expect(
      within(tile('strip-growth')).getByText('No numbers from Core Signal.'),
    ).toBeInTheDocument()
    expect(within(tile('strip-office')).queryByText(/needed/)).toBeNull()
    // With no people, the link still opens Who to call, for the roles to ask for.
    expect(within(tile('strip-talk')).getByRole('button', { name: 'Who to call →' })).toBeVisible()
  })

  it('says Check, with the other count, only when the sources disagree', () => {
    const { unmount } = renderWithProviders(<Strip lead={fullLead()} />)
    const check = tile('strip-check')
    expect(check).toHaveTextContent('Check. Claude says about 60.')
    expect(tile('strip-staff')).toContainElement(check)
    unmount()

    const lead = fullLead()
    renderWithProviders(
      <Strip
        lead={{
          ...lead,
          fact_sources: lead.fact_sources.map((entry) => ({ ...entry, conflict: null })),
        }}
      />,
    )
    expect(document.querySelector('[data-slot="strip-check"]')).toBeNull()
  })

  it('draws the tier lines from the rules, never from numbers typed in', () => {
    const { unmount } = renderWithProviders(
      <Strip lead={fullLead({ tiers: { a: 80, b: 60, c: 30 } })} />,
    )
    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="tier-line"]'))
    expect(lines.map((line) => [line.dataset.tier, line.style.left])).toEqual([
      ['c', 'calc(30% - 1px)'],
      ['b', 'calc(60% - 1px)'],
      ['a', 'calc(80% - 1px)'],
    ])
    const score = tile('strip-score')
    expect(within(score).getByText('Tier C from 30, B from 60, A from 80.')).toHaveClass('sr-only')
    // 77 is a B under these rules.
    expect(
      within(score).getByText('It was 77, Tier B, before the dampener took off 10.'),
    ).toBeInTheDocument()
    expect(tile('score-done').style.width).toBe('67%')
    expect(tile('score-dampened').style).toMatchObject({ left: '67%', width: '10%' })
    unmount()

    // A card from a server before the tiers: no lines, and the words without the tier.
    renderWithProviders(<Strip lead={fullLead({ tiers: undefined })} />)
    expect(document.querySelector('[data-slot="tier-line"]')).toBeNull()
    expect(screen.getByText('It was 77 before the dampener took off 10.')).toBeInTheDocument()
  })

  it('shows no score while the lead is excluded', () => {
    const lead = fullLead()
    renderWithProviders(
      <Strip
        lead={{
          ...lead,
          excluded: lead.excluded
            ? { ...lead.excluded, overridden_by: null, overridden_at: null }
            : null,
        }}
      />,
    )
    const score = tile('strip-score')
    expect(within(score).getByText('Not scored')).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tier-headline"]')).toBeNull()
    expect(document.querySelector('[data-slot="score-bar"]')).toBeNull()
    expect(within(score).queryByText('67')).toBeNull()
  })

  it("shows one office size, in choice 25's order", () => {
    const lead = fullLead()
    // The current office's own area first, from its tool.
    expect(officeSize(lead)).toEqual({ m2: 520, estimated: false, source: 'Property Daily' })
    // Then the size the rules used.
    const noArea = { ...lead, office: lead.office ? { ...lead.office, area_m2: null } : null }
    expect(officeSize(noArea)).toEqual({ m2: 550, estimated: true, source: 'Claude' })
    // Then the research's own number.
    expect(officeSize({ ...noArea, office_m2: null })).toEqual({
      m2: 550,
      estimated: true,
      source: 'Claude',
    })
    expect(
      officeSize({
        ...noArea,
        office_m2: 450,
        facts: { ...lead.facts, office_m2: fact(null) },
      }),
    ).toEqual({ m2: 450, estimated: true, source: 'the staff number' })
    expect(
      officeSize({ ...noArea, office_m2: null, facts: { ...lead.facts, office_m2: fact(null) } }),
    ).toBeNull()

    // The tile says one size now, "about" when it is an estimate (DESIGN.md), and the size needed
    // in 2 years.
    renderWithProviders(<Strip lead={noArea} />)
    const office = tile('strip-office')
    expect(office.textContent?.match(/(about )?\d[\d,]* m²/g)).toEqual(['about 550 m²', '740 m²'])
    expect(within(office).getByText('about 550 m²')).toBeInTheDocument()
    expect(within(office).getByText('Estimated, from Claude')).toBeInTheDocument()
  })
})
