/**
 * The Strategy meeting's card on Home (PLAN-V38 T1-5 and T7-2, choices 21 and 41): the next
 * meeting, the ready count, this quarter's total and the Now line for a person with either tick,
 * from one free read (no AI and no HubSpot request when Home opens), nothing without a tick, its
 * words when the read fails, and the read started while Home downloads. And the phone Home's row:
 * its status line, from the same read. Made-up names only (Jo Sample).
 */
import type { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strategyKeys, type StrategyNow } from '@/api/hooks/strategy-meeting'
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

  it('keeps the room of the row that comes while it loads (T1-6’s review)', async () => {
    let answer: (response: Response) => void = () => undefined
    mockApi({
      [NOW_PATH]: () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        }) as unknown as Response,
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), person('staff', [JOIN]))
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    const card = await screen.findByRole('region', { name: 'Strategy meeting' })
    expect(within(card).getByRole('status')).toHaveTextContent(
      "Loading where the meeting's week is.",
    )
    // jsdom draws nothing, so the room is its class here; `scripts/phone-home.js` measures it.
    const room = card.querySelector('[data-slot="now-line-pending"]')
    expect(room).toHaveClass('min-h-14.5')
    // Its two borders sit outside the room, as the list's sit outside the row (2px a jump).
    expect(room).not.toHaveClass('border-y')
    expect(room?.parentElement).toHaveClass('border-y')

    // The rest of the week has one line, in the same room as the day before's two.
    answer(Response.json(strategyNow({ phase: 'otherwise' })))
    const row = await within(card).findByRole('link', { name: /^3 actions are yours this week/ })
    expect(row).toHaveClass('min-h-14.5')
    expect(row.className).not.toMatch(/(^|\s)(touch:)?min-h-(?!14\.5)/)
    expect(row.closest('ul')).toHaveClass('border-y')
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

describe("the card says the meeting's time once (T1-6's review)", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // Each phase on a day of its own, in Melbourne: the meeting is on Tuesday 22 Dec at 9:00 am.
  const PHASES: readonly {
    name: string
    now: StrategyNow
    clock: string
    when: string
    line: string
    under: string | null
  }[] = [
    {
      name: 'the day before, with updates of mine',
      now: strategyNow(),
      clock: '2026-12-21T01:00:00Z',
      when: 'Tomorrow, 9:00 am',
      line: 'Your updates for tomorrow · 2 to check',
      under: 'Team: 4 of 6 ready.',
    },
    {
      name: 'the day before, with none of mine',
      now: strategyNow({ mine: 0, to_check: 0 }),
      clock: '2026-12-21T01:00:00Z',
      when: 'Tomorrow, 9:00 am',
      line: '12 of 18 ready',
      under: 'Team: 4 of 6 ready.',
    },
    {
      name: 'on the day',
      now: strategyNow({ phase: 'day' }),
      clock: '2026-12-21T20:00:00Z',
      when: 'Today, 9:00 am',
      line: '12 of 18 ready',
      under: 'Team: 4 of 6 ready.',
    },
    {
      name: 'the rest of the week',
      now: strategyNow({ phase: 'otherwise' }),
      clock: '2026-12-17T01:00:00Z',
      when: 'Tue 22 Dec, 9:00 am',
      line: '3 actions are yours this week',
      under: null,
    },
    {
      name: 'after the meeting, until the minutes are sent',
      now: strategyNow({ phase: 'after', minutes_to_send: true, can_run: true }),
      clock: '2026-12-17T01:00:00Z',
      when: 'Tue 22 Dec, 9:00 am',
      line: 'Minutes ready to send',
      under: null,
    },
  ]

  it.each(PHASES)('$name', async ({ now, clock, when, line, under }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(clock) })
    const { queryClient } = serve(person('staff', [RUN]), now)
    renderWithProviders(<StrategyHomeCard />, { queryClient })
    const card = await screen.findByRole('region', { name: 'Strategy meeting' })
    const next = await within(card).findByText('Next meeting')
    expect(next.parentElement).toHaveTextContent(`Next meeting${when}`)
    const row = within(card).getByRole('link', { name: new RegExp(`^${line}`) })
    expect(row).toHaveTextContent(under === null ? line : `${line}${under}`)
    // The time shows once: beside "Next meeting", never again in the line under it.
    expect(card.textContent.split('9:00 am')).toHaveLength(2)
  })
})

