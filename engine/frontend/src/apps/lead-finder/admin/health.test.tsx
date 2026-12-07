/**
 * Admin, Health (PLAN-V13 T1-6): one row per system, problems first, what to do next, "Check
 * again", and the API's last hour as a small table. Core Signal's row (PLAN-V30 T1-2) in each of
 * its states, with the backend's own words: off, OK, look soon (amber) and each problem. The
 * "Outlook calendar" row (PLAN-V35 T6-2) in each of its states too.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { EndpointTraffic, HealthDetails, SystemCheck } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import AdminHealthTab from './health'
import { STATES, sortChecks, systemsSummary } from './health-states'

const AT = '2026-11-10T19:02:00Z' // 6:02 am in Melbourne

function check(id: SystemCheck['id'], name: string, extra: Partial<SystemCheck> = {}): SystemCheck {
  return {
    id,
    name,
    state: 'ok',
    sentence: 'Fine.',
    next_step: null,
    took_ms: 40,
    checked_at: AT,
    ...extra,
  }
}

function endpoint(path: string, extra: Partial<EndpointTraffic> = {}): EndpointTraffic {
  return {
    method: 'GET',
    path,
    requests: 10,
    errors: 0,
    unavailable: 0,
    refused: 0,
    average_ms: 20,
    slowest_ms: 80,
    last_error_at: null,
    last_error_status: null,
    ...extra,
  }
}

function details(extra: Partial<HealthDetails> = {}): HealthDetails {
  return {
    checked_at: AT,
    fresh_until: '2026-11-10T19:03:00Z',
    checks: [
      check('database', 'Database', { sentence: 'It answers. pgvector 0.8.1, migration 0014.' }),
      check('claude', 'Claude', { sentence: 'Key works.' }),
      check('hubspot', 'HubSpot', {
        state: 'problem',
        sentence: 'No sync has finished yet.',
        next_step: 'Start one on the HubSpot tab.',
        took_ms: 1830,
      }),
      check('email', 'Email', {
        state: 'off',
        sentence: 'Emails are written to the backend log, not sent.',
        next_step: 'To send them, set EMAIL_PROVIDER=resend.',
      }),
    ],
    schedules: [],
    api: {
      since: '2026-11-10T18:02:00Z',
      requests: 312,
      errors: 2,
      unavailable: 0,
      endpoints: [
        endpoint('/api/v1/runs/{run_id}', {
          errors: 2,
          requests: 40,
          last_error_at: AT,
          last_error_status: 500,
        }),
        endpoint('/api/v1/companies', { slowest_ms: 840 }),
        ...Array.from({ length: 8 }, (_, index) => endpoint(`/api/v1/other/${String(index)}`)),
      ],
    },
    ...extra,
  }
}

describe('Admin, Health', () => {
  it('lists problems first, then what is off, then what is fine', () => {
    expect(sortChecks(details().checks).map((item) => item.id)).toEqual([
      'hubspot',
      'email',
      'database',
      'claude',
    ])
  })

  it('puts a system to look at soon after the problems, and never counts it as one (PLAN-V30)', async () => {
    const watching = details({
      checks: [
        check('coresignal', 'Core Signal', {
          state: 'watch',
          sentence: "Working. 1,640 used of 2,000 this month: 82% of the month's budget.",
          next_step: 'Paid reads stop at 2,000 credits until 1 Jan.',
        }),
        ...details().checks,
      ],
    })
    expect(sortChecks(watching.checks).map((item) => item.id)).toEqual([
      'hubspot',
      'coresignal',
      'email',
      'database',
      'claude',
    ])
    mockApi({ '/api/v1/health/details': watching })
    renderWithProviders(<AdminHealthTab />)
    const systems = await screen.findByRole('list', { name: 'Systems' })
    expect(
      within(systems).getByRole('listitem', { name: 'Core Signal: Look soon' }),
    ).toBeInTheDocument()
    // HubSpot's problem needs you; Core Signal is only to look at soon.
    expect(
      screen.getByText('Checked at 6:02 am. 1 system needs you. 1 system to look at soon.'),
    ).toBeInTheDocument()
  })

  it('says what needs you, then what to look at soon', () => {
    const watch = check('coresignal', 'Core Signal', { state: 'watch' })
    const problem = check('hubspot', 'HubSpot', { state: 'problem' })
    expect(systemsSummary([check('database', 'Database')])).toBe('Nothing needs you.')
    expect(systemsSummary([watch])).toBe('Nothing needs you. 1 system to look at soon.')
    expect(systemsSummary([problem, { ...problem, id: 'email' }, watch])).toBe(
      '2 systems need you. 1 system to look at soon.',
    )
  })

  it('shows each system with an icon and a word, the sentence, the time and what to do next', async () => {
    mockApi({ '/api/v1/health/details': details() })
    renderWithProviders(<AdminHealthTab />)
    const systems = await screen.findByRole('list', { name: 'Systems' })
    const rows = within(systems).getAllByRole('listitem')
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'HubSpot: Problem',
      'Email: Off',
      'Database: OK',
      'Claude: OK',
    ])
    expect(within(rows[0]).getByText('No sync has finished yet.')).toBeInTheDocument()
    expect(within(rows[0]).getByText(/Next: Start one on the HubSpot tab\./)).toBeInTheDocument()
    expect(within(rows[0]).getByText('1.8 s')).toHaveAttribute('title', 'Checked at 6:02 am')
    expect(within(rows[2]).queryByText(/Next:/)).toBeNull()
    expect(screen.getByText('Checked at 6:02 am. 1 system needs you.')).toBeInTheDocument()
  })

  it('checks again on request, asking for a fresh look', async () => {
    const calls = mockApi({
      '/api/v1/health/details': (call: { search: string }) =>
        Response.json(
          call.search.includes('refresh=true')
            ? details({ checks: [check('database', 'Database', { sentence: 'Fresh.' })] })
            : details(),
        ),
    })
    const { user } = renderWithProviders(<AdminHealthTab />)
    await screen.findByRole('list', { name: 'Systems' })
    await user.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText('Fresh.')).toBeInTheDocument()
    await waitFor(() => {
      expect(calls.filter((call) => call.search.includes('refresh=true'))).toHaveLength(1)
    })
  })

  it('shows the API as a small table, failed first, and the rest behind "Show all"', async () => {
    mockApi({ '/api/v1/health/details': details() })
    const { user } = renderWithProviders(<AdminHealthTab />)
    const table = await screen.findByRole('table', { name: 'API endpoints' })
    expect(screen.getByText(/^312 requests, 2 failed\. Failed first/)).toBeInTheDocument()
    expect(within(table).queryByRole('columnheader', { name: 'Not ready' })).toBeNull()
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(8)
    expect(rows[0]).toHaveTextContent('/api/v1/runs/{run_id}')
    expect(within(rows[0]).getByText('2').closest('td')).toHaveAttribute(
      'title',
      'The last answered 500 at 6:02 am',
    )
    await user.click(screen.getByRole('button', { name: 'Show all 10' }))
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(10)
  })

  it('counts "not ready" (503) apart: said plainly, never a failure', async () => {
    mockApi({
      '/api/v1/health/details': details({
        api: {
          since: '2026-11-10T18:02:00Z',
          requests: 312,
          errors: 0,
          unavailable: 5,
          endpoints: [
            endpoint('/api/v1/runs/{run_id}', { requests: 9, unavailable: 5 }),
            endpoint('/api/v1/companies'),
          ],
        },
      }),
    })
    renderWithProviders(<AdminHealthTab />)
    const table = await screen.findByRole('table', { name: 'API endpoints' })
    expect(
      screen.getByText(/^312 requests, none failed, 5 not ready \(503\)\./),
    ).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Not ready' })).toBeInTheDocument()
    const first = within(table).getAllByRole('row')[1]
    expect(
      within(first)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['GET /api/v1/runs/{run_id}', '9', '0', '5', '80 ms'])
  })

  it('says plainly when the checks are not open to this person', async () => {
    mockApi({
      '/api/v1/health/details': () =>
        Response.json(
          { title: 'Admins only', detail: 'Only an Admin can do this.', status: 403 },
          { status: 403 },
        ),
    })
    renderWithProviders(<AdminHealthTab />)
    expect(await screen.findByText('Only an Admin can do this.')).toBeInTheDocument()
  })
})

/** The backend's words for Core Signal's row (core/health/checks.py), in each state. */
const USED = '1,840 credits left. 660 used of 2,000 this month.'
const RAISE =
  "To read more this month, raise the month's Core Signal budget in the server's settings and restart the backend."
