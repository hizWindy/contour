import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { LeadDetail } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { fact, HOSTILE, makeLead, WHY_NOW } from '../test-lead'
import { SizeTab } from './tab-size'
import { WhyCallNowTab } from './tab-why'
import { WhoToCallTab } from './tab-who'
import { whyNotWritten } from './words'

function renderWhy(lead: LeadDetail) {
  return renderWithProviders(<WhyCallNowTab lead={lead} />)
}

function whyNowSection(): HTMLElement {
  const title = screen.getByText('Why now', { selector: '[data-slot="card-title"]' })
  const card = title.closest('[data-slot="card"]')
  expect(card).not.toBeNull()
  return card as HTMLElement
}

describe('Why now on the lead card (PLAN-V12 D1)', () => {
  it('comes first on Why call now, before the signs (PLAN-V34 T4-4)', () => {
    renderWhy(makeLead({ why_now: WHY_NOW }))
    const titles = [...document.querySelectorAll('[data-slot="card-title"]')].map(
      (title) => title.textContent,
    )
    expect(titles).toEqual(['Why now', 'Signs of an office change'])
  })

  it('shows the reason, the next step, When, Missing and how sure it is', () => {
    renderWhy(makeLead({ why_now: WHY_NOW }))
    const why = within(whyNowSection())
    expect(why.getByText('Medium confidence')).toBeInTheDocument()
    expect(why.getByText(WHY_NOW.reason)).toBeInTheDocument()
    expect(why.getByText(/^It will likely ask fitout firms/)).toBeInTheDocument()
    expect(why.getByText(WHY_NOW.when.text)).toBeInTheDocument()
    expect(why.getByText('No office size found; No decision maker named.')).toBeInTheDocument()
    expect(
      why.getByText(/^Written by AI on 10 Nov 2026, US\$0\.04\. Code wrote When and Missing/),
    ).toBeInTheDocument()
    expect(why.queryByText(/Thin lead/)).toBeNull()
    // Said once (PLAN-V34 choice 27): the size line is on Size and office, the questions on Who
    // to call, and the model in the score's small print.
    expect(why.queryByText(WHY_NOW.size.text)).toBeNull()
    expect(why.queryByText(/Who is leading the search/)).toBeNull()
    expect(why.queryByText(/claude-opus-5-5/)).toBeNull()
  })

  it('puts its size line on Size and office, an estimate with its working', () => {
    renderWithProviders(<SizeTab lead={makeLead({ why_now: WHY_NOW })} />)
    expect(screen.getByText(WHY_NOW.size.text)).toBeInTheDocument()
  })

  it('puts its questions on Who to call, under What to say', () => {
    renderWithProviders(<WhoToCallTab lead={makeLead({ why_now: WHY_NOW })} />)
    expect(screen.getByText('Questions to ask')).toBeInTheDocument()
    expect(screen.getByText('“Who is leading the search for the next office?”')).toBeInTheDocument()
  })

  it('keeps every text as text and links only to web pages', () => {
    const { container } = renderWhy(makeLead({ why_now: WHY_NOW }))
    const why = within(whyNowSection())
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('a[href^="javascript"]')).toBeNull()
    const links = why.getAllByRole('link')
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link).toHaveAttribute('href', 'https://www.afr.com/property/acme-moves')
    }
  })

  it('keeps a question as text on Who to call, never as a tag', () => {
    const { container } = renderWithProviders(
      <WhoToCallTab lead={makeLead({ why_now: WHY_NOW })} />,
    )
    expect(screen.getByText(`“${HOSTILE}”`)).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('says a low one is a thin lead, to check before calling', () => {
    renderWhy(makeLead({ why_now: { ...WHY_NOW, confidence: 'low' } }))
    const why = within(whyNowSection())
    expect(why.getByText('Low confidence')).toBeInTheDocument()
    expect(why.getByText('Thin lead:')).toBeInTheDocument()
    expect(why.getByText(/check the sources before you call/)).toBeInTheDocument()
  })

  it('lists what the check removed, and says when it removed the reason', () => {
    const dropped = 'Reason: removed "It moved in 2014.": 2014 isn\'t in the facts'
    renderWhy(makeLead({ why_now: { ...WHY_NOW, reason: '', dropped: [dropped] } }))
    const why = within(whyNowSection())
    expect(why.getByText(/The check removed Claude's reason/)).toBeInTheDocument()
    expect(why.getByText('Removed by the check:')).toBeInTheDocument()
    expect(why.getByText(dropped)).toBeInTheDocument()
  })

  it('replaces the office line, so the office is not shown twice', () => {
    const facts = { ...makeLead().facts, office_since: fact('2016') }
    renderWhy(makeLead({ facts, why_now: WHY_NOW }))
    expect(screen.queryByText('Office:')).toBeNull()
  })

  it('says why a lead has none, and keeps the office line then', () => {
    const facts = { ...makeLead().facts, office_since: fact('2016') }
    renderWhy(makeLead({ facts, why_now: null, why_now_skipped: 'switched_off' }))
    const why = within(whyNowSection())
    expect(
      why.getByText('Not written for this lead: Why now was switched off when it was researched.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Office:')).toBeInTheDocument()
    expect(screen.getByText(/^At this address since 2016/)).toBeInTheDocument()
  })

  it('has words for every reason, and for an older lead', () => {
    const reasons = ['switched_off', 'drop', 'no_facts', 'budget', 'failed'] as const
    for (const reason of reasons) {
      expect(whyNotWritten(makeLead({ why_now_skipped: reason }))).not.toBe('')
    }
    expect(whyNotWritten(makeLead({ why_now_skipped: 'drop' }))).toBe('it is marked Not now.')
    expect(whyNotWritten(makeLead())).toBe('it was researched before Why now existed.')
  })
})
