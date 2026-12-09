import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Run, RunEvent } from '@/api/types'
import { CAN_LEAVE } from '@/components/ai-working'
import { GOOD_LEADS_LABEL, RANKED_LEADS_ABOUT } from '@/lib/labels'
import { queryKeys } from '@/api/query'
import { FakeEventSource } from '@/test/fake-event-source'
import { followAiWork } from '@/test/ai-work'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import RunPage from './index'
import RunsPage from './list'

const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
const COUNTS = {
  slices: 0,
  slices_done: 0,
  slices_failed: 0,
  candidates: 0,
  unique: 0,
  chosen: 0,
  researched: 0,
  skipped: 0,
  failed: 0,
  by_result: {},
  resumes: 0,
  goal: null,
  good: 0,
  by_source: {},
  target: null,
  sweeps: 0,
  sweeps_done: 0,
  topped_up: 0,
}

function run(changes: Partial<Run> = {}): Run {
  return {
    id: RUN_ID,
    app: 'lead_finder',
    mode: 'company',
    status: 'running',
    params: {},
    caps: {
      run_cap_usd: '20.00',
      max_companies: 20,
      company_cap_usd: '2.50',
      discovery_cap_usd: '8.00',
    },
    rules_version: 'r1',
    prompt_versions: 'p1',
    cost_usd: '0.000000',
    web_searches: 0,
    claude_requests: 0,
    counts: COUNTS,
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    waiting_ahead: null,
    cancel_requested_at: null,
    created_at: '2026-10-26T04:00:00Z',
    started_at: '2026-10-26T04:00:01Z',
    finished_at: null,
    goal_leads: null,
    good_leads: 0,
    leads_by_source: { web: 0, property_daily: 0, arealytics: 0 },
    ...changes,
  }
}

function event(seq: number, type: RunEvent['type'], data: Record<string, unknown>): RunEvent {
  return { seq, type, created_at: '2026-10-26T04:00:00Z', data } as unknown as RunEvent
}

interface Seen {
  posts: string[]
  gets: string[]
}

function mockApi(
  current: () => Run,
  page: Run[] = [current()],
  extra: Record<string, unknown> = {},
): Seen {
  const seen: Seen = { posts: [], gets: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname
      if (request.method !== 'POST') {
        seen.gets.push(request.url)
      }
      if (request.method === 'POST') {
        seen.posts.push(path)
        if (path.endsWith('/cancel')) {
          return Promise.resolve(
            Response.json(run({ cancel_requested_at: '2026-10-26T04:01:00Z' })),
          )
        }
        return Promise.resolve(Response.json(run({ status: 'queued' })))
      }
      if (path === `/api/v1/runs/${RUN_ID}`) {
        return Promise.resolve(Response.json(current()))
      }
      if (path === '/api/v1/runs') {
        return Promise.resolve(Response.json({ total: page.length, items: page }))
      }
      if (path in extra) {
        return Promise.resolve(Response.json(extra[path]))
      }
      return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
    }),
  )
  return seen
}

type User = ReturnType<typeof renderRun>['user']

/** Opens a box's panel by its "Show all" button, and gives the panel back (PLAN-V36 T3-4). */
async function openPanel(user: User, box: string, label = 'Show all'): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: `${label}, ${box}` }))
  return screen.findByRole('dialog', { name: box })
}

/** Closes the open panel with Esc, as the keyboard does. */
async function closePanel(user: User): Promise<void> {
  await user.keyboard('{Escape}')
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
}

/** A run's requests summed by step, as `GET /searches/totals` answers: [step, requests, cost]. */
function totals(steps: [string, number, string][]) {
  const requests = steps.reduce((sum, [, count]) => sum + count, 0)
  return {
    run_id: RUN_ID,
    requests,
    web_searches: 0,
    cost_usd: '0',
    steps: steps.map(([step, count, cost]) => ({
      step,
      requests: count,
      web_searches: 0,
      cost_usd: cost,
    })),
  }
}

/** The run's page. `followed`: the top bar follows the run, the person's own (not a schedule's). */
function renderRun(followed = true) {
  const queryClient = createTestQueryClient()
  if (followed) followAiWork(queryClient, { kind: 'lead_finder_run', id: RUN_ID })
  return renderWithProviders(
    <Routes>
      <Route path="/runs/:runId" element={<RunPage />} />
      <Route path="/leads/:leadId" element={<p>The lead card</p>} />
    </Routes>,
    { route: `/runs/${RUN_ID}`, queryClient },
  )
}

describe('the wait at Claude (PLAN-V26 T1-2)', () => {
  it('shows on a Research again', async () => {
    mockApi(() => run({ params: { recheck: true }, waiting_ahead: 1 }))
    renderRun()
    expect(await screen.findAllByText('Waiting for Claude: 1 ahead of you.')).not.toHaveLength(0)
  })

  it('never shows on a run nobody waits for', async () => {
    mockApi(() => run({ waiting_ahead: 1 }))
    renderRun()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryAllByText(/^Waiting for Claude/)).toHaveLength(0)
  })
})

