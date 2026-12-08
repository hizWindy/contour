import { describe, expect, it } from 'vitest'
import type { Run, RunCounts, RunEvent, StepTotal } from '@/api/types'
import { foldRunEvents } from '@/hooks/run-events'
import type { FeedItem } from '@/hooks/run-events'
import {
  costSplit,
  NO_REASON_IN_LOG,
  runSubject,
  runTally,
  setupLines,
  skipReasons,
  tallyLine,
  timingLines,
} from './details-data'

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
    id: 'e76653d8-e52f-4ca1-880e-62b5af1e2c8c',
    app: 'lead_finder',
    mode: 'discovery',
    status: 'done',
    params: {},
    caps: {
      run_cap_usd: '20.00',
      max_companies: 20,
      company_cap_usd: '2.50',
      discovery_cap_usd: '8.00',
    },
    rules_version: 'r1',
    prompt_versions: 'p1',
    cost_usd: '5.178920',
    web_searches: 204,
    claude_requests: 67,
    counts: COUNTS,
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    waiting_ahead: null,
    cancel_requested_at: null,
    created_at: '2026-10-27T03:40:00Z',
    started_at: '2026-10-27T03:40:10Z',
    finished_at: '2026-10-27T03:53:38Z',
    goal_leads: null,
    good_leads: 0,
    leads_by_source: { web: 0, property_daily: 0, arealytics: 0 },
    ...changes,
  }
}

const TRIGGERS = new Map([
  ['lease_ending', 'Lease ending in 1 to 3 years'],
  ['fast_growth', 'Fast growth'],
])

function value(lines: { label: string; value: string }[], label: string): string | undefined {
  return lines.find((line) => line.label === label)?.value
}

/** One step's requests, summed by the server. */
function step(name: string, cost: string, requests = 1): StepTotal {
  return { step: name, cost_usd: cost, requests, web_searches: 0 }
}

describe('what a run was asked to do', () => {
  it('names the cities with their area, the signs by their label, and the limits', () => {
    const lines = setupLines(
      run({
        params: {
          cities: ['Melbourne', 'Perth'],
          area: { Melbourne: 'cbd' },
          triggers: ['lease_ending', 'fast_growth', 'new_ceo'],
          since_days: 30,
        },
      }),
      { triggers: TRIGGERS },
    )
    expect(value(lines, 'Kind')).toBe('Find new leads')
    expect(value(lines, 'Cities')).toBe('Melbourne (CBD), Perth')
    // A sign this build has no label for shows its id rather than disappearing.
    expect(value(lines, 'Signs')).toBe('Lease ending in 1 to 3 years; Fast growth; new_ceo')
    expect(value(lines, 'How far back')).toBe('Last 30 days')
    expect(value(lines, 'Limits')).toBe(
      'run US$20.00, each company US$2.50, finding companies US$8.00, up to 20 companies',
    )
  })

  it('says 6 months for a run that looked 180 days back (PLAN-V21 T3-2)', () => {
    const back = (days: number) =>
      value(
        setupLines(run({ params: { since_days: days } }), { triggers: TRIGGERS }),
        'How far back',
      )
    expect(back(180)).toBe('Last 6 months')
    expect(back(90)).toBe('Last 90 days')
    expect(back(7)).toBe('Last 7 days')
  })

  it('says how many companies a run aimed for, and the top up only for an old run that asked (PLAN-V27)', () => {
    const asked = setupLines(run({ params: { target_companies: 50, top_up: true } }), {
      triggers: TRIGGERS,
    })
    expect(value(asked, 'How many companies')).toBe('50 companies')
    expect(value(asked, 'Top up from HubSpot')).toBe('Yes, if the searches come up short')
    const off = setupLines(run({ params: { target_companies: 25, top_up: false } }), {
      triggers: TRIGGERS,
    })
    expect(value(off, 'Top up from HubSpot')).toBeUndefined() // a run since PLAN-V27 never tops up
    // An automatic run has no target, so neither line shows.
    const automatic = setupLines(run({ params: {} }), { triggers: TRIGGERS })
    expect(value(automatic, 'How many companies')).toBeUndefined()
    expect(value(automatic, 'Top up from HubSpot')).toBeUndefined()
  })

  it('lists the companies of a typed run, and says when it was a re-check', () => {
    const lines = setupLines(
      run({
        mode: 'company',
        params: {
          companies: [{ name: 'Acme Software', city: 'Melbourne' }, { name: 'KBR' }],
          recheck: true,
        },
      }),
      { triggers: TRIGGERS },
    )
    expect(value(lines, 'Kind')).toBe('Companies by name')
    expect(value(lines, 'Companies asked for')).toBe('Acme Software, KBR')
    expect(value(lines, 'Re-check')).toMatch(/^Yes/)
    expect(value(lines, 'Limits')).not.toContain('finding companies')
  })

  it('describes the watchlist options', () => {
    const lines = setupLines(
      run({ mode: 'watchlist', params: { watchlist: { include_director: true, limit: 5 } } }),
      { triggers: TRIGGERS },
    )
    expect(value(lines, 'Watchlist')).toBe(
      'likely office companies only, includes Director review, at most 5 companies',
    )
  })

  it('skips what it cannot read instead of breaking', () => {
    const lines = setupLines(
      run({ params: { cities: 'Melbourne', triggers: [3], since_days: '30' } }),
      {
        triggers: TRIGGERS,
      },
    )
    expect(lines.map((line) => line.label)).toEqual(['Kind', 'Limits'])
  })
})

