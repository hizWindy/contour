import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { ProjectSection, RollingMoney } from '.'

/*
  Totals that roll (PLAN-V38 choice 36): an amount in A$, read as whole cents and never as a float,
  shows as the list writes money and rolls to its new value; a section's total is one.
*/

/** The unseen copy in each digit's column: the digits the eye sees, in order. */
function digits(): string[] {
  return [...document.querySelectorAll('[data-slot="rolling-digit"]')].map(
    (column) => column.firstElementChild?.textContent ?? '',
  )
}

describe('an amount that rolls', () => {
  it('shows A$ short, in table digits, and rolls to a new value', () => {
    const { rerender } = renderWithProviders(<RollingMoney value="4200000.00" />)
    expect(screen.getByText('A$4.2M')).toHaveClass('sr-only')
    expect(digits()).toEqual(['4', '2'])
    expect(document.querySelector('[data-slot="rolling-number"]')).toHaveClass('tabular-nums')

    rerender(<RollingMoney value="12645000.50" />)
    expect(screen.getByText('A$12.6M')).toHaveClass('sr-only')
    expect(digits()).toEqual(['1', '2', '6'])

    rerender(<RollingMoney value="400000" />)
    expect(screen.getByText('A$400K')).toBeInTheDocument()
  })

  it('keeps every cent of a big amount, and says "Not known" for one it can’t read', () => {
    const { rerender } = renderWithProviders(<RollingMoney value="987654321.99" />)
    expect(screen.getByText('A$988M')).toBeInTheDocument()
    rerender(<RollingMoney value="about two million" />)
    expect(screen.getByText('Not known')).toBeInTheDocument()
    expect(digits()).toEqual([])
  })

  it('is how a section shows its total', () => {
    renderWithProviders(
      <ProjectSection
        tone="next"
        title="To contract next quarter"
        count={2}
        total="5100000"
        open={false}
        onOpenChange={() => undefined}
      >
        {null}
      </ProjectSection>,
    )
    const head = screen.getByRole('button', { name: 'To contract next quarter 2 projects A$5.1M' })
    expect(head.querySelector('[data-slot="rolling-number"]')).not.toBeNull()
  })
})
