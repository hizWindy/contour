/**
 * A pick's reason line, for Core Signal's moves (PLAN-V30 T2-3): a move comes as a reason to jump
 * on now, from Core Signal, with no page of its own, and the line names Core Signal once. Made-up
 * names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { AccountReason } from '@/api/types'
import { renderWithProviders } from '@/test/render'
import { JumpBadge, ReasonLine } from './reason'

/**
 * A move as My accounts' scan sends it (`rank.move_reason`): no link, and the move's words alone,
 * since the source under them names Core Signal.
 */
const MOVE: AccountReason = {
  kind: 'leader',
  text: 'A new COO.',
  day: '2026-11-12',
  source: 'Core Signal',
  url: null,
  jump: true,
}

describe("a Core Signal move in My accounts' reasons", () => {
  it('reads as the move, then Core Signal and its day, beside the Jump on this now badge', () => {
    renderWithProviders(
      <div data-testid="pick">
        <JumpBadge />
        <ReasonLine reason={MOVE} />
      </div>,
    )
    const pick = within(screen.getByTestId('pick'))
    expect(pick.getByText('Jump on this now')).toBeInTheDocument()
    expect(pick.getByText('A new COO.')).toBeInTheDocument()
    // Core Signal once: the source under the words.
    expect(pick.getAllByText(/Core Signal/)).toHaveLength(1)
    expect(pick.getByText('Core Signal')).toBeInTheDocument()
    expect(pick.getByText('12 Nov 2026')).toBeInTheDocument()
    expect(pick.queryByRole('link')).toBeNull()
  })

  it("names Core Signal once when its link is only Core Signal's home page", () => {
    renderWithProviders(
      <div data-testid="reason">
        <ReasonLine reason={{ ...MOVE, url: 'https://coresignal.com/' }} />
      </div>,
    )
    const reason = within(screen.getByTestId('reason'))
    expect(reason.getAllByText('Core Signal')).toHaveLength(1)
    expect(reason.queryByRole('link')).toBeNull()
  })

  it('still links a page about the company', () => {
    renderWithProviders(
      <div data-testid="reason">
        <ReasonLine
          reason={{
            ...MOVE,
            kind: 'office',
            text: 'Sample Freight is moving to a new office.',
            source: 'The news',
            url: 'https://news.example.com/sample-freight-moves',
            jump: false,
          }}
        />
      </div>,
    )
    expect(within(screen.getByTestId('reason')).getByRole('link')).toHaveAttribute(
      'href',
      'https://news.example.com/sample-freight-moves',
    )
  })
})