describe('when a run ran', () => {
  it('gives the start, the end and how long it took', () => {
    const lines = timingLines(run())
    expect(value(lines, 'Started')).toBe('27 Oct 2026, 2:40 pm')
    expect(value(lines, 'Finished')).toBe('27 Oct 2026, 2:53 pm')
    expect(value(lines, 'Took')).toBe('13 min 28 s')
  })

  it('says when a schedule started the run, and says nothing when a person did', () => {
    const scheduled = timingLines(run({ schedule_id: '9a36e57c-67b7-4721-9dfc-7c02f1a0b111' }))
    expect(value(scheduled, 'Started by')).toBe('A schedule')
    expect(value(timingLines(run()), 'Started by')).toBeUndefined()
  })

  it('counts a running run up to now, and says how often it was resumed', () => {
    const lines = timingLines(
      run({ finished_at: null, counts: { ...COUNTS, resumes: 2 } }),
      new Date('2026-10-27T03:42:10Z'),
    )
    expect(value(lines, 'Running for')).toBe('2 min')
    expect(value(lines, 'Finished')).toBeUndefined()
    expect(value(lines, 'Resumed')).toBe('2 times')
  })
})

describe('where the money went', () => {
  it('splits finding companies from researching them, with the average per company', () => {
    const split = costSplit(
      [
        step('discover:lease_ending:Melbourne', '0.14'),
        step('discover:fast_growth:Perth', '0.11'),
        step('search:property', '0.20'),
        step('search:people', '0.10'),
        step('extract', '0.05'),
      ],
      2,
    )
    expect(split).toEqual({
      finding: '0.25',
      findingRequests: 2,
      researching: '0.35',
      researchingRequests: 3,
      perCompany: '0.175',
    })
  })

  it('gives no average before any company is researched', () => {
    expect(costSplit([step('discover:x', '0.1')], 0).perCompany).toBeNull()
  })

  it("covers every request the server summed: all 329 of a run's 329 (PLAN-V36 T3-3)", () => {
    const steps = [step('discover', '1.45', 29), step('extract', '3.00', 150)]
    steps.push(step('search:property', '15.00', 150))
    const split = costSplit(steps, 40)
    expect(split.findingRequests + split.researchingRequests).toBe(329)
    expect([split.finding, split.researching, split.perCompany]).toEqual(['1.45', '18', '0.45'])
  })
})

const EMPTY: RunCounts = { ...COUNTS }

