/**
 * Today's "Jump on this now" (PLAN-V30 T2-3): the big moves Core Signal saw at my companies, first
 * after the tasks, only while there is one, each as My accounts says it, with Open. J and K reach
 * them, Enter opens the company (or the lead's card), and L logs a call with a HubSpot company.
 * Made-up names only: Sample Freight Pty Ltd, Sample Raising Pty Ltd.
 */
import { act, screen, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions, Today, TodayMove } from '@/api/types'
import { PICKS, noPicks } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { closeCard } from '../card/store'
import { showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import { TEST_NOW, today } from './fixtures'
import TodayPage from './index'
import { companyOf, moveHref, moveReason, moveRowId, rowsOf } from './rows'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'
const PART = 'Jump on this now'
const LEAD_ID = '44444444-4444-4444-8444-444444444444'

const COO: TodayMove = {
  id: 41,
  name: 'Sample Freight Pty Ltd',
  hubspot_id: '990000103',
  link: null,
  kind: 'new_leader',
  words: 'Jump on this now: a new COO',
  on: '2026-11-12',
  found_at: '2026-11-17T20:00:00Z',
}
// The same change saw a jump too: one saved change, two lines.
const JUMP: TodayMove = {
  ...COO,
  kind: 'headcount_jump',
  words: 'Jump on this now: headcount up 18% since the last read (220 to 260)',
  on: null,
}
const RAISE: TodayMove = {
  id: 42,
  name: 'Sample Raising Pty Ltd',
  hubspot_id: null,
  link: `/leads/${LEAD_ID}`,
  kind: 'capital_raise',
  words: 'Jump on this now: raised money in October 2026 (Series B)',
  on: '2026-10-30',
  found_at: '2026-11-16T20:00:00Z',
}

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

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function openToday(answer: Today) {
  mockApi({ [TODAY]: answer, [OPTIONS]: options(), [PICKS]: noPicks('No list this month yet.') })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(
    queryKeys.auth.me(),
    signedInAs('staff', [
      'companies.companies',
      'companies.call_logs',
      'companies.meetings',
      'lead_finder.results',
    ]),
  )
  return renderWithProviders(
    <>
      <TodayPage />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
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

describe('a move, in plain code', () => {
  it('says the move as My accounts does, without "Jump on this now" again', () => {
    expect(moveReason(COO)).toEqual({
      kind: 'leader',
      text: 'A new COO',
      day: '2026-11-12',
      source: 'Core Signal',
      url: null,
      jump: true,
    })
    // No day of its own: the day Core Signal saw it, in Melbourne (7 am on 18 Nov).
    expect(moveReason(JUMP)).toMatchObject({
      kind: 'growth',
      text: 'Headcount up 18% since the last read (220 to 260)',
      day: '2026-11-18',
    })
    expect(moveReason(RAISE).kind).toBe('growth')
    expect(moveReason({ ...COO, words: 'A new office in Perth' }).text).toBe(
      'A new office in Perth',
    )
  })

  it('opens the company, or the lead for one not in HubSpot, and never another site', () => {
    expect(moveHref(COO)).toBe('/companies/990000103')
    expect(moveHref(RAISE)).toBe(`/leads/${LEAD_ID}`)
    expect(moveHref({ hubspot_id: null, link: 'https://example.com/leads/1' })).toBeNull()
    expect(moveHref({ hubspot_id: null, link: '//example.com/leads/1' })).toBeNull()
    // A browser reads `/\host` as `//host`, another site.
    expect(moveHref({ hubspot_id: null, link: '/\\example.com/leads/1' })).toBeNull()
    expect(moveHref({ hubspot_id: null, link: null })).toBeNull()
  })

  it('gives each line its own row, after the tasks and before the meetings', () => {
    expect(moveRowId(COO)).not.toBe(moveRowId(JUMP))
    const rows = rowsOf(today({ moves: [COO, RAISE] }), { soonOpen: false })
    const kinds = rows.map((row) => row.kind)
    expect(kinds.indexOf('move')).toBe(kinds.lastIndexOf('task') + 1)
    expect(kinds.lastIndexOf('move')).toBeLessThan(kinds.indexOf('meeting'))
    // L and V: a HubSpot company only.
    const [coo, raise] = rows.filter((row) => row.kind === 'move')
    expect(companyOf(coo)).toEqual({ key: '990000103', name: 'Sample Freight Pty Ltd' })
    expect(companyOf(raise)).toBeNull()
  })
})

describe("Today's Jump on this now", () => {
  it('shows each move after the tasks, with its company, its words, Core Signal and its day', async () => {
    openToday(today({ moves: [COO, JUMP, RAISE] }))
    const region = await screen.findByRole('region', { name: PART })
    const part = within(region)
    const lines = part.getAllByRole('article')
    expect(lines).toHaveLength(3)
    const coo = within(lines[0])
    expect(coo.getByText('Sample Freight Pty Ltd')).toBeInTheDocument()
    expect(coo.getByText('A new COO')).toBeVisible()
    expect(coo.getByText('Core Signal')).toBeInTheDocument()
    expect(coo.getByText('12 Nov 2026')).toBeInTheDocument()
    // The title says it once: no line says "Jump on this now" again.
    expect(part.getAllByText(PART)).toHaveLength(1)
    expect(coo.getByRole('link', { name: /^Open: Sample Freight Pty Ltd/ })).toHaveAttribute(
      'href',
      '/companies/990000103',
    )
    expect(within(lines[2]).getByRole('link', { name: /^Open: Sample Raising/ })).toHaveAttribute(
      'href',
      `/leads/${LEAD_ID}`,
    )
    // After the tasks, before the meetings.
    const tasks = screen.getByRole('region', { name: 'Your HubSpot tasks' })
    const meetings = screen.getByRole('region', { name: 'Your meetings today and tomorrow' })
    expect(tasks.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(region.compareDocumentPosition(meetings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The line under the title names Today's own parts, as before.
    expect(
      screen.getByText(
        'Your HubSpot tasks, meetings, calls to confirm and deals that need a nudge, the most urgent first.',
      ),
    ).toBeInTheDocument()
  })

  it('shows no part while there is no move, or from a server that sends none', async () => {
    const { unmount } = openToday(today({ moves: [] }))
    await screen.findByRole('region', { name: 'Your HubSpot tasks' })
    expect(screen.queryByRole('region', { name: PART })).toBeNull()
    unmount()
    openToday(today())
    await screen.findByRole('region', { name: 'Your HubSpot tasks' })
    expect(screen.queryByRole('region', { name: PART })).toBeNull()
  })

  it('J reaches the moves, Enter opens the company, and L logs a call with it', async () => {
    const { user } = openToday(today({ parts: ['deals'], moves: [COO, RAISE] }))
    const part = within(await screen.findByRole('region', { name: PART }))
    await user.keyboard('j')
    const coo = part.getAllByRole('article')[0]
    expect(coo).toHaveAttribute('aria-current', 'true')
    expect(coo).toHaveFocus()
    await user.keyboard('l')
    const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(panel).getAllByText(/Sample Freight/).length).toBeGreaterThan(0)
  })

  it('Enter on a lead not in HubSpot opens its card', async () => {
    const { user } = openToday(today({ parts: ['deals'], moves: [COO, RAISE] }))
    await screen.findByRole('region', { name: PART })
    await user.keyboard('j')
    await user.keyboard('j')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent(`/leads/${LEAD_ID}`)
  })

  it('nothing due today: the moves show under it, first', async () => {
    openToday(
      today({
        tasks: [],
        meetings: [],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
        moves: [COO],
      }),
    )
    expect(await screen.findByRole('heading', { name: 'Nothing due today.' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: PART })).toBeInTheDocument()
  })
})