const CORE_SIGNAL: [string, Partial<SystemCheck>, string][] = [
  [
    'off: no key and no project lists it',
    {
      state: 'off',
      sentence: 'No Core Signal key is set, and no project lists Core Signal as a source.',
      next_step:
        "Once Levi agrees to its cost: add the Core Signal key to the server's settings, list Core Signal in the Lead Finder's rules, and restart the backend.",
    },
    'Off',
  ],
  [
    'off: no key',
    {
      state: 'off',
      sentence: 'No Core Signal key is set, so nothing is read from Core Signal.',
      next_step: "Add the Core Signal key to the server's settings and restart the backend.",
    },
    'Off',
  ],
  [
    'off: no project lists it',
    {
      state: 'off',
      sentence:
        'The Core Signal key is set, but no project lists Core Signal as a source, so nothing is read from it.',
      next_step:
        "Once Levi agrees to its cost, list Core Signal in the Lead Finder's rules (its growth sources) and restart the backend.",
    },
    'Off',
  ],
  ['OK', { state: 'ok', sentence: `Working. ${USED}` }, 'OK'],
  [
    'OK with the last error',
    {
      state: 'ok',
      sentence: `Working. ${USED} Last error: Too many requests to Core Signal, 3 hours ago.`,
    },
    'OK',
  ],
  [
    'look soon: 80% of the month',
    {
      state: 'watch',
      sentence:
        "Working. 360 credits left. 1,640 used of 2,000 this month: 82% of the month's budget.",
      next_step: `Paid reads stop at 2,000 credits until 1 Jan. ${RAISE}`,
    },
    'Look soon',
  ],
  [
    '401',
    {
      state: 'problem',
      sentence: `The key is wrong. ${USED}`,
      next_step:
        "Make a new key in Core Signal's dashboard, put it in the server's settings and restart the backend.",
    },
    'Problem',
  ],
  [
    '402',
    {
      state: 'problem',
      sentence: `Out of credits until the plan's next month or a top-up. ${USED}`,
      next_step:
        "Top up in Core Signal's dashboard, or wait for the plan's next month. Searches still work: they are free.",
    },
    'Problem',
  ],
  [
    '403',
    {
      state: 'problem',
      sentence: `The plan can't use this. ${USED}`,
      next_step: "Check the plan in Core Signal's dashboard: it must allow company searches.",
    },
    'Problem',
  ],
  [
    '429',
    {
      state: 'problem',
      sentence: `Too many requests. ${USED}`,
      next_step: 'Wait a minute, then check again.',
    },
    'Problem',
  ],
  [
    '503',
    {
      state: 'problem',
      sentence: `Core Signal is busy. ${USED}`,
      next_step: 'Check again in a few minutes.',
    },
    'Problem',
  ],
  [
    'a timeout',
    {
      state: 'problem',
      sentence: `Core Signal didn't answer in time. ${USED}`,
      next_step: 'Check again in a minute.',
    },
    'Problem',
  ],
  [
    'no connection',
    {
      state: 'problem',
      sentence: `Core Signal can't be reached. ${USED}`,
      next_step: "Check this computer's internet connection, then check again.",
    },
    'Problem',
  ],
  [
    'paid reads stopped for the month',
    {
      state: 'problem',
      sentence:
        "Working, but paid reads wait until 1 Jan: 1,990 of this month's 2,000 credits are used. 10 credits left.",
      next_step: RAISE,
    },
    'Problem',
  ],
  [
    'a budget of 0',
    {
      state: 'problem',
      sentence: "Working, but paid reads are off: the month's budget is 0 credits.",
      next_step:
        "To read companies, set a month's Core Signal budget in the server's settings and restart the backend.",
    },
    'Problem',
  ],
]