describe('the run page', () => {
  it('shows the live counters, results so far, cost against the cap and the feed', async () => {
    mockApi(() => run())
    const { user } = renderRun()
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Run 0f3c9a2e' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    const source = FakeEventSource.last()
    act(() => {
      source.emitOpen()
      source.emitMessage(event(1, 'plan_ready', { slices: 0, companies: 2, labels: [] }))
      source.emitMessage(event(2, 'company_started', { name: 'Acme Software' }))
      source.emitMessage(
        event(3, 'company_done', {
          name: 'Acme Software',
          lead_id: '99999999-2222-3333-4444-555555555555',
          result: 'pass',
          score: 78,
          cost_usd: '0.40',
          hubspot_status: 'new',
        }),
      )
      source.emitMessage(
        event(4, 'progress', {
          cost_usd: '0.400000',
          web_searches: 6,
          claude_requests: 4,
          counts: { ...COUNTS, researched: 1, by_result: { pass: 1 } },
        }),
      )
    })

    expect(await screen.findByText('1 of 2 companies')).toBeInTheDocument()
    // The good leads' card counts it as soon as the run has it (design 2C)
    expect(screen.getByRole('heading', { name: '1 good lead' })).toBeInTheDocument()
    const feed = screen.getByRole('list', { name: 'Run events' })
    expect(within(feed).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(screen.getByText('Live')).toBeInTheDocument()
    // The requests are in the Cost box's panel (PLAN-V36 T3-4)
    const cost = await openPanel(user, 'Cost')
    expect(within(cost).getByText(/4 Claude requests/)).toBeInTheDocument()
  })

  it('says why it is reconnecting while a deploy hands the runs to the new backend', async () => {
    let restarting = false // the old backend stops: the stream breaks, the next ask is a 503
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        if (new URL(request.url).pathname === `/api/v1/runs/${RUN_ID}`) {
          return Promise.resolve(
            !restarting
              ? Response.json(run())
              : Response.json(
                  {
                    title: 'Runs are restarting',
                    detail: 'The backend was just restarted (a deploy).',
                    status: 503,
                    code: 'runs_not_ready',
                  },
                  { status: 503 },
                ),
          )
        }
        return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
      }),
    )
    renderRun()
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    act(() => {
      FakeEventSource.last().emitOpen()
    })
    expect(await screen.findByText('Live')).toBeInTheDocument()
    restarting = true
    act(() => {
      FakeEventSource.last().emitError()
    })
    expect(
      await screen.findByText('Reconnecting. Runs are restarting.', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
  })

  it('stops a run and says so until it has stopped', async () => {
    const seen = mockApi(() => run())
    const { user } = renderRun()
    const stop = await screen.findByRole('button', { name: 'Stop' })
    await user.click(stop)
    expect(await screen.findByRole('button', { name: 'Stopping.' })).toBeDisabled()
    expect(seen.posts).toEqual([`/api/v1/runs/${RUN_ID}/cancel`])
  })

  it('offers Resume for an interrupted run, with no Stop', async () => {
    const seen = mockApi(() =>
      run({ status: 'interrupted', stop_reason: 'The backend stopped while this run was going' }),
    )
    const { user } = renderRun()
    const resume = await screen.findByRole('button', { name: 'Resume' })
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument()
    expect(screen.getByText(/Stopped early: The backend stopped/)).toBeInTheDocument()
    await user.click(resume)
    await waitFor(() => {
      expect(seen.posts).toEqual([`/api/v1/runs/${RUN_ID}/resume`])
    })
  })

  it('after Resume, opens the stream again and drops the old error', async () => {
    // A run that failed: it opens ended, its events read in one go (no stream), and says why.
    let resumed = false
    const failed = run({
      status: 'failed',
      stop_reason: 'Claude refused the request',
      error: 'Claude refused the request. Something we send is not accepted.',
    })
    const seen = mockApi(() => (resumed ? run({ status: 'running' }) : failed), undefined, {
      [`/api/v1/runs/${RUN_ID}/log`]: {
        items: [
          event(1, 'run_started', { mode: 'discovery', caps: {}, rules_version: 'x' }),
          event(2, 'run_finished', { status: 'failed', stop_reason: null }),
        ],
        last_seq: 2,
      },
    })
    const { user } = renderRun()
    const resume = await screen.findByRole('button', { name: 'Resume' })
    expect(await screen.findAllByText(/Something we send is not accepted/)).not.toHaveLength(0)
    await waitFor(() => {
      expect(seen.gets.some((url) => url.includes('/log?'))).toBe(true)
    })
    expect(FakeEventSource.instances).toHaveLength(0)

    resumed = true
    await user.click(resume)
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    const second = FakeEventSource.last()
    expect(second.url).toContain('after=2') // only the events after the last one read
    act(() => {
      second.emitMessage(event(3, 'run_resumed', { from_status: 'failed' }))
    })
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Something we send is not accepted/)).not.toBeInTheDocument()
  })

  it('opens its progress with the shared AI working piece, named as the top bar names it (PLAN-V31 T2-3)', async () => {
    mockApi(() => run({ mode: 'discovery', params: { cities: ['Perth'] } }))
    renderRun()
    expect(await screen.findByText('Researching new leads in Perth')).toBeInTheDocument()
    expect(screen.getByText(CAN_LEAVE)).toBeInTheDocument()
    const piece = document.querySelector('[data-slot=ai-working]')
    // No steps of its own: the run keeps its bar and its feed.
    expect(piece?.querySelector('[data-slot=step-trail]')).toBeNull()
    expect(piece?.textContent).not.toMatch(/loading/i)
  })

  it("promises no notice for a run the top bar doesn't follow, like a schedule's (PLAN-V31 choice 20)", async () => {
    mockApi(() => run({ mode: 'discovery', params: { cities: ['Perth'] } }))
    renderRun(false)
    expect(await screen.findByText('Researching new leads in Perth')).toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).toBeNull()
  })

  it('waits to start while the run is queued', async () => {
    mockApi(() => run({ status: 'queued', mode: 'discovery', params: { cities: ['Perth'] } }))
    renderRun()
    expect(
      await screen.findByText('Waiting to start researching new leads in Perth'),
    ).toBeInTheDocument()
  })

  it('says it finished while the page that watched it stays open', async () => {
    let over = false
    const asked = { mode: 'discovery', params: { cities: ['Perth'] } }
    mockApi(() =>
      over
        ? run({ ...asked, status: 'done', finished_at: '2026-10-26T04:10:00Z' })
        : run({ ...asked }),
    )
    renderRun()
    expect(await screen.findByText('Researching new leads in Perth')).toBeInTheDocument()
    const source = await waitFor(() => FakeEventSource.last())
    over = true
    act(() => {
      source.emitOpen()
      source.emitMessage(event(1, 'run_finished', { status: 'done', cost_usd: '0.40' }))
    })
    expect(await screen.findByText('Finished researching new leads in Perth')).toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).toBeNull()
  })

  it('shows no piece on a run opened after it ended: its own lines say how it ended', async () => {
    mockApi(() =>
      run({ status: 'interrupted', stop_reason: 'The backend stopped while this run was going' }),
    )
    renderRun()
    expect(await screen.findByText(/Stopped early: The backend stopped/)).toBeInTheDocument()
    expect(document.querySelector('[data-slot=ai-working]')).toBeNull()
  })

  it('shows a failed run in plain words with its error id', async () => {
    mockApi(() =>
      run({
        status: 'failed',
        stop_reason: 'No Claude API key',
        error: 'No Claude API key. Add ANTHROPIC_API_KEY to engine/.env.',
        error_id: 'abc123def456',
      }),
    )
    renderRun()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('No Claude API key')
    expect(alert).toHaveTextContent('Error id abc123def456')
  })
})

