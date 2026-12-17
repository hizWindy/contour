/**
 * The likely range beside this quarter's total (PLAN-V38 T6-6, AI task 10): "Likely A$13.2M to
 * A$14.9M" and "Why?" in the This quarter tile, only while there is a range; the server's lines
 * under "Why?", with the AI-made mark on AI's; the projects most at risk, each a way into its
 * panel; and the focus back on "Why?" each time. Nothing, and no gap, while AI task 10 is off or
 * before 12 meetings. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { StrategyRealisticTotal } from '@/api/hooks/strategy-check'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { STRATEGY_MEETING_PATH } from '../names'
import { strategyPerson as person } from '../now-fixtures'
import { realisticTotal } from './check-fixtures'
import { keyProjects, projectId } from './fixtures'
import KeyProjectsPage from './index'
import { changes, serveProjects } from './test-server'

const JOIN: Feature = 'strategy_meeting.join'

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function show(total: StrategyRealisticTotal | null, width = 1440) {
  asWidth(width)
  const server = serveProjects(person('staff', [JOIN]), {
    list: keyProjects({ change: { realistic_total: total } }),
  })
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={STRATEGY_MEETING_PATH} element={<KeyProjectsPage />} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route: STRATEGY_MEETING_PATH },
  )
  return { ...view, calls: server.calls }
}

/** This quarter's tile, once the list shows. */
async function quarterTile(): Promise<HTMLElement> {
  await screen.findByRole('region', { name: 'Key projects by group' })
  return screen.getByRole('region', { name: 'This quarter, BD and CR' })
}

function where(): string {
  return screen.getByTestId('where').textContent
}

afterEach(() => {
  toast.dismiss()
})

describe('the likely range', () => {
  it('sits in the This quarter tile, under its total, with "Why?"', async () => {
    show(realisticTotal())
    const tile = await quarterTile()
    expect(within(tile).getByText('A$15.6M')).toBeInTheDocument()
    const range = within(tile).getByText('Likely A$13.2M to A$14.9M')
    expect(range).toBeInTheDocument()
    expect(within(tile).getByRole('button', { name: 'Why?' })).toHaveAccessibleDescription(
      'Likely A$13.2M to A$14.9M',
    )
  })

  it("opens AI's lines under Why?, with the AI-made mark and the projects most at risk", async () => {
    const { user, calls } = show(realisticTotal())
    const tile = await quarterTile()
    await user.click(within(tile).getByRole('button', { name: 'Why?' }))
    const why = await screen.findByRole('dialog', { name: 'Why this range' })
    for (const line of realisticTotal().why) {
      expect(within(why).getByText(line)).toBeInTheDocument()
    }
    expect(within(why).getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    expect(
      within(why)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Open Northwind Traders', 'Open Sample Legal'])
    expect(changes(calls)).toEqual([])
  })

  it('opens a project at risk in its panel, and the focus comes back to Why? as the panel closes', async () => {
    const { user } = show(realisticTotal())
    const tile = await quarterTile()
    const whyButton = within(tile).getByRole('button', { name: 'Why?' })
    await user.click(whyButton)
    const why = await screen.findByRole('dialog', { name: 'Why this range' })
    await user.click(within(why).getByRole('button', { name: 'Open Sample Legal' }))
    expect(where()).toBe(`${STRATEGY_MEETING_PATH}?project=${projectId(2)}`)
    const panel = await screen.findByRole('dialog', { name: 'Sample Legal' })
    await within(panel).findByRole('tab', { name: 'Status' })
    expect(screen.queryByRole('dialog', { name: 'Why this range' })).toBeNull()
    await user.keyboard('{Escape}')
    await waitFor(
      () => {
        expect(where()).toBe(STRATEGY_MEETING_PATH)
      },
      { timeout: 3000 },
    )
    await waitFor(
      () => {
        expect(whyButton).toHaveFocus()
      },
      { timeout: 3000 },
    )
  })

  it('opens and closes by keyboard, and gives the focus back to Why?', async () => {
    const { user } = show(realisticTotal())
    const tile = await quarterTile()
    const whyButton = within(tile).getByRole('button', { name: 'Why?' })
    for (let step = 0; step < 60 && document.activeElement !== whyButton; step += 1) {
      await user.tab()
    }
    expect(whyButton).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Why this range' })).toBeInTheDocument()
    expect(whyButton).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Why this range' })).toBeNull()
    })
    expect(whyButton).toHaveFocus()
  })

  it("shows code's lines without the AI-made mark", async () => {
    const { user } = show(realisticTotal({ ai_written: false }))
    const tile = await quarterTile()
    await user.click(within(tile).getByRole('button', { name: 'Why?' }))
    const why = await screen.findByRole('dialog', { name: 'Why this range' })
    expect(within(why).getByText(realisticTotal().why[0] ?? '')).toBeInTheDocument()
    expect(within(why).queryByText(/Written by AI/)).toBeNull()
  })

  it('shows one amount when both ends read the same, and no Why? without lines', async () => {
    show(realisticTotal({ low_cents: 1_500_000_000, high_cents: 1_500_000_000, why: [] }))
    const tile = await quarterTile()
    expect(within(tile).getByText('Likely A$15M')).toBeInTheDocument()
    expect(within(tile).queryByRole('button', { name: 'Why?' })).toBeNull()
  })

  it.each([
    ['AI task 10 is off', null],
    [
      'before 12 meetings',
      realisticTotal({ meetings: 9, low_cents: null, high_cents: null, why: [], at_risk: [] }),
    ],
    ['an end is missing', realisticTotal({ high_cents: null })],
  ])('shows nothing, and leaves no gap, when %s', async (_when, total) => {
    show(total)
    const tile = await quarterTile()
    expect(tile.querySelector('[data-slot="likely-range"]')).toBeNull()
    expect(within(tile).queryByText(/Likely/)).toBeNull()
    expect(within(tile).queryByRole('button')).toBeNull()
    // The tile ends at its line, as it did before Part 6.
    expect(tile.lastElementChild?.tagName).toBe('P')
  })

  it('fits a phone’s half-width tile, with Why? there to press', async () => {
    const { user } = show(realisticTotal(), 390)
    const tile = await quarterTile()
    expect(within(tile).getByText('Likely A$13.2M to A$14.9M')).toBeInTheDocument()
    await user.click(within(tile).getByRole('button', { name: 'Why?' }))
    expect(await screen.findByRole('dialog', { name: 'Why this range' })).toBeInTheDocument()
  })
})