describe("Admin, Health: Core Signal's row (PLAN-V30 T1-2)", () => {
  it.each(CORE_SIGNAL)(
    'shows %s in its own words, with an icon and a word',
    async (_, row, word) => {
      const coresignal = check('coresignal', 'Core Signal', row)
      mockApi({
        '/api/v1/health/details': details({
          checks: [check('database', 'Database'), coresignal],
        }),
      })
      renderWithProviders(<AdminHealthTab />)
      const systems = await screen.findByRole('list', { name: 'Systems' })
      const item = within(systems).getByRole('listitem', { name: `Core Signal: ${word}` })
      expect(within(item).getByText(row.sentence ?? '')).toBeInTheDocument()
      const badge = within(item).getByText(word).closest('[data-slot=badge]')
      expect(badge?.querySelector('svg')).not.toBeNull()
      if (row.next_step) {
        const prefix = row.state === 'problem' ? 'Next: ' : ''
        expect(within(item).getByText(`${prefix}${row.next_step}`)).toBeInTheDocument()
      } else {
        expect(within(item).queryByText(/Next:/)).toBeNull()
      }
    },
  )

  it('shows "look soon" in amber, apart from a problem, and never as the only sign', async () => {
    expect(STATES.watch).toMatchObject({ label: 'Look soon', variant: 'review' })
    expect(STATES.watch.icon).not.toBe(STATES.problem.icon)
    mockApi({
      '/api/v1/health/details': details({
        checks: [check('coresignal', 'Core Signal', { state: 'watch', sentence: 'Working.' })],
      }),
    })
    renderWithProviders(<AdminHealthTab />)
    const badge = (await screen.findByText('Look soon')).closest('[data-slot=badge]')
    expect(badge).toHaveAttribute('data-variant', 'review')
    expect(badge).toHaveAttribute('data-state', 'watch')
    expect(
      screen.getByText('Checked at 6:02 am. Nothing needs you. 1 system to look at soon.'),
    ).toBeInTheDocument()
  })
})

