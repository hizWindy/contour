/**
 * The run page's bento, short first (PLAN-V36 T3-4, choice 13): five boxes in order (Progress,
 * Companies from this run, Cost, What it looked for, What happened), each answering its question
 * in one line, with "Show all" opening the rest in a panel. Checked running and ended, on a laptop
 * (1440px) and a phone (390px), by keyboard alone. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Run, RunEvent } from '@/api/types'
import { FakeEventSource } from '@/test/fake-event-source'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import RunPage from './index'
import { BOX_EVENTS, LATEST_EVENTS } from './feed'

const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
const CAPS = {
  run_cap_usd: '30.00',
  max_companies: 60,
  company_cap_usd: '2.50',
  discovery_cap_usd: '8.00',
}

const COUNTS = {
  slices: 4,
  slices_done: 4,
  slices_failed: 0,
  candidates: 75,
  unique: 60,
  chosen: 42,
  researched: 42,
  skipped: 33,
  failed: 0,
  by_result: { pass: 2, director_review: 1, watch: 30, drop: 9 },
  resumes: 0,
  goal: null,
  good: 3,
  by_source: {},
  target: null,
  sweeps: 1,
  sweeps_done: 1,
  topped_up: 0,
  found: 60,
  left_out: 18,
  failed_saved: 0,
}

function run(changes: Partial<Run> = {}): Run {
  return {
    id: RUN_ID,
    app: 'lead_finder',
    mode: 'discovery',
    status: 'done',
    params: {
      cities: ['Perth'],
      triggers: ['lease_ending', 'fast_growth', 'new_ceo', 'merger_or_takeover'],
      industries: ['energy_transition', 'defence', 'critical_minerals'],
      since_days: 30,
    },
    caps: CAPS,
    rules_version: 'r1',
    prompt_versions: 'p1',
    cost_usd: '19.450000',
    web_searches: 640,
    claude_requests: 329,
    counts: COUNTS,
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    waiting_ahead: null,
    cancel_requested_at: null,
    created_at: '2026-12-08T01:00:00Z',
    started_at: '2026-12-08T01:00:01Z',
    finished_at: '2026-12-08T01:42:31Z',
    goal_leads: null,
    good_leads: 3,
    leads_by_source: { web: 42, property_daily: 0, arealytics: 0 },
    ...changes,
  }
}

function event(seq: number, type: RunEvent['type'], data: Record<string, unknown>): RunEvent {
  return { seq, type, created_at: '2026-12-08T01:10:00Z', data } as unknown as RunEvent
}

const COMPANIES = [
  'Northwind',
  'ABC Logistics',
  'Kent Town Legal',
  'Harbour Foods',
  'Sample Energy',
]

/** The run's log: a find set aside, the merge, 18 left out in HubSpot, a problem, 5 companies. */
const LOG: RunEvent[] = [
  event(1, 'run_started', { mode: 'discovery', caps: CAPS, rules_version: 'r1' }),
  event(2, 'company_skipped', { name: 'An unnamed office', reason: 'no usable name' }),
  event(3, 'merged', { candidates: 75, unique: 60 }),
  event(4, 'company_skipped', { name: '18 companies', reason: 'already in HubSpot', count: 18 }),
  event(5, 'problem', { message: 'One search came back empty: Perth, new CEO.' }),
  ...COMPANIES.map((name, index) =>
    event(6 + index, 'company_done', {
      name,
      result: index < 2 ? 'pass' : 'watch',
      score: 80 - index * 5,
      cost_usd: '0.40',
    }),
  ),
]
const FINISHED = event(11, 'run_finished', { status: 'done', cost_usd: '19.45', counts: COUNTS })

function lead(index: number, company: string) {
  return {
    id: `1111111${String(index)}-2222-3333-4444-555555555555`,
    company,
    result: index < 2 ? 'pass' : 'watch',
    tier: index < 2 ? 'A' : 'C',
    score: 80 - index * 5,
    city: 'Perth',
    cost_usd: '0.40',
    confidence: 'medium',
    excluded: null,
    has_property: false,
  }
}

function serve(current: Run) {
  return mockApi({
    [`/api/v1/runs/${RUN_ID}`]: current,
    [`/api/v1/runs/${RUN_ID}/log`]: { items: [...LOG, FINISHED], last_seq: 11 },
    '/api/v1/lead-finder/leads': { total: 5, items: COMPANIES.map((name, i) => lead(i, name)) },
    '/api/v1/searches/totals': {
      run_id: RUN_ID,
      requests: 329,
      web_searches: 640,
      cost_usd: '19.45',
      steps: [
        { step: 'discover', requests: 29, web_searches: 40, cost_usd: '1.45' },
        { step: 'search:property', requests: 300, web_searches: 600, cost_usd: '18.00' },
      ],
    },
  })
}