describe('the line that adds up (PLAN-V36 T3-3)', () => {
  /** Every part but Good leads adds up to Found. */
  function addsUp(counts: RunCounts, ended: boolean) {
    const [found, ...rest] = runTally(counts, ended, 0).parts
    const parts = rest.filter((part) => part.label !== 'Good leads')
    return found.value === parts.reduce((sum, part) => sum + part.value, 0)
  }

  it('says Found, Left out, Researched and Good leads, as on 8 Dec, so they add up', () => {
    // 8 Dec: Found 72, Researched 51, Skipped 33. 12 of the 33 were finds that searching set
    // aside before merging, which aren't companies, so they are named apart.
    const counts = {
      ...EMPTY,
      candidates: 90,
      unique: 72,
      chosen: 51,
      found: 72,
      left_out: 21,
      skipped: 33,
      researched: 51,
      by_result: { pass: 5, director_review: 2, watch: 30, drop: 14 },
    }
    const tally = runTally(counts, true, 7)
    expect(tallyLine(tally)).toBe('Found 72 · Left out 21 · Researched 51 · Good leads 7')
    expect(tally.setAside).toBe(12)
    expect(addsUp(counts, true)).toBe(true)
  })

  it('names the failed, and the waiting while it runs, so the line still adds up', () => {
    const counts = { ...EMPTY, found: 60, left_out: 18, chosen: 42, researched: 30, failed: 2 }
    expect(tallyLine(runTally(counts, false, 4))).toBe(
      'Found 60 · Left out 18 · Researched 30 · Failed 2 · Waiting 10 · Good leads 4',
    )
    expect(addsUp(counts, false)).toBe(true)
    // Once it has ended, those it never reached are "Not researched"
    expect(tallyLine(runTally(counts, true, 4))).toContain('Not researched 10')
    expect(addsUp(counts, true)).toBe(true)
  })

  it('counts a failed company saved as a lead anyway once, as failed', () => {
    const counts = {
      ...EMPTY,
      found: 5,
      left_out: 0,
      chosen: 5,
      researched: 5,
      failed: 1,
      failed_saved: 1,
    }
    expect(tallyLine(runTally(counts, true, 2))).toBe(
      'Found 5 · Left out 0 · Researched 4 · Failed 1 · Good leads 2',
    )
  })

  it("counts a lead linked from another run (Part 1's claim) as researched, once", () => {
    // Two companies: one researched here, one another run researched a moment before
    const events = [
      { seq: 1, type: 'company_done', data: { name: 'Northwind', result: 'pass', score: 80 } },
      {
        seq: 2,
        type: 'company_done',
        data: { name: 'ABC Logistics', result: 'watch', score: 55, by_run: 'another-run' },
      },
      {
        seq: 3,
        type: 'progress',
        data: {
          cost_usd: '0.40',
          counts: {
            ...EMPTY,
            found: 2,
            left_out: 0,
            chosen: 2,
            researched: 2,
            by_result: { pass: 1, watch: 1 },
          },
        },
      },
    ].map((event) => ({ ...event, created_at: '2026-12-08T01:10:00Z' }) as unknown as RunEvent)
    const state = foldRunEvents(events)
    expect(state.feed.map((item) => item.message)).toContain(
      'ABC Logistics: researched by another run a moment ago.',
    )
    const tally = runTally(state.counts, false, 1)
    expect(tallyLine(tally)).toBe('Found 2 · Left out 0 · Researched 2 · Good leads 1')
    expect(addsUp(state.counts, false)).toBe(true)
  })

  it('reads a run from before PLAN-V36 from its merge and its choice', () => {
    const counts = { ...EMPTY, unique: 72, chosen: 51, skipped: 33, researched: 51 }
    const tally = runTally(counts, true, 7)
    expect(tallyLine(tally)).toBe('Found 72 · Left out 21 · Researched 51 · Good leads 7')
    expect(tally.setAside).toBeNull()
    expect(addsUp(counts, true)).toBe(true)
  })

  it('says only what it has found so far while discovery is still searching', () => {
    const tally = runTally({ ...EMPTY, slices: 9, candidates: 14, unique: 11 }, false, 0)
    expect(tally.deciding).toBe(true)
    expect(tallyLine(tally)).toBe('Found so far 11')
    expect(runTally(EMPTY, false, 0).parts).toEqual([])
  })
})

