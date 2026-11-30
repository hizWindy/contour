/**
 * Today's "Worth a call this month" (PLAN-V29 T4-2, choice 27) against a fake server, at a laptop's
 * width (1440px) and a phone's (390px): my top 5 from My accounts, last, only with the Research
 * tick, hidden while the list is empty, "See all" to My accounts, the rows reached by J and K
 * (Enter opens the company, L logs a call with it, V uses it), and under "Nothing due today." too.
 * Today's own answer and its purpose line are unchanged. Made-up names only: Northwind, Sample
 * Logistics Pty Ltd, Sample Freight, Vitera Pty Ltd, Jo Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today } from '@/api/types'
import {
  noPicks,
  pick,
  PICKS,
  picksPage,
  SERVER_WORDS,
  THREE_PICKS,
} from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { closeCard } from '../card/store'
import { onScreen, showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import { TEST_NOW, today } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'
const PART = 'Worth a call this month'
const ALL: Feature[] = [
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.research',
]

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

/** Five picks: Northwind to jump on now, then four more. */
const FIVE = [
  ...THREE_PICKS,
  pick({ rank: 4, hubspot_id: '9004', company: 'Sample Couriers', jump: false }),
  pick({ rank: 5, hubspot_id: '9005', company: 'Sample Storage', jump: false }),
]

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function openToday({
  answer = today(),
  picks = picksPage(),
  signIn = signedInAs('staff', ALL),
}: { answer?: Today; picks?: unknown; signIn?: SignIn } = {}) {
  const calls = mockApi({ [TODAY]: answer, [OPTIONS]: options(), [PICKS]: picks })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <TodayPage />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  return { calls, ...view }
}

function picksAsked(calls: Call[]): string[] {
  return calls.filter((call) => call.path === PICKS).map((call) => call.search)
}

const NOTHING: Partial<Today> = {
  tasks: [],
  meetings: [],
  calls: { to_confirm: 0, needs_look: 0 },
  deals: [],
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  toast.dismiss()
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
    closeCard()
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('on %s', (_, width) => {
  it('shows my top 5 last, the ones to jump on with their badge, each with its strongest reason', async () => {
    width()
    const { calls } = openToday()
    const region = await screen.findByRole('region', { name: PART })
    const part = within(region)
    // One request, for the top 5.
    expect(picksAsked(calls)).toEqual(['?limit=5'])
    const northwind = part.getByRole('article', { name: 'Northwind' })
    expect(within(northwind).getByText('Jump on this now')).toBeInTheDocument()
    expect(within(northwind).getByText('A new chief executive started on 3 Nov.')).toBeVisible()
    // Only the strongest reason: the rest are in My accounts.
    expect(
      within(northwind).queryByText(
        'The research report found the Melbourne lease may end in 2027.',
      ),
    ).toBeNull()
    const logistics = part.getByRole('article', { name: 'Sample Logistics Pty Ltd' })
    expect(within(logistics).queryByText('Jump on this now')).toBeNull()
    expect(
      within(logistics).getByText('Property Daily: the Perth lease ends June 2027.'),
    ).toBeVisible()
    expect(part.getAllByRole('article')).toHaveLength(3)
    // Last, after Today's own parts.
    for (const name of ['Your HubSpot tasks', 'Deals that need a nudge']) {
      const before = screen.getByRole('region', { name })
      expect(before.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    // All three are on screen, so no "See all".
    expect(part.queryByRole('link', { name: /^See all/ })).toBeNull()
    // Today's own line about the day is as it was: the part isn't one of Today's.
    expect(
      screen.getByText(
        'Your HubSpot tasks, meetings, calls to confirm and deals that need a nudge, the most urgent first.',
      ),
    ).toBeInTheDocument()
  })

  it('says how many more there are, and "See all" opens My accounts', async () => {
    width()
    openToday({ picks: picksPage(FIVE, { total: 48 }) })
    const part = within(await screen.findByRole('region', { name: PART }))
    expect(part.getAllByRole('article')).toHaveLength(5)
    expect(part.getByRole('link', { name: 'See all 48 in My accounts' })).toHaveAttribute(
      'href',
      '/research?view=accounts',
    )
  })

  it('a company opens its page, from its Open or from Enter after J and K', async () => {
    width()
    const { user } = openToday({ answer: today({ parts: ['deals'] }) })
    const part = within(await screen.findByRole('region', { name: PART }))
    expect(
      within(part.getByRole('article', { name: 'Northwind' })).getByRole('link', {
        name: /^Open: Northwind/,
      }),
    ).toHaveAttribute('href', '/companies/9001')
    // The deal first, then the picks, in the page's order.
    await user.keyboard('j')
    expect(document.activeElement).toHaveAttribute('data-row', 'deal:d1')
    await user.keyboard('j')
    const northwind = part.getByRole('article', { name: 'Northwind' })
    expect(northwind).toHaveAttribute('aria-current', 'true')
    expect(northwind).toHaveFocus()
    // V uses the active row's company.
    expect(onScreen()).toEqual({ onPage: { company_key: '9001' }, names: ['Northwind'] })
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/companies/9001')
  })

  it('L logs a call with the company', async () => {
    width()
    const { user } = openToday({ answer: today({ parts: ['deals'] }) })
    await screen.findByRole('region', { name: PART })
    await user.keyboard('j')
    await user.keyboard('j')
    await user.keyboard('l')
    const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(panel).getAllByText(/Northwind/).length).toBeGreaterThan(0)
  })

  it('nothing due today: the companies worth a call show under it', async () => {
    width()
    openToday({ answer: today(NOTHING) })
    expect(await screen.findByRole('heading', { name: 'Nothing due today.' })).toBeInTheDocument()
    const part = within(await screen.findByRole('region', { name: PART }))
    expect(part.getByRole('article', { name: 'Northwind' })).toBeInTheDocument()
  })

  it('hidden while the list is empty, and Today shows as before', async () => {
    width()
    const { calls } = openToday({ picks: noPicks(SERVER_WORDS.noHubSpotUser) })
    await screen.findByRole('region', { name: 'Your HubSpot tasks' })
    await waitFor(() => {
      expect(picksAsked(calls)).toHaveLength(1)
    })
    expect(screen.queryByRole('region', { name: PART })).toBeNull()
    expect(screen.queryByText(SERVER_WORDS.noHubSpotUser)).toBeNull()
  })

  it('without the Research tick: asks nothing and shows nothing', async () => {
    width()
    const { calls } = openToday({
      signIn: signedInAs(
        'staff',
        ALL.filter((one) => one !== 'companies.research'),
      ),
    })
    await screen.findByRole('region', { name: 'Your HubSpot tasks' })
    expect(screen.queryByRole('region', { name: PART })).toBeNull()
    expect(picksAsked(calls)).toEqual([])
  })
})