function renderRun() {
  return renderWithProviders(
    <Routes>
      <Route path="/runs/:runId" element={<RunPage />} />
    </Routes>,
    { route: `/runs/${RUN_ID}` },
  )
}

type User = ReturnType<typeof renderRun>['user']

/** Opens the run: ended, it reads its log; running, its stream sends the same events. */
async function open(state: 'running' | 'ended'): Promise<User> {
  serve(state === 'ended' ? run() : run({ status: 'running', finished_at: null }))
  const { user } = renderRun()
  await screen.findByRole('heading', { level: 1, name: 'Run 0f3c9a2e' })
  if (state === 'running') {
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    const source = FakeEventSource.last()
    act(() => {
      source.emitOpen()
      for (const item of LOG) source.emitMessage(item)
      source.emitMessage(
        event(12, 'progress', {
          cost_usd: '19.450000',
          web_searches: 640,
          claude_requests: 329,
          counts: { ...COUNTS, researched: 40 },
        }),
      )
    })
  }
  await screen.findByText(/^Sample Energy: Watch, score 60/)
  return user
}

/** Tabs from the top of the page to a button, as a keyboard does, then presses Enter. */
async function pressByKeyboard(user: User, name: string): Promise<HTMLElement> {
  const button = screen.getByRole('button', { name })
  ;(document.activeElement as HTMLElement | null)?.blur()
  for (let step = 0; step < 80 && document.activeElement !== button; step++) {
    await user.tab()
  }
  expect(button).toHaveFocus()
  await user.keyboard('{Enter}')
  return button
}

/** Opens a box's panel by keyboard, gives it to `check`, then closes it with Esc. */
async function withPanel(
  user: User,
  box: string,
  check: (panel: HTMLElement) => Promise<void> | void,
  label = 'Show all',
): Promise<void> {
  const button = await pressByKeyboard(user, `${label}, ${box}`)
  const panel = await screen.findByRole('dialog', { name: box })
  await check(panel)
  await user.keyboard('{Escape}')
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  await waitFor(() => {
    expect(button).toHaveFocus()
  })
}

const WIDTHS = [
  ['1440', asLaptop],
  ['390', asPhone],
] as const