describe('numbers that agree (PLAN-V36 T3-3)', () => {
  const lead = (id: string, company: string, result: string, tier: string, score: number) => ({
    id,
    company,
    result,
    score,
    tier,
    city: 'Perth',
    cost_usd: '0.40',
    confidence: 'medium',
    excluded: null,
    has_property: false,
  })
  // A made-up run: 60 found, 18 left out, 42 researched, of them 3 good leads
  const ENDED = run({
    mode: 'discovery',
    status: 'done',
    params: { cities: ['Perth'] },
    cost_usd: '19.450000',
    claude_requests: 329,
    finished_at: '2026-10-26T04:13:29Z',
    counts: {
      ...COUNTS,
      slices: 9,
      slices_done: 9,
      candidates: 75,
      unique: 60,
      chosen: 42,
      found: 60,
      left_out: 18,
      skipped: 33,
      researched: 42,
      by_result: { pass: 2, director_review: 1, watch: 30, drop: 9 },
      good: 3,
    },
  })
  const EXTRA = {
    '/api/v1/lead-finder/leads': {
      total: 4,
      items: [
        lead('11111111-2222-3333-4444-555555555555', 'Northwind', 'pass', 'A', 81),
        lead('22222222-2222-3333-4444-555555555555', 'ABC Logistics', 'pass', 'B', 70),
        lead('33333333-2222-3333-4444-555555555555', 'Kent Town Legal', 'director_review', 'B', 66),
        lead('44444444-2222-3333-4444-555555555555', 'Harbour Foods', 'watch', 'C', 52),
      ],
    },
    '/api/v1/searches/totals': totals([
      ['discover', 29, '1.45'],
      ['extract', 150, '3.00'],
      ['search:property', 150, '15.00'],
    ]),
  }

  it("Progress's line adds up: Found, Left out, Researched and Good leads", async () => {
    mockApi(() => ENDED, [ENDED], EXTRA)
    renderRun()
    await waitFor(() => {
      expect(document.querySelector('[data-slot=run-tally]')).toHaveTextContent(
        'Found 60 · Left out 18 · Researched 42 · Good leads 3',
      )
    })
    expect(screen.queryByText('Skipped')).toBeNull()
  })

  it("the cost breakdown covers all 329 of the run's 329 requests", async () => {
    const seen = mockApi(() => ENDED, [ENDED], EXTRA)
    const { user } = renderRun()
    const panel = await openPanel(user, 'Cost')
    const money = await within(panel).findByLabelText('Where the money went')
    expect(within(money).getByText('Finding companies (29 requests)')).toBeInTheDocument()
    expect(within(money).getByText('Researching (300 requests)')).toBeInTheDocument()
    expect(within(money).getByText('US$18.00')).toBeInTheDocument()
    expect(within(panel).getByText('All 329 requests of the run.')).toBeInTheDocument()
    expect(screen.queryByText(/From the first/)).toBeNull()
    // One summed answer, not pages of the log
    expect(seen.gets.filter((url) => new URL(url).pathname === '/api/v1/searches')).toEqual([])
  })

  it('the two "good lead" labels agree: the Cost box and the ranked list name the same leads', async () => {
    mockApi(() => ENDED, [ENDED], EXTRA)
    const { user } = renderRun()
    expect(await screen.findByText(`${GOOD_LEADS_LABEL}:`, { exact: false })).toHaveTextContent(
      // The label says "Good leads", so the count after it doesn't say it again (T3-5)
      /^Good leads \(Pass or Director review\): 3, US\$[\d.]+ each$/,
    )
    const panel = await openPanel(user, 'Companies from this run')
    const ranked = await within(panel).findByRole('table', { name: 'Ranked leads' })
    expect(await within(ranked).findByText('Northwind')).toBeInTheDocument()
    expect(within(panel).getByText(`${RANKED_LEADS_ABOUT}.`)).toBeInTheDocument()
    // Pass or Director review is Tier A or B: the ranked list holds the same 3
    expect(within(ranked).getAllByRole('row').slice(1)).toHaveLength(3)
    expect(GOOD_LEADS_LABEL).toBe('Good leads (Pass or Director review)')
    expect(RANKED_LEADS_ABOUT).toBe('Tier A and B, best first')
  })
})

