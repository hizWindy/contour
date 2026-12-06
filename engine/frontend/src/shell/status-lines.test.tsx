/**
 * Each project's status line (PLAN-V33 T5-1, choice 33), drawn as Home draws it: the module's
 * `summary`, loaded late with its own room. Its facts in order, one and many, "Nothing new", a
 * fact that can't say skipped and no line when it leaves nothing (T5-5), only what the person may
 * see, and nothing that asks Claude. Made-up names only: Northwind, Jo Sample.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { meeting, TEST_NOW, today } from '@/apps/assistant/today/fixtures'
import { noPicks, picksPage, THREE_PICKS } from '@/apps/research/test-accounts'
import { reportPage, reportRow, runningRow, signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { MODULES } from '@/modules'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'

const ROUTES = {
  facets: '/api/v1/lead-finder/leads/facets',
  picks: '/api/v1/companies/accounts/picks',
  preps: '/api/v1/companies/preps/today',
  reports: '/api/v1/companies/research/reports',
  deals: '/api/v1/companies/deals',
  today: '/api/v1/companies/assistant/today',
  dashboards: '/api/v1/dashboards',
} as const

const EVERY_TICK: Feature[] = [
  'lead_finder.results',
  'companies.companies',
  'companies.call_prep',
  'companies.research',
  'companies.deals',
  'companies.call_logs',
  'companies.meetings',
  'dashboards.overview',
  'dashboards.bd',
]

const JO = signedInAs('staff', EVERY_TICK)

function facets(pass: number, review: number, watch = 30) {
  return {
    result: [
      { value: 'pass', count: pass },
      { value: 'director_review', count: review },
      { value: 'watch', count: watch },
    ],
    trigger: [],
  }
}

function deals(total: number) {
  return { items: [], total, limit: 1, offset: 0 }
}

function reporting(
  modules: Array<{ key: string; name?: string | null; value?: string | null; word?: string }>,
) {
  return {
    modules: modules.map(({ key, name = null, value = null, word }) => ({
      key,
      title: key === 'overview' ? 'Overview' : 'BD pipeline',
      question: 'Are we booking enough first meetings?',
      amber: 0,
      starred: false,
      headline_name: name,
      headline_value: value,
      status: word ? 'behind' : null,
      status_word: word ?? null,
    })),
  }
}

/** Why the picks are empty while My accounts' scan is off: the normal state until it is on. */
const SCAN_OFF =
  'Your accounts are picked once a month, and the monthly scan is off for now. Your Platform admin can switch it on in Admin, Schedules.'

function failed() {
  return Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 })
}

/** The project's status line, as Home draws it. */
function renderLine(id: string, signIn: SignIn = JO) {
  const Summary = MODULES.find((app) => app.id === id)?.summary
  if (!Summary) throw new Error(`${id} has no status line`)
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  renderWithProviders(
    <div data-testid={`line-${id}`}>
      <Summary />
    </div>,
    { queryClient },
  )
  return () => screen.getByTestId(`line-${id}`)
}

/** Waits for the line to say `words`, then checks its bold part. */
async function expectLine(line: () => HTMLElement, words: string, bold?: string) {
  await waitFor(() => {
    expect(line()).toHaveTextContent(words)
  })
  if (bold) expect(within(line()).getByText(bold).tagName).toBe('STRONG')
}