describe.each(WIDTHS)('the run page at %s px (PLAN-V36 T3-4)', (_width, screenSize) => {
  describe.each(['running', 'ended'] as const)('a run %s', (state) => {
    it('tells the story, then the good leads ranked and the rest beside them (design 2C)', async () => {
      screenSize()
      await open(state)
      const boxes = screen.getAllByRole('region').filter((box) => box.hasAttribute('data-box'))
      expect(boxes.map((box) => box.querySelector('h2')?.textContent)).toEqual([
        state === 'ended' ? 'How the run went' : 'How the run is going',
        '3 good leads',
        state === 'ended' ? 'The other 57' : 'The other 55',
        'What happened',
      ])
      const [story, good, other, happened] = boxes as HTMLElement[] &
        [HTMLElement, HTMLElement, HTMLElement, HTMLElement]

      // The funnel adds up, and its one line too: while it runs, 2 still wait
      expect(story.querySelector('[data-slot=run-tally]')).toHaveTextContent(
        state === 'running'
          ? 'Found 60 · Left out 18 · Researched 40 · Waiting 2 · Good leads 3'
          : 'Found 60 · Left out 18 · Researched 42 · Good leads 3',
      )
      const funnel = within(story).getByRole('list', { name: 'How the run adds up' })
      expect(within(funnel).getByText(/^18 left out: 18 already in HubSpot/)).toBeInTheDocument()
      expect(
        within(funnel).getByText(
          state === 'running' ? /^37 not good leads so far/ : /^39 not good leads/,
        ),
      ).toHaveTextContent('30 Watch, 9 Not now')
      expect(within(story).getByText(state === 'ended' ? /^Finished / : 'Live')).toBeVisible()
      expect(within(story).getByText(/^Good leads \(Pass or Director review\):/)).toHaveTextContent(
        'Good leads (Pass or Director review): 3, US$6.48 each',
      )
      expect(within(story).getByText('Perth · 4 signs · 3 industries')).toBeInTheDocument()

      // The good leads, best first, each opening its card; the screen's one Navy button
      const ranked = await within(good).findByRole('list', { name: 'Good leads, best first' })
      const rows = within(ranked).getAllByRole('link')
      expect(rows.map((row) => row.textContent)).toEqual([
        expect.stringContaining('Northwind'),
        expect.stringContaining('ABC Logistics'),
      ])
      expect(rows[0]).toHaveAttribute('href', '/leads/11111110-2222-3333-4444-555555555555')
      expect(within(good).getByRole('link', { name: "Review this run's leads" })).toBeVisible()

      // The rest in three groups, the best first
      expect(within(other).getByRole('region', { name: 'Watch' })).toHaveTextContent(
        'Watch30Kent Town Legal 70, Harbour Foods 65, Sample Energy 60 and 27 more.',
      )
      expect(within(other).getByRole('region', { name: 'Left out' })).toHaveTextContent(
        'Left out1818 already in HubSpot.',
      )

      // The box holds the run's latest events (30 at most): beside the good leads its room
      // decides how many show, and in one column only the last 5 show (a style a browser
      // applies; scripts/run-page.js measures both).
      const latest = within(happened).getByRole('list', { name: 'Run events' })
      const all = state === 'ended' ? LOG.length + 1 : LOG.length
      expect(within(latest).getAllByRole('listitem')).toHaveLength(Math.min(all, BOX_EVENTS))
      expect(latest.className).toContain('nth-child(n+6)')
      // Newest first
      expect(within(latest).getAllByRole('listitem')[0]).toHaveTextContent(
        state === 'ended' ? 'The run finished.' : 'Sample Energy',
      )
    })

    it("opens each box's panel by keyboard, and Esc gives the focus back", async () => {
      screenSize()
      const user = await open(state)

      await withPanel(user, 'Progress', (panel) => {
        expect(
          within(panel).getByText(/4 searches of 4, 75 finds, 60 companies after merging/),
        ).toBeInTheDocument()
        const setAside = within(panel).getByRole('region', { name: 'Set aside while searching' })
        expect(setAside).toHaveTextContent('No usable name1')
        const leftOut = within(panel).getByRole('region', { name: 'Left out' })
        expect(leftOut).toHaveTextContent('Already in HubSpot18')
      })
      await withPanel(user, 'Companies from this run', async (panel) => {
        const ranked = await within(panel).findByRole('table', { name: 'Ranked leads' })
        expect(within(ranked).getByText('Northwind')).toBeInTheDocument()
        expect(within(panel).getByRole('table', { name: 'Watch' })).toBeInTheDocument()
      })
      await withPanel(user, 'Cost', async (panel) => {
        expect(
          within(panel).getByText('329 Claude requests, 640 web searches.'),
        ).toBeInTheDocument()
        const split = await within(panel).findByLabelText('Where the money went')
        expect(within(split).getByText('Researching (300 requests)')).toBeInTheDocument()
      })
      await withPanel(user, 'What it looked for', (panel) => {
        const setup = within(panel).getByLabelText('What the run was asked to do')
        expect(within(setup).getByText('Perth')).toBeInTheDocument()
        expect(within(panel).getByLabelText('When it ran')).toBeInTheDocument()
      })
    })

    it('opens the full log, with "Leads only" and "Problems only"', async () => {
      screenSize()
      const user = await open(state)
      await withPanel(
        user,
        'What happened',
        async (panel) => {
          const log = within(panel).getByRole('list', { name: 'The full log' })
          expect(within(log).getAllByRole('listitem').length).toBeGreaterThan(LATEST_EVENTS)
          // The filters are one radio group: arrow keys move between them
          const show = within(panel).getByRole('radiogroup', { name: 'Show' })
          within(show).getByRole('radio', { name: 'All' }).focus()
          await user.keyboard('{ArrowRight}')
          expect(within(show).getByRole('radio', { name: 'Leads only' })).toBeChecked()
          const leads = within(panel).getByRole('list', { name: 'The full log' })
          expect(within(leads).getAllByRole('listitem')).toHaveLength(COMPANIES.length)
          await user.keyboard('{ArrowRight}')
          const problems = within(panel).getByRole('list', { name: 'The full log' })
          expect(
            within(problems)
              .getAllByRole('listitem')
              .map((item) => item.textContent),
          ).toEqual([expect.stringContaining('One search came back empty')])
        },
        'Show the full log',
      )
    })
  })
})

describe('the run page adds no motion (PLAN-V36 T3-4)', () => {
  it('an ended run opens with no stream, and its boxes are still', async () => {
    asLaptop()
    await open('ended')
    expect(FakeEventSource.instances).toHaveLength(0)
    expect(document.querySelector('[data-slot=ai-working]')).toBeNull()
    for (const box of document.querySelectorAll('[data-box]')) {
      expect(box.className).not.toMatch(/animate-|transition/)
    }
  })
})