describe('done is done (PLAN-V36 T3-1)', () => {
  const PERTH = { mode: 'discovery', params: { cities: ['Perth'] } } as const
  const ENDED = {
    ...PERTH,
    finished_at: '2026-10-26T04:10:00Z',
    cost_usd: '1.200000',
    claude_requests: 6,
    counts: { ...COUNTS, chosen: 4, researched: 3, failed: 1, by_result: { pass: 2, watch: 1 } },
  } as const
  const LOG = {
    [`/api/v1/runs/${RUN_ID}/log`]: {
      items: [
        event(1, 'run_started', { mode: 'discovery', caps: {}, rules_version: 'r1' }),
        event(2, 'company_started', { name: 'Northwind' }),
        event(3, 'company_done', { name: 'Northwind', result: 'pass', score: 80, cost_usd: '0.4' }),
        event(4, 'run_finished', { status: 'done', cost_usd: '1.20' }),
      ],
      last_seq: 4,
    },
  }

  /** Every text the page ever showed, so a word that showed for a moment is caught. */
  function watchWords(): string[] {
    const seen: string[] = []
    const observer = new MutationObserver(() => {
      seen.push(document.body.textContent)
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    return seen
  }

  it.each(['done', 'cancelled', 'failed', 'interrupted'] as const)(
    'a %s run opens ended: its events read in one go, no stream, nothing moving',
    async (status) => {
      const seen = mockApi(() => run({ ...ENDED, status }), undefined, LOG)
      const words = watchWords()
      renderRun()
      // An ended run tells its story as a funnel, with no progress bar (design 2C, 9 Dec 2026)
      expect(await screen.findByRole('list', { name: 'How the run adds up' })).toBeInTheDocument()
      expect(screen.queryByRole('progressbar', { name: 'Progress' })).toBeNull()
      expect(await screen.findByText(/Northwind: Pass, score 80/)).toBeInTheDocument()
      expect(seen.gets.filter((url) => url.includes('/log?'))).toHaveLength(1)
      expect(FakeEventSource.instances).toHaveLength(0)
      expect(document.querySelector('[data-slot=ai-working]')).toBeNull()
      expect(words.some((text) => text.includes('Researching new leads in Perth'))).toBe(false)
      expect(screen.queryByText('Live')).toBeNull()
    },
  )

  it('a running run streams and moves, as before, and reads no log', async () => {
    const seen = mockApi(() => run({ ...PERTH }), undefined, LOG)
    renderRun()
    expect(await screen.findByText('Researching new leads in Perth')).toBeInTheDocument()
    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(1)
    })
    expect(seen.gets.some((url) => url.includes('/log?'))).toBe(false)
  })

  it('a run kept as running, that has since finished, never shows "Researching" first', async () => {
    mockApi(() => run({ ...ENDED, status: 'done' }), undefined, LOG)
    const queryClient = createTestQueryClient()
    // The copy kept from an earlier visit says it is going; the server says it has finished.
    queryClient.setQueryData(queryKeys.runs.detail(RUN_ID), run({ ...PERTH }))
    const words = watchWords()
    renderWithProviders(
      <Routes>
        <Route path="/runs/:runId" element={<RunPage />} />
      </Routes>,
      { route: `/runs/${RUN_ID}`, queryClient },
    )
    expect(await screen.findByText(/Northwind: Pass, score 80/)).toBeInTheDocument()
    expect(words.some((text) => text.includes('Researching new leads in Perth'))).toBe(false)
    expect(FakeEventSource.instances).toHaveLength(0)
  })

  it('a run that ends while the page is open keeps its numbers until its ended row is in (T3-5)', async () => {
    const counts = {
      ...COUNTS,
      chosen: 4,
      researched: 3,
      failed: 1,
      found: 5,
      left_out: 1,
      failed_saved: 0,
      by_result: { pass: 2, watch: 1 },
    }
    let over = false
    mockApi(() => (over ? run({ ...ENDED, counts, status: 'done' }) : run({ ...PERTH })))
    renderRun()
    expect(await screen.findByText('Researching new leads in Perth')).toBeInTheDocument()
    const source = await waitFor(() => FakeEventSource.last())
    const line = 'Found 5 · Left out 1 · Researched 3 · Failed 1 · Good leads 2'
    act(() => {
      source.emitOpen()
      source.emitMessage(
        event(1, 'progress', { cost_usd: '1.20', web_searches: 6, claude_requests: 6, counts }),
      )
    })
    const tally = () => document.querySelector('[data-slot=run-tally]')?.textContent
    expect(tally()).toBe(line)
    const words = watchWords()
    // The stream says it has finished, and closes; the run row read again still says running.
    act(() => {
      source.emitMessage(event(2, 'run_finished', { status: 'done', cost_usd: '1.20' }))
    })
    expect(tally()).toBe(line)
    act(() => {
      source.emitError()
    })
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(1)
    })
    expect(tally()).toBe(line)
    // Now the row has ended: its own numbers, the same ones, and when it finished.
    over = true
    act(() => {
      FakeEventSource.last().emitError()
    })
    expect(
      await screen.findByText(/^Finished \d+ Oct 2026, .*, after 9 min 59 s\.$/),
    ).toBeInTheDocument()
    expect(tally()).toBe(line)
    expect(words.some((text) => text.includes('Researched 0'))).toBe(false)
  })

  it('an ended run keeps the room of its last events while it reads them (T3-5)', async () => {
    let answerLog: (response: Response) => void = () => undefined
    const log = new Promise<Response>((resolve) => {
      answerLog = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const path = new URL(request.url).pathname
        if (path === `/api/v1/runs/${RUN_ID}`) {
          return Promise.resolve(Response.json(run({ ...ENDED, status: 'done' })))
        }
        if (path === `/api/v1/runs/${RUN_ID}/log`) return log
        return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
      }),
    )
    const words = watchWords()
    renderRun()
    const box = await screen.findByRole('region', { name: 'What happened' })
    expect(within(box).getByRole('status')).toHaveTextContent("Reading the run's events.")
    answerLog(Response.json(LOG[`/api/v1/runs/${RUN_ID}/log`]))
    expect(await within(box).findByText(/Northwind: Pass, score 80/)).toBeInTheDocument()
    expect(within(box).queryByRole('status')).toBeNull()
    expect(words.some((text) => text.includes('This run has no events to show.'))).toBe(false)
  })
})

