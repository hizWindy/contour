/**
 * Admin's Core Signal credits (PLAN-V30 T1-2, choice 12): the month's credits against the budget,
 * by purpose, and the level (ok, amber from 80%, stopped once a company read no longer fits), on
 * the Health tab under Systems, for the Platform admin only. Made-up numbers only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CoreSignalMonth, CoreSignalUsage, HealthDetails, SystemCheck } from '@/api/types'
import { SAMPLE_USER, signedIn } from '@/test/fake-auth'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { CoreSignalUsageCard } from './coresignal-usage'
import {
  USAGE_FAILED,
  USAGE_NONE,
  USAGE_OFF,
  balanceWords,
  dayMonth,
  earlierWords,
  lastErrorWords,
  levelWords,
  trackingCredits,
  trackingWords,
} from './coresignal-words'
import AdminHealthTab from './health'

function month(
  name: string,
  credits: Partial<Record<'research' | 'trigger' | 'tracking' | 'check', [number, number]>> = {},
): CoreSignalMonth {
  const by_purpose = (['research', 'trigger', 'tracking', 'check', 'alerts'] as const).map(
    (purpose) => {
      const [calls, used] = purpose === 'alerts' ? [0, 0] : (credits[purpose] ?? [0, 0])
      return { purpose, calls, credits: used }
    },
  )
  return {
    month: name,
    calls: by_purpose.reduce((sum, row) => sum + row.calls, 0),
    credits: by_purpose.reduce((sum, row) => sum + row.credits, 0),
    by_purpose,
  }
}

const DECEMBER = month('2026-12', {
  research: [30, 742],
  trigger: [12, 574],
  tracking: [8, 324],
  check: [40, 0],
})

function usage(changes: Partial<CoreSignalUsage> = {}): CoreSignalUsage {
  return {
    month: '2026-12',
    budget: 2000,
    used: 1640,
    left: 360,
    used_per_cent: 82,
    level: 'amber',
    starts_again: '2027-01-01',
    credits_left: 3860,
    credits_left_at: '2026-12-02T03:00:00Z',
    last_error: 'Too many requests to Core Signal',
    last_error_at: '2026-12-01T22:10:00Z',
    words: '1,640 used of 2,000 this month.',
    months: [DECEMBER, month('2026-11', { research: [20, 280], check: [30, 0] }), month('2026-10')],
    ...changes,
  }
}

const OK = usage({
  used: 660,
  left: 1340,
  used_per_cent: 33,
  level: 'ok',
  last_error: null,
  last_error_at: null,
})
const STOPPED = usage({ used: 1990, left: 10, used_per_cent: 99, level: 'stopped' })

function check(id: SystemCheck['id'], name: string, extra: Partial<SystemCheck> = {}): SystemCheck {
  return {
    id,
    name,
    state: 'ok',
    sentence: 'Fine.',
    next_step: null,
    took_ms: 40,
    checked_at: '2026-12-01T19:02:00Z',
    ...extra,
  }
}

function health(checks: SystemCheck[]): HealthDetails {
  return {
    checked_at: '2026-12-01T19:02:00Z',
    fresh_until: '2026-12-01T19:03:00Z',
    checks,
    schedules: [],
    api: { since: '2026-12-01T18:02:00Z', requests: 0, errors: 0, unavailable: 0, endpoints: [] },
  }
}

function meter(): HTMLElement {
  return screen.getByRole('meter', { name: "Credits used against the month's budget" })
}

describe("Core Signal's credits, in words", () => {
  it('says each level, with what it means and when the month starts again', () => {
    expect(dayMonth('2027-01-01')).toBe('1 Jan')
    expect(levelWords(OK)).toEqual({
      tone: 'ok',
      text: "33% of the month's budget. It starts again on 1 Jan.",
    })
    expect(levelWords(usage())).toEqual({
      tone: 'amber',
      text: "Close to the month's budget: 82% used. Paid reads stop at 2,000 credits.",
    })
    expect(levelWords(STOPPED)).toEqual({
      tone: 'stopped',
      text: 'Paid reads wait until 1 Jan: a company read is 14 credits, and 10 are left.',
    })
    expect(levelWords(usage({ budget: 0, used: 0, left: 0, level: 'stopped' }))).toEqual({
      tone: 'stopped',
      text: "Paid reads are off: the month's budget is 0 credits.",
    })
  })

  it("says Core Signal's own count, the last error and the months before", () => {
    expect(balanceWords(usage())).toBe(
      'Core Signal says 3,860 credits are left on the account (2 Dec 2026, 2:00 pm).',
    )
    expect(balanceWords(usage({ credits_left: null }))).toBeNull()
    expect(lastErrorWords(usage())).toBe(
      'Last error: Too many requests to Core Signal (2 Dec 2026, 9:10 am).',
    )
    expect(lastErrorWords(OK)).toBeNull()
    expect(earlierWords(usage())).toBe(
      'Before this month: Nov 2026, 280 credits in 50 calls; Oct 2026, none.',
    )
    expect(earlierWords(usage({ months: [DECEMBER] }))).toBeNull()
  })
})

describe('the monthly tracking against its share (PLAN-V30 T2-3)', () => {
  it('says what the tracking used of its share, or that its share is used, or 0', () => {
    expect(trackingCredits(2000, 0.5)).toBe(1000)
    expect(trackingCredits(2000, 0.3)).toBe(600)
    expect(trackingCredits(2500, 0.333)).toBe(832)
    expect(trackingWords(usage(), 0.5)).toBe(
      'Monthly tracking has used 324 of its 1,000 credits. Its share of the month, 50%, is set on the Settings tab.',
    )
    const full = usage({
      months: [month('2026-12', { tracking: [70, 994] }), ...usage().months.slice(1)],
    })
    expect(trackingWords(full, 0.5)).toBe(
      'Monthly tracking has used its share: 994 of 1,000 credits. It reads again from 1 Jan.',
    )
    expect(trackingWords(usage(), 0)).toBe(
      'Monthly tracking reads nothing: its share of the month is 0%, on the Settings tab.',
    )
    // Not known, or no budget: no line.
    expect(trackingWords(usage(), null)).toBeNull()
    expect(trackingWords(usage({ budget: 0 }), 0.5)).toBeNull()
  })
})

describe("Core Signal's credits on the Health tab", () => {
  it.each([
    ['ok', OK, '660', 'ok', 33, "33% of the month's budget. It starts again on 1 Jan.", false],
    [
      'amber',
      usage(),
      '1,640',
      'amber',
      82,
      "Close to the month's budget: 82% used. Paid reads stop at 2,000 credits.",
      true,
    ],
    [
      'stopped',
      STOPPED,
      '1,990',
      'stopped',
      100,
      'Paid reads wait until 1 Jan: a company read is 14 credits, and 10 are left.',
      true,
    ],
  ] as const)(
    'shows the %s level as the meter, its words and an icon',
    async (_, answer, used, level, now, words, icon) => {
      mockApi({ '/api/v1/coresignal/usage': answer })
      renderWithProviders(<CoreSignalUsageCard off={false} />)
      const card = await screen.findByText('Core Signal credits this month')
      expect(card).toBeInTheDocument()
      expect(screen.getByText(used, { selector: 'span' }).parentElement).toHaveTextContent(
        `${used} of 2,000 credits used.`,
      )
      expect(meter()).toHaveAttribute('aria-valuenow', String(now))
      expect(meter().closest('[data-slot=coresignal-meter]')).toHaveAttribute('data-level', level)
      const line = screen.getByText(words)
      expect(line.parentElement?.querySelector('svg') !== null).toBe(icon)
    },
  )

  it('lists the calls and credits by purpose, with the total', async () => {
    mockApi({ '/api/v1/coresignal/usage': usage() })
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    const table = await screen.findByRole('table', {
      name: 'Calls and credits this month, by purpose',
    })
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      )
    expect(rows).toEqual([
      ['ResearchGrowth numbers for the leads a run researches', '30', '742'],
      ['TriggerGrowing companies found for a run', '12', '574'],
      ['Monthly trackingThe companies we follow, read again', '8', '324'],
      ["ChecksHealth's free check, and test reads", '40', '0'],
      ["Change alertsCore Signal's daily changes", '0', '0'],
      ['In all', '90', '1,640'],
    ])
    const more = within(screen.getByRole('list', { name: "More about Core Signal's credits" }))
    expect(more.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Core Signal says 3,860 credits are left on the account (2 Dec 2026, 2:00 pm).',
      'Last error: Too many requests to Core Signal (2 Dec 2026, 9:10 am).',
      'Before this month: Nov 2026, 280 credits in 50 calls; Oct 2026, none.',
    ])
  })

  it("says the tracking's use against its share, read from the Settings page", async () => {
    mockApi({
      '/api/v1/coresignal/usage': usage(),
      '/api/v1/settings': {
        daily_left_usd: '48.50',
        fields: [
          {
            key: 'coresignal_tracking_share',
            label: "Core Signal: share of the month's credits for tracking (0 to 1)",
            description: 'The most of the month.',
            type: 'float',
            min: 0,
            max: 1,
            choices: null,
            default: 0.5,
            value: 0.5,
            overridden: false,
            editable: true,
          },
        ],
      },
    })
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    const more = within(
      await screen.findByRole('list', { name: "More about Core Signal's credits" }),
    )
    expect(
      await more.findByText(
        'Monthly tracking has used 324 of its 1,000 credits. Its share of the month, 50%, is set on the Settings tab.',
      ),
    ).toBeInTheDocument()
    // First, under the table it speaks of.
    expect(more.getAllByRole('listitem')[0]).toHaveTextContent(/^Monthly tracking/)
  })

  it('says so in one line when nothing was called this month', async () => {
    mockApi({
      '/api/v1/coresignal/usage': usage({
        used: 0,
        left: 2000,
        used_per_cent: 0,
        level: 'ok',
        months: [month('2026-12'), month('2026-11', { research: [20, 280] })],
      }),
    })
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    expect(await screen.findByText(USAGE_NONE)).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(meter()).toHaveAttribute('aria-valuenow', '0')
  })

  it('is one line while Core Signal is off and nothing was ever used', async () => {
    mockApi({
      '/api/v1/coresignal/usage': usage({
        used: 0,
        left: 2000,
        used_per_cent: 0,
        level: 'ok',
        credits_left: null,
        last_error: null,
        months: [month('2026-12'), month('2026-11'), month('2026-10')],
      }),
    })
    renderWithProviders(<CoreSignalUsageCard off />)
    expect(await screen.findByText(USAGE_OFF)).toBeInTheDocument()
    expect(screen.queryByRole('meter')).toBeNull()
  })

  it('says when the credits could not be loaded, and shows nothing to an older backend', async () => {
    mockApi({
      '/api/v1/coresignal/usage': () =>
        Response.json(
          { title: 'Something went wrong', status: 500, detail: 'It broke.' },
          { status: 500 },
        ),
    })
    const { unmount } = renderWithProviders(<CoreSignalUsageCard off={false} />)
    expect(await screen.findByText(USAGE_FAILED)).toBeInTheDocument()
    unmount()
    const calls = mockApi({}) // no route: a 404
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    await waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/coresignal/usage')).toBe(true)
    })
    expect(screen.queryByText('Core Signal credits this month')).toBeNull()
    expect(screen.queryByText(USAGE_FAILED)).toBeNull()
  })

  it('is for the Platform admin only: an Admin neither sees nor asks for it', async () => {
    const calls = mockApi({
      '/api/v1/auth/me': () => signedIn({ ...SAMPLE_USER, role: 'admin' }),
      '/api/v1/coresignal/usage': usage(),
    })
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    await waitFor(() => {
      expect(calls.some((call) => call.path === '/api/v1/auth/me')).toBe(true)
    })
    expect(screen.queryByText('Core Signal credits this month')).toBeNull()
    expect(calls.some((call) => call.path === '/api/v1/coresignal/usage')).toBe(false)
  })

  it('shows the Platform admin the card', async () => {
    mockApi({
      '/api/v1/auth/me': () => signedIn({ ...SAMPLE_USER, role: 'platform_admin' }),
      '/api/v1/coresignal/usage': usage(),
    })
    renderWithProviders(<CoreSignalUsageCard off={false} />)
    expect(await screen.findByText('Core Signal credits this month')).toBeInTheDocument()
  })

  it('sits right under Systems, and only where Health has a Core Signal row', async () => {
    mockApi({
      '/api/v1/health/details': health([
        check('database', 'Database'),
        check('coresignal', 'Core Signal', { state: 'watch', sentence: 'Working.' }),
      ]),
      '/api/v1/coresignal/usage': usage(),
    })
    const { unmount } = renderWithProviders(<AdminHealthTab />)
    const title = await screen.findByText('Core Signal credits this month')
    const titles = [...document.querySelectorAll('[data-slot=card-title]')].map(
      (node) => node.textContent,
    )
    expect(titles.slice(0, 2)).toEqual(['Systems', 'Core Signal credits this month'])
    expect(title).toBeInTheDocument()
    unmount()
    mockApi({
      '/api/v1/health/details': health([check('database', 'Database')]),
      '/api/v1/coresignal/usage': usage(),
    })
    renderWithProviders(<AdminHealthTab />)
    await screen.findByRole('list', { name: 'Systems' })
    expect(screen.queryByText('Core Signal credits this month')).toBeNull()
  })

  it('asks for the credits with the checks, not after them', async () => {
    // The checks never answer well here, so the card never shows: the credits were asked for
    // anyway, at the same time, not once the checks were in.
    const calls = mockApi({ '/api/v1/coresignal/usage': usage() })
    renderWithProviders(<AdminHealthTab />)
    await waitFor(() => {
      expect(calls.map((call) => call.path)).toEqual(
        expect.arrayContaining(['/api/v1/health/details', '/api/v1/coresignal/usage']),
      )
    })
    expect(screen.queryByText('Core Signal credits this month')).toBeNull()
  })
})