describe("the phone Home's status line (choice 41)", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  /** The row's line as the phone Home draws it: late, from a file of its own. */
  function renderLine(queryClient: QueryClient) {
    const Summary = STRATEGY_MEETING_MODULE.summary
    if (!Summary) throw new Error('The Strategy meeting has no status line')
    renderWithProviders(
      <div data-testid="line">
        <Summary />
      </div>,
      { queryClient },
    )
    return () => screen.getByTestId('line')
  }

  it('is Home’s sentence with its count in bold, from the read Home already started', async () => {
    const { calls, queryClient } = serve(person('staff', [JOIN]))
    // An answer is fresh for 15 seconds, as in the app's client (`api/query.ts`).
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, staleTime: 15_000 },
    })
    STRATEGY_MEETING_MODULE.prefetchSummary?.(queryClient)
    await waitFor(() => {
      expect(queryClient.getQueryData(strategyKeys.now())).toBeDefined()
    })
    const line = renderLine(queryClient)
    await waitFor(() => {
      expect(line()).toHaveTextContent('Your updates for tomorrow · 2 to check')
    })
    expect(within(line()).getByText('2 to check').tagName).toBe('STRONG')
    // Home's read, asked once: the line adds no request.
    expect(asked(calls)).toEqual([NOW_PATH])
  })

  // The row has no card around it, so the meeting's own line says when first.
  const LINES: readonly { name: string; now: StrategyNow; clock: string; words: string }[] = [
    {
      name: 'on the day',
      now: strategyNow({ phase: 'day' }),
      clock: '2026-12-21T20:00:00Z',
      words: 'Today, 9:00 am · 12 of 18 ready',
    },
    {
      name: 'the rest of the week',
      now: strategyNow({ phase: 'otherwise' }),
      clock: '2026-12-17T01:00:00Z',
      words: '3 actions are yours this week',
    },
    {
      name: 'the rest of the week, with no action of mine',
      now: strategyNow({ phase: 'otherwise', my_actions_this_week: 0 }),
      clock: '2026-12-17T01:00:00Z',
      words: 'Nothing new',
    },
    {
      name: 'after the meeting, until the minutes are sent',
      now: strategyNow({ phase: 'after', minutes_to_send: true, can_run: true }),
      clock: '2026-12-17T01:00:00Z',
      words: 'Minutes ready to send',
    },
  ]

  it.each(LINES)('$name: "$words"', async ({ now, clock, words }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(clock) })
    const { queryClient } = serve(person('staff', [RUN]), now)
    const line = renderLine(queryClient)
    await waitFor(() => {
      expect(line()).toHaveTextContent(new RegExp(`^${words}$`))
    })
  })

  it('has no line, and asks nothing, without a tick', async () => {
    const { calls, queryClient } = serve(person('staff', ['companies.companies']))
    const line = renderLine(queryClient)
    await waitFor(() => {
      expect(line()).toBeEmptyDOMElement()
    })
    expect(asked(calls)).toEqual([])
  })

  it('has no line when the read fails: the row keeps its name and arrow', async () => {
    const calls = mockApi({
      [NOW_PATH]: () => Response.json({ title: 'Server error', status: 500 }, { status: 500 }),
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), person('staff', [JOIN]))
    const line = renderLine(queryClient)
    await waitFor(() => {
      expect(asked(calls)).toEqual([NOW_PATH])
    })
    await waitFor(() => {
      expect(line()).toBeEmptyDOMElement()
    })
  })
})