describe('the run list', () => {
  it('shows what a finished run looked for, its companies and where the money went', async () => {
    const finished = run({
      mode: 'discovery',
      status: 'done',
      params: { cities: ['Melbourne', 'Perth'], triggers: ['lease_ending'], since_days: 30 },
      cost_usd: '0.900000',
      claude_requests: 3,
      finished_at: '2026-10-26T04:13:29Z',
      counts: {
        ...COUNTS,
        slices: 2,
        slices_done: 2,
        candidates: 3,
        unique: 2,
        chosen: 2,
        researched: 2,
        by_result: { director_review: 1, watch: 1 },
      },
    })
    const lead = (id: string, company: string, result: string, score: number, cost: string) => ({
      id,
      company,
      result,
      score,
      city: 'Perth',
      cost_usd: cost,
      tier: result === 'watch' ? 'C' : 'B',
      confidence: 'medium',
      excluded: null,
      has_property: false,
    })
    mockApi(() => finished, [finished], {
      '/api/v1/lead-finder/leads': {
        total: 2,
        items: [
          lead('11111111-2222-3333-4444-555555555555', 'KBR', 'director_review', 76, '0.36'),
          lead('22222222-2222-3333-4444-555555555555', 'UGL', 'watch', 68, '0.30'),
        ],
      },
      // Every request, summed by the server (PLAN-V36 T3-3), not the first page of the log
      '/api/v1/searches/totals': totals([
        ['discover:lease_ending:Melbourne', 1, '0.24'],
        ['extract', 1, '0.26'],
        ['search:property', 1, '0.40'],
      ]),
      '/api/v1/lead-finder/run-options': {
        triggers: [{ id: 'lease_ending', label: 'Lease ending in 1 to 3 years' }],
      },
    })
    const { user } = renderRun()

    // Each box answers in one line (PLAN-V36 T3-4), and its panel has the rest
    expect(await screen.findByText('Melbourne and Perth · 1 sign')).toBeInTheDocument()
    const money = within(await openPanel(user, 'Cost'))
    const split = await money.findByLabelText('Where the money went')
    expect(within(split).getByText(/Finding companies \(1 request\)/)).toBeInTheDocument()
    expect(within(split).getByText('US$0.24')).toBeInTheDocument()
    expect(within(split).getByText('US$0.66')).toBeInTheDocument()
    expect(within(split).getByText('US$0.33')).toBeInTheDocument()
    await closePanel(user)

    const looked = await openPanel(user, 'What it looked for')
    const setup = within(looked).getByLabelText('What the run was asked to do')
    expect(within(setup).getByText('Melbourne, Perth')).toBeInTheDocument()
    expect(await within(setup).findByText('Lease ending in 1 to 3 years')).toBeInTheDocument()
    expect(
      within(within(looked).getByLabelText('When it ran')).getByText('13 min 28 s'),
    ).toBeInTheDocument()
    await closePanel(user)

    const steps = await openPanel(user, 'Progress')
    expect(
      within(steps).getByText(
        '2 searches of 2, 3 finds, 2 companies after merging, 2 chosen to research.',
      ),
    ).toBeInTheDocument()
    await closePanel(user)

    const panel = await openPanel(user, 'Companies from this run')
    const companies = await within(panel).findByRole('table', { name: 'Ranked leads' })
    expect(await within(companies).findByText('KBR')).toBeInTheDocument()
    expect(
      within(within(panel).getByRole('table', { name: 'Watch' })).getByText('UGL'),
    ).toBeInTheDocument()

    await user.click(within(companies).getByRole('button', { name: 'KBR' }))
    expect(await screen.findByText('The lead card')).toBeInTheDocument()
  })

  it('lists the runs and opens one', async () => {
    mockApi(() =>
      run({ status: 'done', cost_usd: '3.210000', counts: { ...COUNTS, researched: 5 } }),
    )
    const { user } = renderWithProviders(
      <Routes>
        <Route path="/runs" element={<RunsPage />} />
        <Route path="/runs/:runId" element={<p>Opened</p>} />
      </Routes>,
      { route: '/runs' },
    )
    const table = await screen.findByRole('table', { name: 'Runs' })
    expect(await within(table).findByText('US$3.21')).toBeInTheDocument()
    expect(within(table).getByText('Companies by name')).toBeInTheDocument()
    await user.click(within(table).getByText('0f3c9a2e'))
    expect(await screen.findByText('Opened')).toBeInTheDocument()
  })

  it('marks the runs a schedule started, and only those', async () => {
    const byPerson = run({ id: '0f3c9a2e-0000-4000-8000-000000000001', status: 'done' })
    const bySchedule = run({
      id: '5d1b7c44-0000-4000-8000-000000000002',
      status: 'done',
      schedule_id: '9a36e57c-67b7-4721-9dfc-7c02f1a0b111',
    })
    mockApi(() => byPerson, [bySchedule, byPerson])
    renderWithProviders(<RunsPage />)

    const table = await screen.findByRole('table', { name: 'Runs' })
    expect(await within(table).findByText('5d1b7c44')).toBeInTheDocument()
    const marks = within(table).getAllByText('Scheduled')
    expect(marks).toHaveLength(1)
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('Scheduled')).toBeInTheDocument() // the scheduled run, first
    expect(within(rows[2]).queryByText('Scheduled')).not.toBeInTheDocument()
  })

  it.each([1440, 390])(
    'shows several runs going at once at %ipx, each with its own row (PLAN-V36 T1-4)',
    async (width) => {
      asWidth(width)
      const discovery = run({ id: '0f3c9a2e-0000-4000-8000-000000000001', mode: 'discovery' })
      const research = run({ id: '5d1b7c44-0000-4000-8000-000000000002' })
      const scheduled = run({
        id: '7c3e9b55-0000-4000-8000-000000000003',
        mode: 'discovery',
        schedule_id: '9a36e57c-67b7-4721-9dfc-7c02f1a0b111',
      })
      mockApi(() => discovery, [scheduled, research, discovery])
      renderWithProviders(<RunsPage />)

      const table = await screen.findByRole('table', { name: 'Runs' })
      expect(await within(table).findByText('7c3e9b55')).toBeInTheDocument()
      expect(within(table).getAllByText('Running')).toHaveLength(3)
      for (const id of ['0f3c9a2e', '5d1b7c44', '7c3e9b55']) {
        expect(within(table).getByText(id)).toBeInTheDocument()
      }
      expect(screen.queryByText(/already going|one run at a time/i)).toBeNull()
    },
  )

  it('says so when there is no run yet', async () => {
    mockApi(() => run(), [])
    renderWithProviders(<RunsPage />)
    expect(await screen.findByRole('heading', { name: 'No runs yet.' })).toBeInTheDocument()
  })
})

