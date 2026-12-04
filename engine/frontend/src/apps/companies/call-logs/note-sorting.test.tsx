/**
 * A call note Claude still sorts (PLAN-V31 T2-3): the shared "AI is working" piece on its card in
 * Call logs and in the Assistant's card, named by the note's company, with its two steps from the
 * server's `stage`. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { NoteSorting } from './note-sorting'
import { sortingName } from './words'

function stepStates(name: string): (string | undefined)[] {
  return within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.dataset.state)
}

describe('a note Claude sorts', () => {
  it('reads your note on its company, on the step the server says, with the usual time', () => {
    renderWithProviders(<NoteSorting company="Northwind" stage={1} usualSeconds={6} />)
    expect(screen.getByText('Reading your note on Northwind')).toBeInTheDocument()
    expect(stepStates('How reading your note on Northwind is going')).toEqual(['done', 'now'])
    expect(screen.getByText('Usually a few seconds.')).toBeInTheDocument()
    // Sorting takes seconds: it doesn't say you can leave, and it never says Loading.
    expect(screen.queryByText(/You can leave/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/loading/i)
    // The grey lines only show where the parts will be.
    expect(document.querySelector('[data-slot=note-sorting] [aria-hidden=true]')).not.toBeNull()
  })

  it('starts at reading the note before the server first answers', () => {
    renderWithProviders(<NoteSorting company="Northwind" />)
    expect(stepStates('How reading your note on Northwind is going')).toEqual(['now', 'waiting'])
  })

  it('reads "your note" when its company is not known yet', () => {
    renderWithProviders(<NoteSorting company={null} stage={0} />)
    expect(screen.getByText('Reading your note')).toBeInTheDocument()
  })
})

describe('the company a sorted note is on', () => {
  it("is the note's company, else the words heard, else the card's find, else none", () => {
    expect(sortingName({ company_name: 'Northwind', company_heard: 'North Wind' })).toBe(
      'Northwind',
    )
    expect(sortingName({ company_name: null, company_heard: ' North Wind ' })).toBe('"North Wind"')
    expect(sortingName(undefined, 'Sample Logistics Pty Ltd')).toBe('Sample Logistics Pty Ltd')
    expect(sortingName({ company_name: null, company_heard: null }, ' ')).toBeNull()
    expect(sortingName(undefined)).toBeNull()
  })
})