/** The backend's words for the "Outlook calendar" row (`core/health/checks.py`). */
const OUTLOOK: [string, Partial<SystemCheck>, string][] = [
  [
    'off: Calendar is not switched on for this backend',
    { state: 'off', sentence: "Calendar isn't switched on for this backend.", next_step: null },
    'Off',
  ],
  [
    'off: the Microsoft app has no keys yet',
    {
      state: 'off',
      sentence:
        'Calendar is off: MS_TENANT_ID and MS_CLIENT_SECRET are not set, so nobody can connect their Outlook calendar.',
      next_step: "Add them to the server's settings and restart the backend.",
    },
    'Off',
  ],
  [
    'OK: keys set, and how many people are connected',
    {
      state: 'ok',
      sentence: "The Microsoft app's keys are set. 3 people have connected their Outlook calendar.",
      next_step: null,
    },
    'OK',
  ],
  [
    'look soon: someone must connect again, with the last error',
    {
      state: 'watch',
      sentence:
        "The Microsoft app's keys are set. 3 people have connected their Outlook calendar. 1 person needs to connect again. Last error (2 hours ago): Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.",
      next_step: 'Each of them connects again from the profile menu.',
    },
    'Look soon',
  ],
]

describe('Admin, Health: the Outlook calendar row (PLAN-V35 T6-2)', () => {
  it.each(OUTLOOK)('shows %s in its own words, with an icon and a word', async (_, row, word) => {
    const outlook = check('outlook', 'Outlook calendar', row)
    mockApi({
      '/api/v1/health/details': details({
        checks: [check('database', 'Database'), check('email', 'Email'), outlook],
      }),
    })
    renderWithProviders(<AdminHealthTab />)
    const systems = await screen.findByRole('list', { name: 'Systems' })
    const item = within(systems).getByRole('listitem', { name: `Outlook calendar: ${word}` })
    expect(within(item).getByText(row.sentence ?? '')).toBeInTheDocument()
    const badge = within(item).getByText(word).closest('[data-slot=badge]')
    expect(badge?.querySelector('svg')).not.toBeNull()
    if (row.next_step) {
      expect(within(item).getByText(row.next_step)).toBeInTheDocument()
    } else {
      expect(within(item).queryByText(/Next:/)).toBeNull()
    }
  })

  it('never counts people who must connect again as a problem', async () => {
    const [, row] = OUTLOOK[3] ?? []
    mockApi({
      '/api/v1/health/details': details({
        checks: [check('outlook', 'Outlook calendar', row)],
      }),
    })
    renderWithProviders(<AdminHealthTab />)
    const badge = (await screen.findByText('Look soon')).closest('[data-slot=badge]')
    expect(badge).toHaveAttribute('data-variant', 'review')
    expect(
      screen.getByText('Checked at 6:02 am. Nothing needs you. 1 system to look at soon.'),
    ).toBeInTheDocument()
  })
})
