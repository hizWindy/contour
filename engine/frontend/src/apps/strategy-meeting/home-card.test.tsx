/**
 * The Strategy meeting's card on Home (PLAN-V38 T1-5 and T7-2, choices 21 and 41): the next
 * meeting, the ready count, this quarter's total and the Now line for a person with either tick,
 * from one free read (no AI and no HubSpot request when Home opens), nothing without a tick, its
 * words when the read fails, and the read started while Home downloads. Made-up names only (Jo
 * Sample).
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { HOME_ORDER } from '@/modules'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { StrategyHomeCard } from './home-card'
import { STRATEGY_MEETING_MODULE } from './module'
import {
  askedPaths as asked,
  NOW_PATH,
  serveNow as serve,
  strategyNow,
  strategyPerson as person,
} from './now-fixtures'
import { prefetchNow } from './now-prefetch'

const JOIN: Feature = 'strategy_meeting.join'
const RUN: Feature = 'strategy_meeting.run'

describe('its place on Home', () => {
  it('is one late card of the tab, which Home has right after the Assistant', () => {
    expect(STRATEGY_MEETING_MODULE.homeCards?.map((card) => [card.id, card.late])).toEqual([
      ['strategy-meeting', true],
    ])
    expect(HOME_ORDER).toContain(STRATEGY_MEETING_MODULE)
  })
})

describe("the Strategy meeting's card on Home", () => {
  it('shows the next meeting and the Now line, from one free read', async () => {
    const { calls, queryClient } = serve(person('staff', [JOIN]))
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    const card = await screen.findByRole('region', { name: 'Strategy meeting' })
    expect(within(card).getByRole('link', { name: 'Open Key projects' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
    const next = await within(card).findByText('Next meeting')
    // The meeting's day in words: the test's clock is not the fixture's day.
    expect(next.parentElement).toHaveTextContent(/Next meeting.*9:00 am/)
    const line = within(card).getByRole('link', { name: /Your updates for tomorrow · 2 to check/ })
    expect(line).toHaveAttribute('href', '/strategy-meeting/updates')
    expect(line).toHaveTextContent('Team: 4 of 6 ready.')
    // No AI and no HubSpot request when Home opens (choice 21): only where the week is.
    expect(asked(calls)).toEqual([NOW_PATH])
  })

  it('says how many key projects are ready and this quarter’s total, after the next meeting (Part 7)', async () => {
    const { queryClient } = serve(person('viewer', [JOIN]))
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    const card = await screen.findByRole('region', { name: 'Strategy meeting' })
    await within(card).findByText('Next meeting')
    const facts = [...card.querySelectorAll('dl > div')].map((fact) => [
      fact.querySelector('dt')?.textContent,
      fact.querySelector('dd')?.textContent,
    ])
    expect(facts.slice(1)).toEqual([
      ['Key projects', '12 of 18 ready'],
      ['This quarter, BD and CR', 'A$3.3M'],
    ])
    expect(facts[0]?.[0]).toBe('Next meeting')
  })

  it('says "None yet" before the list has a key project, and A$0', async () => {
    const { queryClient } = serve(
      person('staff', [RUN]),
      strategyNow({ projects: 0, ready: 0, quarter_cents: 0 }),
    )
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    const card = await screen.findByRole('region', { name: 'Strategy meeting' })
    const ready = await within(card).findByText('Key projects')
    expect(ready.parentElement).toHaveTextContent('Key projectsNone yet')
    expect(within(card).getByText('This quarter, BD and CR').parentElement).toHaveTextContent('A$0')
  })

  it('is not there without a tick, and asks nothing', async () => {
    const { calls, queryClient } = serve(person('staff', ['companies.companies']))
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    // Time for a request to have gone, if one were sent.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('region', { name: 'Strategy meeting' })).toBeNull()
    expect(document.querySelector('[data-slot="card"]')).toBeNull()
    expect(asked(calls)).toEqual([])
  })

  it('says so when the read fails', async () => {
    const signIn = person('staff', [RUN])
    mockApi({
      [NOW_PATH]: () => Response.json({ title: 'Server error', status: 500 }, { status: 500 }),
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signIn)
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    expect(
      await screen.findByText("Where the meeting's week is couldn't be loaded right now."),
    ).toBeInTheDocument()
  })

  it('is started while Home downloads, only for a person with a tick', async () => {
    const withTick = serve(person('staff', [RUN]))
    prefetchNow(withTick.queryClient)
    await waitFor(() => {
      expect(withTick.queryClient.getQueryData(strategyKeys.now())).toMatchObject({
        meeting_on: strategyNow().meeting_on,
      })
    })
    expect(asked(withTick.calls)).toEqual([NOW_PATH])

    const without = serve(person('staff', ['companies.companies']))
    prefetchNow(without.queryClient)
    expect(without.queryClient.getQueryData(strategyKeys.now())).toBeUndefined()
    expect(asked(without.calls)).toEqual([])
  })
})