// Only an automatic run, one a schedule started, has a goal to report against (PLAN-V20).
const AUTOMATIC = { schedule_id: '99999999-aaaa-bbbb-cccc-dddddddddddd' } as const

describe('the goal of good leads, for an automatic run (PLAN-V16 T3-3, PLAN-V20)', () => {
  const DONE = { ...AUTOMATIC, mode: 'discovery', finished_at: '2026-10-26T04:13:29Z' } as const

  it('a run a person started shows no goal, even one that was asked for 20 before PLAN-V20', async () => {
    mockApi(() =>
      run({
        mode: 'discovery',
        status: 'done',
        finished_at: '2026-10-26T04:13:29Z',
        goal_leads: 20,
        good_leads: 3,
      }),
    )
    renderRun()
    expect(await screen.findByRole('heading', { name: 'How the run went' })).toBeInTheDocument()
    expect(screen.queryByText('good leads found')).not.toBeInTheDocument()
    expect(screen.queryByRole('progressbar', { name: 'Good leads found' })).toBeNull()
  })

  it('running: shows how many good leads it has found of its goal, live', async () => {
    mockApi(() => run({ ...AUTOMATIC, mode: 'discovery', goal_leads: 20 }))
    renderRun()
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    act(() => {
      const source = FakeEventSource.last()
      source.emitOpen()
      source.emitMessage(
        event(1, 'progress', {
          cost_usd: '4.100000',
          web_searches: 40,
          claude_requests: 30,
          counts: {
            ...COUNTS,
            researched: 18,
            by_result: { pass: 9, director_review: 3, watch: 6 },
          },
        }),
      )
    })

    expect(await screen.findByText('12 of 20')).toBeInTheDocument()
    expect(screen.getByText('good leads found')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Good leads found' })).toHaveAttribute(
      'aria-valuetext',
      '12 of 20 good leads found',
    )
    expect(screen.queryByText('It met its goal.')).not.toBeInTheDocument()
  })

  it('met its goal: says so, from the backend count', async () => {
    mockApi(() => run({ ...DONE, status: 'done', goal_leads: 20, good_leads: 20 }))
    renderRun()
    expect(await screen.findByText('20 of 20')).toBeInTheDocument()
    expect(screen.getByText('It met its goal.')).toBeInTheDocument()
  })

  it('ended short: says why once, without the stop reason again', async () => {
    mockApi(() =>
      run({
        ...DONE,
        status: 'done',
        goal_leads: 20,
        good_leads: 12,
        stop_reason: 'Found 12 of 20 leads. It stopped at the run limit (US$20).',
      }),
    )
    renderRun()
    expect(await screen.findByText('12 of 20')).toBeInTheDocument()
    expect(screen.getByText('It stopped at the run limit (US$20).')).toBeInTheDocument()
    expect(screen.queryByText(/Stopped early/)).not.toBeInTheDocument()
    expect(screen.queryByText('It met its goal.')).not.toBeInTheDocument()
  })

  it('ended short with no reason from the backend: says so in plain words', async () => {
    mockApi(() => run({ ...DONE, status: 'cancelled', goal_leads: 20, good_leads: 3 }))
    renderRun()
    expect(await screen.findByText('3 of 20')).toBeInTheDocument()
    expect(screen.getByText('It was stopped before it found them all.')).toBeInTheDocument()
  })

  it('no goal: no goal line, the stop reason as before', async () => {
    mockApi(() =>
      run({
        mode: 'discovery',
        finished_at: '2026-10-26T04:13:29Z',
        status: 'done',
        goal_leads: null,
        stop_reason: 'The run reached its limit',
      }),
    )
    renderRun()
    expect(await screen.findByText(/Stopped early: The run reached its limit/)).toBeInTheDocument()
    expect(screen.queryByText('good leads found')).not.toBeInTheDocument()
  })

  it('says where the leads came from', async () => {
    mockApi(() =>
      run({
        ...DONE,
        status: 'done',
        goal_leads: 20,
        good_leads: 12,
        leads_by_source: { web: 9, property_daily: 2, arealytics: 1 },
      }),
    )
    const { user } = renderRun()
    const panel = await openPanel(user, 'Progress')
    const sources = within(panel).getByRole('list', { name: 'Where the leads came from' })
    expect(
      within(sources)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['The web 9', 'Property Daily 2', 'Arealytics 1'])
  })
})

