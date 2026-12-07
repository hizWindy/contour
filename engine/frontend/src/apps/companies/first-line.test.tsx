/**
 * "Today's first line" in call prep (PLAN-V35 T5-3), drawn on its own: nothing when the company
 * isn't one of today's first calls, AI's line with why and the house mark, and a call our own
 * rules picked, which has no line. The whole card, with its requests, is tried in
 * companies.test.tsx. Made-up names only.
 */
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TodaysFirstLine, type PrepFirstCall } from './first-line'

function call(change: Partial<PrepFirstCall> = {}): PrepFirstCall {
  return {
    first_line: 'Jo, I said I would come back on the fit-out quote, and I have it here.',
    why_now: 'The fit-out quote has waited since 2 Nov.',
    ai_written: true,
    ...change,
  }
}

describe("Today's first line", () => {
  it.each([
    ['null', null],
    ['not sent', undefined],
    ['empty words', call({ first_line: '  ', why_now: ' ' })],
  ])('draws nothing at all when there is none (%s)', (_name, value) => {
    const { container } = render(<TodaysFirstLine call={value} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says the line as a quote, why today, and that AI wrote it', () => {
    render(<TodaysFirstLine call={call()} />)
    const part = screen.getByRole('region', { name: "Today's first line" })
    const quote = part.querySelector('blockquote')
    expect(quote).toHaveTextContent(
      'Jo, I said I would come back on the fit-out quote, and I have it here.',
    )
    expect(quote).toHaveClass('font-serif')
    expect(part).toHaveTextContent('Why today: The fit-out quote has waited since 2 Nov.')
    expect(within(part).getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
  })

  it('a call our own rules picked has no line and no AI mark: only why', () => {
    render(
      <TodaysFirstLine
        call={call({
          first_line: null,
          why_now: 'A task is late: it was due 2 Nov.',
          ai_written: false,
        })}
      />,
    )
    expect(screen.queryByRole('region', { name: "Today's first line" })).toBeNull()
    const part = screen.getByRole('region', { name: 'One of your first calls today' })
    expect(part.querySelector('blockquote')).toBeNull()
    expect(part).toHaveTextContent('A task is late: it was due 2 Nov.')
    expect(part).not.toHaveTextContent('Why today')
    expect(within(part).queryByText(/Written by AI/)).toBeNull()
  })

  it('a line with no AI mark when the words are not AI’s', () => {
    render(<TodaysFirstLine call={call({ ai_written: false })} />)
    const part = screen.getByRole('region', { name: "Today's first line" })
    expect(within(part).queryByText(/Written by AI/)).toBeNull()
  })
})
