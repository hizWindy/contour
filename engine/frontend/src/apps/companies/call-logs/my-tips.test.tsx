/**
 * Call tips at the top of History (PLAN-V41 T3-8): one folded line, up to three tips with the calls
 * behind each, why there are none yet, and nothing at all when there is nothing to say. Made-up
 * names only. The clock is Monday 16 Nov 2026, 1:00 pm in Melbourne.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MyCallTips } from '@/api/hooks/call-tips'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Feature } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { MyTips } from './my-tips'
import { callTip, callTips, noCallTips, tipCall } from './my-tips-fixtures'
import { BEST_CALLS_SHARE, ONLY_YOU, showCallsWords, tipsWrittenWords } from './my-tips-words'

const TIPS = '/api/v1/companies/call-tips'
const TODAY = '2026-11-16'
const NOW = new Date('2026-11-16T02:00:00Z')

function signedIn(features: Feature[], hubspot: 'linked' | 'none' = 'linked'): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'sam@example.test',
      username: 'sam',
      name: 'Sam Sample',
      position: null,
      role: 'staff',
      apps: ['companies'],
      features,
      hubspot,
    },
    platformAdminName: 'Al Sample',
  }
}

const BOTH: Feature[] = ['companies.companies', 'companies.call_logs']

function openTips(
  tips: MyCallTips | (() => Response) = callTips(),
  signIn: SignIn = signedIn(BOTH),
) {
  const calls = mockApi({ [TIPS]: tips })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return { calls, ...renderWithProviders(<MyTips today={TODAY} />, { queryClient }) }
}

async function fold(): Promise<HTMLElement> {
  return screen.findByRole('button', { name: BEST_CALLS_SHARE })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})

afterEach(() => {
  vi.useRealTimers()
})

describe.each([
  ['1440px', asLaptop],
  ['390px', asPhone],
] as const)('Call tips at %s', (_, setWidth) => {
  beforeEach(() => {
    setWidth()
  })

  it('is one folded line, and opens on the tips with their counts', async () => {
    const { user } = openTips()
    const line = await fold()
    expect(line).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/^You asked about the lease/)).toBeNull()
    await user.click(line)
    expect(screen.getByText('You asked about the lease in 3 of your 9 best calls.')).toBeVisible()
    expect(
      screen.getByText('You agreed on the next step before you hung up in 2 of your 9 best calls.'),
    ).toBeVisible()
    expect(screen.getByText(new RegExp(`^${ONLY_YOU}`))).toBeVisible()
    expect(
      screen.getByText('Written by AI on Mon 9 Nov. New ones come every 4 weeks.'),
    ).toBeVisible()
  })

  it('shows the calls behind a tip: each with its day, company, person and my note', async () => {
    const { user } = openTips()
    await user.click(await fold())
    await user.click(
      screen.getByRole('button', {
        name: 'Show the 3 calls: You asked about the lease in 3 of your 9 best calls.',
      }),
    )
    const calls = within(
      screen.getByRole('list', { name: 'You asked about the lease in 3 of your 9 best calls.' }),
    ).getAllByRole('listitem')
    expect(calls).toHaveLength(3)
    const [first, second, third] = calls as [HTMLElement, HTMLElement, HTMLElement]
    expect(within(first).getByText('Mon 9 Nov')).toBeVisible()
    expect(within(first).getByRole('link', { name: 'Sample Logistics Pty Ltd' })).toHaveAttribute(
      'href',
      '/companies/101',
    )
    expect(first).toHaveTextContent('Sample Logistics Pty Ltd, Jo Sample')
    expect(within(first).getByText(/^Asked when the Perth lease ends/)).toBeVisible()
    const hubspot = within(first).getByRole('link', { name: /^Open in HubSpot: the call with/ })
    expect(hubspot).toHaveAttribute('target', '_blank')
    expect(hubspot).toHaveAttribute('rel', expect.stringContaining('noopener'))
    // A note of mine in Contour that isn't in HubSpot yet has no link there.
    expect(within(second).queryByRole('link', { name: /HubSpot/ })).toBeNull()
    expect(within(second).getByText('Today')).toBeVisible()
    // A call whose company we don't know.
    expect(within(third).getByText('A company not in Contour')).toBeVisible()
    expect(within(third).queryByRole('link')).toBeNull()
  })
})

describe('under a finger (PLAN-V41 T3-9)', () => {
  it('a company’s link has 44px, and its line has the room for it', async () => {
    const { user } = openTips()
    await user.click(await fold())
    await user.click(screen.getByRole('button', { name: /^Show the 3 calls/ }))
    const [link] = screen.getAllByRole('link', { name: 'Sample Logistics Pty Ltd' })
    // 21px of text with 12px above and under it. A mouse keeps its size.
    expect(link).toHaveClass('touch:py-3')
    expect(link?.parentElement).toHaveClass('touch:py-3')
    // A company with no page to open is words, and needs no room.
    expect(screen.getByText('A company not in Contour').parentElement).not.toHaveClass('touch:py-3')
  })
})

describe('who sees what', () => {
  it('without the Companies tick, a company is words and not a link', async () => {
    const { user } = openTips(callTips(), signedIn(['companies.call_logs']))
    await user.click(await fold())
    await user.click(screen.getByRole('button', { name: /^Show the 3 calls/ }))
    expect(screen.getAllByText('Sample Logistics Pty Ltd')[0]).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Sample Logistics Pty Ltd' })).toBeNull()
  })

  it('someone with no HubSpot user gets no link to it', async () => {
    const { user } = openTips(callTips(), signedIn(BOTH, 'none'))
    await user.click(await fold())
    await user.click(screen.getByRole('button', { name: /^Show the 3 calls/ }))
    expect(screen.queryByRole('link', { name: /HubSpot/ })).toBeNull()
  })

  it('with too few calls, the line opens on why, with how many there are', async () => {
    const { user } = openTips(noCallTips())
    await user.click(await fold())
    expect(
      screen.getByText(
        'Not enough calls yet. Tips need about 20 connected calls with notes. You have 7. Only you see these.',
      ),
    ).toBeVisible()
    expect(screen.queryByText(/Written by AI/)).toBeNull()
  })

  it.each([
    ['waiting', 'Your first tips come on a Monday.'],
    ['none_found', 'Your best calls have nothing in common yet.'],
  ] as const)('with %s, it says the server’s sentence', async (state, sentence) => {
    const { user } = openTips(noCallTips({ state, sentence, connected_calls: null }))
    await user.click(await fold())
    expect(screen.getByText(`${sentence} Only you see these.`)).toBeVisible()
  })

  it.each(['off', 'signed_out', 'not_linked', 'no_hubspot_user'] as const)(
    'shows nothing for %s',
    async (state) => {
      const { calls, container } = openTips(noCallTips({ state, sentence: null }))
      await waitFor(() => {
        expect(calls).toHaveLength(1)
      })
      await new Promise((done) => setTimeout(done, 30))
      expect(container.querySelector('[data-slot=call-tips]')).toBeNull()
    },
  )

  it('shows nothing when the tips can’t be read: History says its own trouble', async () => {
    const { calls, container } = openTips(() =>
      Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
    )
    await waitFor(() => {
      expect(calls).toHaveLength(1)
    })
    await new Promise((done) => setTimeout(done, 30))
    expect(container.querySelector('[data-slot=call-tips]')).toBeNull()
  })

  it('a tip whose calls have all left HubSpot has nothing to show', async () => {
    const { user } = openTips(callTips({ tips: [callTip({ calls: [] })] }))
    await user.click(await fold())
    expect(screen.getByText('You asked about the lease in 3 of your 9 best calls.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Show the/ })).toBeNull()
  })
})

describe('the words', () => {
  it('are the plan’s (PLAN-V41 "Words on screen")', () => {
    expect(BEST_CALLS_SHARE).toBe('What your best calls share')
    expect(ONLY_YOU).toBe('Only you see these.')
  })

  it('count one call and several, and name the day', () => {
    expect(showCallsWords(1)).toBe('Show the call')
    expect(showCallsWords(6)).toBe('Show the 6 calls')
    expect(tipsWrittenWords('2026-11-15T20:31:00Z', TODAY)).toBe(
      'Written by AI today. New ones come every 4 weeks.',
    )
    expect(tipsWrittenWords('2026-11-14T20:31:00Z', TODAY)).toBe(
      'Written by AI yesterday. New ones come every 4 weeks.',
    )
    expect(tipCall().company_name).toBe('Sample Logistics Pty Ltd')
  })
})