/** Waits until every read has answered, then checks there is no line at all. */
async function expectNoLine(line: () => HTMLElement, calls: Call[], reads: number) {
  await waitFor(() => {
    expect(calls).toHaveLength(reads)
  })
  await waitFor(() => {
    expect(line()).toBeEmptyDOMElement()
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the Lead Finder’s line', () => {
  it('counts the good leads, a Pass or a Director review, as its card does', async () => {
    mockApi({ [ROUTES.facets]: facets(4, 5) })
    await expectLine(renderLine('lead-finder'), '9 leads worth a look', '9 leads')
  })

  it('reads right for one lead', async () => {
    mockApi({ [ROUTES.facets]: facets(1, 0) })
    await expectLine(renderLine('lead-finder'), '1 lead worth a look', '1 lead')
  })

  it('says "Nothing new" with no good lead', async () => {
    mockApi({ [ROUTES.facets]: facets(0, 0) })
    await expectLine(renderLine('lead-finder'), 'Nothing new')
  })

  it('shows nothing, and asks for nothing, without the Results tick', async () => {
    const calls = mockApi({ [ROUTES.facets]: facets(4, 5) })
    const line = renderLine('lead-finder', signedInAs('staff', ['lead_finder.start_run']))
    await expectNoLine(line, calls, 0)
  })

  it('shows its name and arrow only (no line) when the leads can’t be read', async () => {
    const calls = mockApi({ [ROUTES.facets]: failed })
    await expectNoLine(renderLine('lead-finder'), calls, 1)
  })
})

describe('Companies’ line', () => {
  it('says the picks’ total first, with the Research tick', async () => {
    mockApi({
      [ROUTES.picks]: picksPage(THREE_PICKS, { total: 12 }),
      [ROUTES.preps]: [{ id: 1 }],
    })
    await expectLine(renderLine('companies'), '12 accounts worth a call this month', '12 accounts')
  })

  it('then the calls prepped today', async () => {
    mockApi({
      [ROUTES.picks]: picksPage([], { total: 0 }),
      [ROUTES.preps]: [{ id: 1 }, { id: 2 }, { id: 3 }],
    })
    await expectLine(renderLine('companies'), '3 calls prepped today', '3 calls')
  })

  it('leaves the picks out without the Research tick, and never asks for them', async () => {
    const calls = mockApi({
      [ROUTES.picks]: picksPage(THREE_PICKS, { total: 12 }),
      [ROUTES.preps]: [{ id: 1 }],
    })
    const line = renderLine(
      'companies',
      signedInAs('staff', ['companies.companies', 'companies.call_prep']),
    )
    await expectLine(line, '1 call prepped today', '1 call')
    expect(calls.map((call) => call.path)).toEqual([ROUTES.preps])
  })

  it('has no line for someone with neither tick', async () => {
    const calls = mockApi({})
    await expectNoLine(
      renderLine('companies', signedInAs('staff', ['companies.companies'])),
      calls,
      0,
    )
  })

  it('says "Nothing new" with none of either', async () => {
    mockApi({ [ROUTES.picks]: picksPage([], { total: 0 }), [ROUTES.preps]: [] })
    await expectLine(renderLine('companies'), 'Nothing new')
  })

  it('skips the picks when they can’t be read, and says the calls prepped today (T5-5)', async () => {
    mockApi({ [ROUTES.picks]: failed, [ROUTES.preps]: [{ id: 1 }] })
    await expectLine(renderLine('companies'), '1 call prepped today', '1 call')
  })

  it('has no line, never "Nothing new", when the picks can’t be read and none is prepped', async () => {
    const calls = mockApi({ [ROUTES.picks]: failed, [ROUTES.preps]: [] })
    await expectNoLine(renderLine('companies'), calls, 2)
  })

  it('skips the picks when they say why there are none, as with the scan off (T5-5)', async () => {
    mockApi({
      [ROUTES.picks]: noPicks(SCAN_OFF),
      [ROUTES.preps]: [{ id: 1 }, { id: 2 }, { id: 3 }],
    })
    await expectLine(renderLine('companies'), '3 calls prepped today', '3 calls')
  })

  it('has no line, never "Nothing new", when the picks say why and none is prepped (T5-5)', async () => {
    const calls = mockApi({ [ROUTES.picks]: noPicks(SCAN_OFF), [ROUTES.preps]: [] })
    await expectNoLine(renderLine('companies'), calls, 2)
  })
})

describe('Research’s line', () => {
  it('says the reports being written first', async () => {
    mockApi({ [ROUTES.reports]: reportPage([runningRow(), reportRow()]) })
    await expectLine(renderLine('research'), '1 report being written', '1 report')
  })

  it('then the reports done in the last 7 days', async () => {
    const twoDaysAgo = new Date(TEST_NOW.getTime() - 2 * 86_400_000).toISOString()
    const sixDaysAgo = new Date(TEST_NOW.getTime() - 6 * 86_400_000).toISOString()
    const eightDaysAgo = new Date(TEST_NOW.getTime() - 8 * 86_400_000).toISOString()
    mockApi({
      [ROUTES.reports]: reportPage([
        reportRow({ id: 'a', finished_at: twoDaysAgo }),
        reportRow({ id: 'b', finished_at: sixDaysAgo }),
        reportRow({ id: 'c', finished_at: eightDaysAgo }),
        reportRow({ id: 'd', status: 'failed', finished_at: twoDaysAgo }),
      ]),
    })
    await expectLine(renderLine('research'), '2 reports ready this week', '2 reports')
  })

  it('says "Nothing new" when the reports done are older than a week', async () => {
    const old = new Date(TEST_NOW.getTime() - 8 * 86_400_000).toISOString()
    mockApi({ [ROUTES.reports]: reportPage([reportRow({ finished_at: old })]) })
    await expectLine(renderLine('research'), 'Nothing new')
  })

  it('shows nothing, and asks for nothing, without the Research tick', async () => {
    const calls = mockApi({ [ROUTES.reports]: reportPage([runningRow()]) })
    await expectNoLine(renderLine('research', signedInAs('staff', ['companies.deals'])), calls, 0)
  })

  it('has no line when the reports can’t be read', async () => {
    const calls = mockApi({ [ROUTES.reports]: failed })
    await expectNoLine(renderLine('research'), calls, 1)
  })
})

describe('Deals’ line', () => {
  it('counts my open deals with no next step, from one row and the list’s total', async () => {
    const calls = mockApi({ [ROUTES.deals]: deals(2) })
    await expectLine(renderLine('deals'), '2 deals need a next step', '2 deals')
    const [asked] = calls
    expect(asked?.path).toBe(ROUTES.deals)
    expect(Object.fromEntries(new URLSearchParams(asked?.search))).toEqual({
      owner: 'me',
      flag: 'no_next_step',
      limit: '1',
    })
  })

  it('reads right for one deal', async () => {
    mockApi({ [ROUTES.deals]: deals(1) })
    await expectLine(renderLine('deals'), '1 deal needs a next step', '1 deal')
  })

  it('says "Nothing new" with none', async () => {
    mockApi({ [ROUTES.deals]: deals(0) })
    await expectLine(renderLine('deals'), 'Nothing new')
  })

  it('shows nothing, and asks for nothing, without the Deals tick', async () => {
    const calls = mockApi({ [ROUTES.deals]: deals(2) })
    await expectNoLine(renderLine('deals', signedInAs('staff', ['companies.research'])), calls, 0)
  })

  it('has no line when the deals can’t be read', async () => {
    const calls = mockApi({ [ROUTES.deals]: failed })
    await expectNoLine(renderLine('deals'), calls, 1)
  })

  it('has no line, never "Nothing new", when the list says why it is empty (T5-5)', async () => {
    const calls = mockApi({
      [ROUTES.deals]: {
        ...deals(0),
        sentence:
          "Your account isn't linked to a HubSpot owner yet, so Me is empty. Everyone shows all active deals.",
      },
    })
    await expectNoLine(renderLine('deals'), calls, 1)
  })
})

describe('the Assistant’s line', () => {
  /** A meeting today with its pre-read sent, so only the calls and meetings count. */
  const sent = {
    id: '0f3c9a2e-1111-2222-3333-444444444444',
    status: 'sent' as const,
    sent_at: '2026-11-18T09:00:00+11:00',
    sent_count: 2,
    sent_names: ['Jo Sample'],
  }

  it('says the calls to confirm first', async () => {
    mockApi({ [ROUTES.today]: today({ calls: { to_confirm: 2, needs_look: 1 } }) })
    await expectLine(renderLine('assistant'), '2 calls to confirm', '2 calls')
  })

  it('then the pre-reads to fill: today’s and tomorrow’s meetings whose pre-read isn’t sent', async () => {
    mockApi({ [ROUTES.today]: today({ calls: { to_confirm: 0, needs_look: 0 } }) })
    await expectLine(renderLine('assistant'), '2 pre-reads to fill', '2 pre-reads')
  })

  it('then the meetings today', async () => {
    const day: Today = today({
      calls: { to_confirm: 0, needs_look: 0 },
      meetings: [meeting({ form: sent })],
    })
    mockApi({ [ROUTES.today]: day })
    await expectLine(renderLine('assistant'), '1 meeting today', '1 meeting')
  })

  it('leaves out a part this person doesn’t see', async () => {
    mockApi({
      [ROUTES.today]: today({
        parts: ['tasks', 'meetings'],
        calls: { to_confirm: 4, needs_look: 0 },
      }),
    })
    await expectLine(renderLine('assistant'), '2 pre-reads to fill')
  })

  it('says "Nothing new" on a clear day', async () => {
    mockApi({
      [ROUTES.today]: today({ calls: { to_confirm: 0, needs_look: 0 }, meetings: [] }),
    })
    await expectLine(renderLine('assistant'), 'Nothing new')
  })

  it('shows nothing, and asks for nothing, without the Call logs or the Meetings tick', async () => {
    const calls = mockApi({ [ROUTES.today]: today() })
    await expectNoLine(renderLine('assistant', signedInAs('staff', ['companies.deals'])), calls, 0)
  })

  it('has no line when Today can’t be read', async () => {
    const calls = mockApi({ [ROUTES.today]: failed })
    await expectNoLine(renderLine('assistant'), calls, 1)
  })
})

describe('Reporting’s line', () => {
  it('is the first line its Home card shows: the headline, its number in bold, and its status', async () => {
    mockApi({
      [ROUTES.dashboards]: reporting([
        { key: 'overview', name: 'First meetings booked', value: '12', word: 'Behind' },
        { key: 'bd', name: 'Calls this week', value: '40' },
      ]),
    })
    const line = renderLine('dashboards')
    await expectLine(line, 'First meetings booked: 12 · , Behind', '12')
    // Its status has its icon before its word, as every status does (hidden from a screen reader).
    const icon = line().querySelector('svg[data-status="behind"]')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('skips a report this person may not open, or one with no number just now', async () => {
    mockApi({
      [ROUTES.dashboards]: reporting([
        { key: 'overview', name: null, value: null },
        { key: 'bd', name: 'Calls this week', value: '40' },
      ]),
    })
    await expectLine(renderLine('dashboards'), 'Calls this week: 40', '40')
  })

  it('has no line with no report this person may open', async () => {
    const calls = mockApi({
      [ROUTES.dashboards]: reporting([{ key: 'bd', name: 'Calls this week', value: '40' }]),
    })
    await expectNoLine(
      renderLine('dashboards', signedInAs('staff', ['dashboards.overview'])),
      calls,
      1,
    )
  })

  it('has no line when the list can’t be read', async () => {
    const calls = mockApi({ [ROUTES.dashboards]: failed })
    await expectNoLine(renderLine('dashboards'), calls, 1)
  })
})

describe('the six lines together', () => {
  it('ask Claude nothing: each is one free read of our own data', async () => {
    const calls = mockApi({
      [ROUTES.facets]: facets(4, 5),
      [ROUTES.picks]: picksPage(THREE_PICKS, { total: 12 }),
      [ROUTES.preps]: [],
      [ROUTES.reports]: reportPage([runningRow()]),
      [ROUTES.deals]: deals(2),
      [ROUTES.today]: today(),
      [ROUTES.dashboards]: reporting([
        { key: 'overview', name: 'First meetings booked', value: '12', word: 'Behind' },
      ]),
    })
    const lines = ['lead-finder', 'companies', 'research', 'deals', 'assistant', 'dashboards'].map(
      (id) => renderLine(id),
    )
    for (const line of lines) {
      await waitFor(() => {
        expect(line().querySelector('[data-slot="status-line"]')).not.toBeNull()
      })
    }
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
    expect(new Set(calls.map((call) => call.path))).toEqual(new Set(Object.values(ROUTES)))
  })
})