describe('the run leads, as Levi lists them (PLAN-V16 T3-3)', () => {
  const row = (id: string, company: string, tier: string, score: number, changes = {}) => ({
    id,
    company,
    tier,
    score,
    result: tier === 'C' ? 'watch' : tier === 'discard' ? 'drop' : 'pass',
    confidence: 'medium',
    excluded: null,
    has_property: false,
    city: 'Perth',
    cost_usd: '0.40',
    ...changes,
  })
  const EXCLUDED = {
    reason_id: 'law_firm',
    label: 'A law firm',
    evidence: 'Sample Legal is a law firm.',
    url: null,
    overridden_by: null,
    overridden_at: null,
  }

  it('ranks Tier A and B, then lists the excluded, the watch list and those under 40', async () => {
    const finished = run({ mode: 'discovery', status: 'done', finished_at: '2026-10-26T04:13:29Z' })
    mockApi(() => finished, [finished], {
      '/api/v1/lead-finder/leads': {
        total: 6,
        items: [
          row('11111111-2222-3333-4444-555555555555', 'Sample Energy', 'B', 61),
          row('22222222-2222-3333-4444-555555555555', 'Sample Logistics', 'A', 82),
          row('33333333-2222-3333-4444-555555555555', 'Sample Legal', 'discard', 0, {
            result: 'drop',
            excluded: EXCLUDED,
          }),
          row('44444444-2222-3333-4444-555555555555', 'Sample Insurance', 'C', 47),
          row('55555555-2222-3333-4444-555555555555', 'Sample Retail', 'discard', 22),
          row('66666666-2222-3333-4444-555555555555', 'Sample Defence', 'B', 70, {
            excluded: {
              ...EXCLUDED,
              overridden_by: 'Al-khair',
              overridden_at: '2026-11-15T01:00:00Z',
            },
          }),
        ],
      },
    })
    const { user } = renderRun()

    const panel = within(await openPanel(user, 'Companies from this run'))
    const ranked = await panel.findByRole('table', { name: 'Ranked leads' })
    const names = within(ranked)
      .getAllByRole('row')
      .slice(1)
      .map((tableRow) => within(tableRow).getAllByRole('cell')[0]?.textContent)
    // Best first, and an overridden exclusion is judged like any lead.
    expect(names).toEqual(['Sample Logistics', 'Sample Defence', 'Sample Energy'])

    const excluded = panel.getByRole('table', { name: 'Excluded' })
    expect(within(excluded).getByText('Sample Legal')).toBeInTheDocument()
    expect(within(excluded).getByText('A law firm')).toBeInTheDocument()

    const watch = panel.getByRole('table', { name: 'Watch' })
    expect(within(watch).getByText('Sample Insurance')).toBeInTheDocument()

    // Every company the run researched is listed, so one that scored under 40 is not hidden
    // behind a count (PLAN-V20): a run of weak companies used to look empty.
    const under = panel.getByRole('table', { name: 'Scored under 40' })
    expect(within(under).getByText('Sample Retail')).toBeInTheDocument()
    expect(screen.queryByText(/not listed/)).not.toBeInTheDocument()
  })

  it('lists a run that has only weak companies, none left out', async () => {
    const finished = run({ mode: 'discovery', status: 'done', finished_at: '2026-10-26T04:13:29Z' })
    mockApi(() => finished, [finished], {
      '/api/v1/lead-finder/leads': {
        total: 3,
        items: [
          row('11111111-2222-3333-4444-555555555555', 'Alta', 'discard', 2, { result: 'watch' }),
          row('22222222-2222-3333-4444-555555555555', 'SEC', 'discard', 0, { result: 'watch' }),
          row('33333333-2222-3333-4444-555555555555', 'OpenAsset', 'discard', 0),
        ],
      },
    })
    const { user } = renderRun()

    const panel = await openPanel(user, 'Companies from this run')
    const under = await within(panel).findByRole('table', { name: 'Scored under 40' })
    expect(
      within(under)
        .getAllByRole('row')
        .slice(1)
        .map((tableRow) => within(tableRow).getAllByRole('cell')[0]?.textContent),
    ).toEqual(['Alta', 'SEC', 'OpenAsset'])
  })
})