describe('what a run across Australia was asked to do (PLAN-V16 T3-3)', () => {
  it('says all of Australia and where it looked, and no longer how many leads (PLAN-V20)', () => {
    const lines = setupLines(
      run({
        mode: 'discovery',
        params: {
          cities: ['Australia'],
          triggers: ['lease_ending'],
          goal_leads: 20,
          sources: ['arealytics', 'web'],
        },
      }),
      { triggers: TRIGGERS },
    )
    expect(value(lines, 'Where')).toBe('All of Australia')
    expect(value(lines, 'Cities')).toBeUndefined()
    expect(value(lines, 'How many leads')).toBeUndefined() // an old run's goal is not shown
    expect(value(lines, 'Where to look')).toBe('The web, Arealytics')
  })

  it('leaves out the sources when the run had none', () => {
    const lines = setupLines(run({ params: { cities: ['Perth'] } }), { triggers: TRIGGERS })
    expect(value(lines, 'How many leads')).toBeUndefined()
    expect(value(lines, 'Where to look')).toBeUndefined()
  })
})

describe("what a run works on, after the AI working piece's verb (PLAN-V31 T2-3)", () => {
  it('names it as the top bar does', () => {
    expect(runSubject(run({ mode: 'discovery', params: { cities: ['Perth'] } }))).toBe(
      'new leads in Perth',
    )
    expect(
      runSubject(
        run({ mode: 'discovery', params: { cities: ['Melbourne', 'Perth', 'Australia'] } }),
      ),
    ).toBe('new leads in Melbourne, Perth and the rest of Australia')
    expect(runSubject(run({ mode: 'discovery', params: {} }))).toBe('new leads')
    expect(
      runSubject(
        run({
          mode: 'company',
          params: { companies: [{ name: 'Northwind' }, { name: 'Sample Logistics Pty Ltd' }, {}] },
        }),
      ),
    ).toBe('Northwind and 1 more')
    expect(
      runSubject(run({ mode: 'company', params: { companies: [{ name: ' Northwind ' }] } })),
    ).toBe('Northwind')
    expect(runSubject(run({ mode: 'company', params: {} }))).toBe('companies by name')
    expect(runSubject(run({ mode: 'watchlist' }))).toBe('the HubSpot watchlist')
    expect(runSubject(run({ mode: 'testset' }))).toBe('the test set')
    expect(runSubject(run({ mode: 'something new' }))).toBe('a Lead Finder run')
  })

  it('says all of Australia for a search across Australia alone, as its setup does', () => {
    expect(runSubject(run({ mode: 'discovery', params: { cities: ['Australia'] } }))).toBe(
      'new leads in all of Australia',
    )
  })
})

describe('skipReasons', () => {
  function skipped(seq: number, reason: string, count = 1): FeedItem {
    return {
      seq,
      type: 'company_skipped',
      at: '2026-12-08T03:00:00Z',
      tone: 'info',
      message: `Northwind: ${reason}`,
      event: {
        seq,
        type: 'company_skipped',
        at: '2026-12-08T03:00:00Z',
        data: { reason, count },
      } as unknown as FeedItem['event'],
    }
  }

  it("adds up to the run's Left out when the log holds fewer, like a stopped run", () => {
    // A stopped run: the live HubSpot check's 2 hits are counted, but said only at the end.
    const feed = [skipped(1, 'Already in HubSpot', 3), skipped(2, 'Past the lead stage')]
    const { leftOut } = skipReasons(feed, 6)
    expect(leftOut).toEqual([
      { reason: 'Already in HubSpot', count: 3 },
      { reason: 'Past the lead stage', count: 1 },
      { reason: NO_REASON_IN_LOG, count: 2 },
    ])
  })

  it('adds no row when the log already adds up, or for a run from before PLAN-V36', () => {
    const feed = [skipped(1, 'Already in HubSpot', 3)]
    expect(skipReasons(feed, 3).leftOut).toEqual([{ reason: 'Already in HubSpot', count: 3 }])
    expect(skipReasons(feed, null).leftOut).toEqual([{ reason: 'Already in HubSpot', count: 3 }])
    expect(skipReasons(feed).leftOut).toEqual([{ reason: 'Already in HubSpot', count: 3 }])
  })
})
