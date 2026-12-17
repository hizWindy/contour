/**
 * One project on the meeting screen, with Part 6's texts (PLAN-V38 T6-1 and T6-4): AI's win plan
 * beside the update, where the prototype puts it, with each line's source and the questions; news
 * that matters under the update; and, with neither, no gap and no empty box. Read-only: nothing
 * here links away from the shared screen. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { noWinPlan, projectNews, winPlan } from '../projects/fixtures'
import type { MeetingItem } from './api'
import { itemAt, MEETING_ON } from './fixtures'
import { ProjectCard } from './project'

function show(change: Partial<MeetingItem>) {
  const item = { ...itemAt(1), ...change }
  // No meeting before this one: "Since the last meeting" has its own tests.
  return renderWithProviders(
    <ProjectCard item={item} step={1} steps={19} today={MEETING_ON} sinceOn={null} />,
  )
}

/** The box under the facts: the update's side, and the win plan's when there is one. */
function under(): HTMLElement {
  const facts = document.querySelector('[data-slot="meeting-facts"]')
  const next = facts?.nextElementSibling
  if (!(next instanceof HTMLElement)) throw new Error('no part under the facts')
  return next
}

describe('a project on the meeting screen', () => {
  it("shows AI's win plan beside the update, each line with its source, and the questions", () => {
    show({ win_plan: winPlan(), news: projectNews(), in_the_news: true })
    const plan = screen.getByRole('region', { name: 'Win plan' })
    expect(plan.querySelector('[data-slot="ai-made"]')).toHaveTextContent(/^Written by AI$/)
    expect(
      within(plan)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Who decides', 'What to pitch', 'Main risk'])
    const lines = within(plan).getAllByRole('definition')
    expect(lines[0]).toHaveTextContent(
      'Their CFO signs off, then the board approves the budget in February.Source: Research report, 3 Dec',
    )
    expect(lines[1]).toHaveTextContent('Source: Call with their CFO on 2 Dec')
    expect(lines[2]).toHaveTextContent('Source: News: example.com, 14 Dec')
    expect(within(plan).getByRole('heading', { name: 'Ask in the meeting' })).toBeInTheDocument()
    expect(within(plan).getAllByRole('listitem')).toHaveLength(2)
    // Two columns from a wide box: the update on the left, the win plan on the right.
    expect(under().className).toContain('@3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]')
    expect(under().lastElementChild).toBe(plan)
  })

  it('shows news that matters under the update, with where it was said and no links', () => {
    show({ news: projectNews(), in_the_news: true })
    const news = screen.getByRole('region', { name: 'In the news' })
    expect(news.querySelector('h3 svg')).toHaveClass('lucide-newspaper')
    expect(news.querySelector('[data-slot="ai-made"]')).toHaveTextContent(/^Written by AI$/)
    const items = within(news).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Northwind Traders signed a lease for two floors in Docklands.Lease · 14 Dec·example.com',
      'Northwind Traders is hiring 40 people in Melbourne.Hiring · 9 Dec·news.example.org',
    ])
    expect(within(news).queryByRole('link')).toBeNull()
  })

  it('leaves no gap and no empty box with no win plan and no news', () => {
    show({ win_plan: null, news: null })
    expect(screen.queryByRole('region', { name: 'Win plan' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'In the news' })).toBeNull()
    expect(screen.queryByText(/win plan/i)).toBeNull()
    // The update's side takes the whole width.
    expect(under().className).not.toContain('grid-cols')
    expect(under().children).toHaveLength(1)
  })

  it('shows only a written win plan: any other state is the same as none', () => {
    show({ win_plan: noWinPlan('waiting') })
    expect(screen.queryByRole('region', { name: 'Win plan' })).toBeNull()
    expect(under().children).toHaveLength(1)
  })
})
