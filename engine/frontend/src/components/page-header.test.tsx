/**
 * The page header, shared by every page: a word longer than the line breaks, in the title and in
 * the line under it (PLAN-V40 T4-5). jsdom draws nothing, so this checks the rule is on both;
 * `scripts/company-page.js` checks in Chromium that a phone's page doesn't scroll sideways with a
 * 35-letter one-word company name. Made-up names only.
 */
import { screen } from '@testing-library/react'
import { CalendarDays } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { PageHeader } from './page-header'

describe('the page header', () => {
  it('breaks a long one-word title and place line, and leaves normal words to wrap as before', () => {
    renderWithProviders(
      <PageHeader
        title="sampleworkplacestrategygroup.com.au"
        description={`${'Samplelogisticsandsupplychain'.repeat(2)} · Perth`}
        actions={<button type="button">Prep a call</button>}
      />,
    )
    const title = screen.getByRole('heading', { level: 1 })
    expect(title).toHaveTextContent('sampleworkplacestrategygroup.com.au')
    // `break-words` (overflow-wrap: break-word) acts only on a word that can't fit a line alone.
    expect(title).toHaveClass('break-words', 'text-balance')
    expect(title).not.toHaveClass('break-all')
    expect(screen.getByText(/· Perth$/)).toHaveClass('break-words', 'text-pretty')
    // The title's box can shrink under its longest word, so the break has a width to act in.
    expect(title.parentElement).toHaveClass('min-w-0')
    expect(title.parentElement?.parentElement).toHaveClass('min-w-0')
  })

  it('keeps one h1, with its line and its actions', () => {
    renderWithProviders(
      <PageHeader
        title="Companies"
        description="Every company in HubSpot."
        actions={<button type="button">Prep a call</button>}
      />,
    )
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByText('Every company in HubSpot.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Prep a call' })).toBeInTheDocument()
  })

  it('a line the whole width of it comes last, in line with the title (PLAN-V41 T2-5)', () => {
    const { container } = renderWithProviders(
      <PageHeader
        title="Calendar"
        icon={CalendarDays}
        below={<a href="/calendar">5 client meetings this week</a>}
        actions={<button type="button">Book a meeting</button>}
      />,
    )
    const line = screen.getByRole('link', { name: '5 client meetings this week' }).parentElement
    // A row of its own, so the buttons stay beside the title however long it is.
    expect(line).toHaveClass('basis-full', 'sm:pl-13')
    expect(container.querySelector('header')?.lastElementChild).toBe(line)
  })
})