describe('the sweeps and the top up (PLAN-V21 T3-4)', () => {
  const CAPS = {
    run_cap_usd: '30.00',
    max_companies: 70,
    company_cap_usd: '2.50',
    discovery_cap_usd: '8.00',
  }
  const started = event(1, 'run_started', { mode: 'discovery', caps: CAPS, rules_version: 'r1' })

  async function liveSource() {
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    return FakeEventSource.last()
  }

  it('shows "Sweep 2 of 4: 31 of 50 companies" with a bar while the run searches', async () => {
    mockApi(() => run({ mode: 'discovery' }))
    const { user } = renderRun()
    const source = await liveSource()
    act(() => {
      source.emitOpen()
      source.emitMessage(started)
      source.emitMessage(event(2, 'plan_ready', { slices: 8, companies: 0, labels: [] }))
      source.emitMessage(
        event(3, 'sweep_started', { sweep: 1, of: 4, label: "The signs' own searches" }),
      )
      source.emitMessage(event(4, 'merged', { candidates: 40, unique: 31 }))
      source.emitMessage(event(5, 'sweep_done', { sweep: 1, found: 40, companies: 31, target: 50 }))
      source.emitMessage(
        event(6, 'sweep_started', { sweep: 2, of: 4, label: "Levi's source groups" }),
      )
      // The backend's totals in the middle of a sweep: nothing chosen yet (it is set after the
      // last sweep), so the bar keeps the sweep (PLAN-V21 review, M1)
      source.emitMessage(
        event(7, 'progress', {
          cost_usd: '1.20',
          web_searches: 24,
          claude_requests: 8,
          counts: {
            ...COUNTS,
            slices: 16,
            slices_done: 8,
            candidates: 40,
            unique: 31,
            chosen: 0,
            sweeps: 4,
            sweeps_done: 1,
            target: 50,
          },
        }),
      )
    })

    expect(await screen.findByText('Sweep 2 of 4: 31 of 50 companies')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute(
      'aria-valuenow',
      '62',
    )
    const feed = screen.getByRole('list', { name: 'Run events' })
    expect(
      within(feed).getByText('Sweep 1 done: 40 finds, 31 of 50 companies so far.'),
    ).toBeInTheDocument()
    expect(
      within(feed).getByText("Sweep 2 of 4 started: Levi's source groups."),
    ).toBeInTheDocument()
    // The run merges after every sweep, so the companies after merging grow with each one. The
    // steps are in the Progress panel (PLAN-V36 T3-4), which follows the run while it is open.
    const steps = within(await openPanel(user, 'Progress'))
    expect(steps.getByText(/1 of 4 sweeps, .*31 companies after merging/)).toBeInTheDocument()

    act(() => {
      source.emitMessage(event(8, 'merged', { candidates: 52, unique: 44 }))
      source.emitMessage(event(9, 'sweep_done', { sweep: 2, found: 12, companies: 44, target: 50 }))
    })
    expect(await screen.findByText('Sweep 2 of 4: 44 of 50 companies')).toBeInTheDocument()
    expect(steps.getByText(/2 of 4 sweeps, .*44 companies after merging/)).toBeInTheDocument()
  })

  it("asks for every tier of the run's leads, so its Discards and excluded leads show", async () => {
    const seen = mockApi(() => run({ mode: 'discovery', status: 'done' }))
    const { user } = renderRun()
    // The leads are read when the box's panel opens (PLAN-V36 T3-4)
    await openPanel(user, 'Companies from this run')
    await waitFor(() => {
      expect(seen.gets.some((url) => url.includes('/api/v1/lead-finder/leads?'))).toBe(true)
    })
    const asked = seen.gets.find((url) => url.includes('/api/v1/lead-finder/leads?')) ?? ''
    expect(new URL(asked).searchParams.getAll('tier')).toEqual(['A', 'B', 'C', 'discard', 'none'])
  })

  it('marks the companies the top up added "From HubSpot", in the feed and in its tables', async () => {
    const lead = (id: string, company: string, origin: string) => ({
      id,
      company,
      origin,
      tier: 'B',
      score: 60,
      result: 'pass',
      confidence: 'medium',
      excluded: null,
      has_property: false,
      city: 'Perth',
      cost_usd: '0.40',
    })
    mockApi(() => run({ mode: 'discovery' }), undefined, {
      '/api/v1/lead-finder/leads': {
        total: 2,
        items: [
          lead('11111111-2222-3333-4444-555555555555', 'ABC Logistics', 'hubspot'),
          lead('22222222-2222-3333-4444-555555555555', 'Sample Software', 'web'),
        ],
      },
    })
    const { user } = renderRun()
    const source = await liveSource()
    act(() => {
      source.emitOpen()
      source.emitMessage(started)
      source.emitMessage(event(2, 'sweep_started', { sweep: 4, of: 4, label: 'By area' }))
      source.emitMessage(event(3, 'sweep_done', { sweep: 4, found: 2, companies: 1, target: 2 }))
      source.emitMessage(event(4, 'topped_up', { count: 1, names: ['ABC Logistics'] }))
      source.emitMessage(event(5, 'company_started', { name: 'Sample Software', origin: 'web' }))
      source.emitMessage(event(6, 'company_started', { name: 'ABC Logistics', origin: 'hubspot' }))
      source.emitMessage(
        event(7, 'progress', {
          cost_usd: '1.00',
          web_searches: 32,
          claude_requests: 34,
          counts: {
            ...COUNTS,
            slices: 32,
            slices_done: 32,
            candidates: 2,
            unique: 1,
            chosen: 2,
            target: 2,
            sweeps: 4,
            sweeps_done: 4,
            topped_up: 1,
          },
        }),
      )
    })

    const feed = await screen.findByRole('list', { name: 'Run events' })
    expect(
      await within(feed).findByText(
        'Added 1 company from the HubSpot watchlist, as the searches came up short.',
      ),
    ).toBeInTheDocument()
    expect(within(feed).getByText('Researching ABC Logistics, from HubSpot')).toBeInTheDocument()
    expect(within(feed).getByText('Researching Sample Software')).toBeInTheDocument()
    // Once it has chosen its companies, the bar is the ones researched.
    expect(screen.getByText('0 of 2 companies')).toBeInTheDocument()
    const steps = await openPanel(user, 'Progress')
    expect(
      within(steps).getByText(/2 chosen to research, 1 of them from the HubSpot watchlist\./),
    ).toBeInTheDocument()
    await closePanel(user)

    const panel = await openPanel(user, 'Companies from this run')
    const ranked = await within(panel).findByRole('table', { name: 'Ranked leads' })
    const rows = within(ranked).getAllByRole('row').slice(1)
    const marked = rows.find((tableRow) => within(tableRow).queryByText('ABC Logistics'))
    const plain = rows.find((tableRow) => within(tableRow).queryByText('Sample Software'))
    expect(marked && within(marked).getByText('From HubSpot')).toBeInTheDocument()
    expect(plain && within(plain).queryByText('From HubSpot')).toBeNull()
  })
})
