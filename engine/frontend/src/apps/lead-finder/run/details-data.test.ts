import { describe, expect, it } from 'vitest'
import type { Run, SearchOut } from '@/api/types'
import { costSplit, logIsPartial, runSubject, setupLines, timingLines } from './details-data'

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

function search(step: string, cost: string): SearchOut {
  return { step, cost_usd: cost } as SearchOut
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
        search('discover:lease_ending:Melbourne', '0.14'),
        search('discover:fast_growth:Perth', '0.11'),
        search('search:property', '0.20'),
        search('search:people', '0.10'),
        search('extract', '0.05'),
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
    expect(costSplit([search('discover:x', '0.1')], 0).perCompany).toBeNull()
  })

  it('says when the log page holds fewer requests than the run made', () => {
    expect(logIsPartial([search('extract', '1')], 250)).toBe(true)
    expect(logIsPartial([search('extract', '1')], 1)).toBe(false)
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
