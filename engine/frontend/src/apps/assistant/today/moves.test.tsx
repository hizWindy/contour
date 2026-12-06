/**
 * Today's "Jump on this now" (PLAN-V30 T2-3): the big moves Core Signal saw at my companies. Since
 * PLAN-V33 T4-3 they come first in "Worth a call this month", wide and last, each company once with
 * its moves as tags, as My accounts says them, with Open. J and K reach them, Enter opens the
 * company (or the lead's card), and L logs a call with a HubSpot company. Made-up names only:
 * Sample Freight Pty Ltd, Sample Raising Pty Ltd.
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
import { asLaptop, asPhone } from '@/test/screen'
import { closeCard } from '../card/store'
import { showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import { TEST_NOW, today } from './fixtures'
import TodayPage from './index'
import { companyOf, moveHref, moveReason, moveRowId, rowsOf, worthRows } from './rows'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'
const TILE = 'Worth a call this month'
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

  it('gives a company one row, its newest move first, with the others under it', () => {
    expect(moveRowId(COO)).not.toBe(moveRowId(JUMP))
    const rows = worthRows(today({ moves: [COO, JUMP, RAISE] }), [])
    expect(rows.map((row) => row.id)).toEqual([moveRowId(COO), moveRowId(RAISE)])
    const [coo, raise] = rows
    expect(coo).toMatchObject({ kind: 'move', move: COO, also: [JUMP] })
    // L and V: a HubSpot company only.
    expect(companyOf(coo)).toEqual({ key: '990000103', name: 'Sample Freight Pty Ltd' })
    expect(companyOf(raise)).toBeNull()
  })

  it('comes last of the rows J and K move through, in Worth a call this month', () => {
    const rows = rowsOf(today({ moves: [COO, RAISE] }), { next: null, tomorrowOpen: false })
    expect(rows.map((row) => row.kind).slice(-2)).toEqual(['move', 'move'])
  })
})

describe("Today's Worth a call this month, with Jump on this now first (PLAN-V33 T4-3)", () => {
  it.each([
    ['1440px', asLaptop],
    ['390px', asPhone],
  ] as const)(
    'shows each company once, with its tags, Core Signal and its day, and Open, at %s',
    async (_, setWidth) => {
      setWidth()
      openToday(today({ moves: [COO, JUMP, RAISE] }))
      const region = await screen.findByRole('region', { name: TILE })
      const lines = within(region).getAllByRole('article')
      expect(lines).toHaveLength(2)
      const coo = within(lines[0])
      expect(coo.getByText('Sample Freight Pty Ltd')).toBeInTheDocument()
      expect(coo.getByText('Jump on this now')).toBeInTheDocument()
      // A tag for each move, its whole words on hover too.
      expect(coo.getByText('A new COO').closest('[title]')).toHaveAttribute('title', 'A new COO')
      expect(
        coo.getByText('Headcount up 18% since the last read (220 to 260)'),
      ).toBeInTheDocument()
      expect(coo.getByText('Core Signal')).toBeInTheDocument()
      expect(coo.getByText('12 Nov 2026')).toBeInTheDocument()
      expect(coo.getByRole('link', { name: /^Open: Sample Freight Pty Ltd/ })).toHaveAttribute(
        'href',
        '/companies/990000103',
      )
      // Log a call comes once the call notes switches are in.
      expect(
        await coo.findByRole('button', { name: /^Log a call: Sample Freight/ }),
      ).toBeInTheDocument()
      // A lead not in HubSpot: its card, and no call to log.
      const raise = within(lines[1])
      expect(raise.getByRole('link', { name: /^Open: Sample Raising/ })).toHaveAttribute(
        'href',
        `/leads/${LEAD_ID}`,
      )
      expect(raise.queryByRole('button', { name: /^Log a call/ })).toBeNull()
      // Wide and last.
      const tiles = [...document.querySelectorAll('[data-slot="today-tile"]')]
      expect(tiles.at(-1)).toBe(region)
    },
  )

  it('goes while there is no move and no pick, or from a server that sends none', async () => {
    const { unmount } = openToday(today({ moves: [] }))
    await screen.findByRole('region', { name: 'Next up' })
    expect(screen.queryByRole('region', { name: TILE })).toBeNull()
    unmount()
    openToday(today())
    await screen.findByRole('region', { name: 'Next up' })
    expect(screen.queryByRole('region', { name: TILE })).toBeNull()
  })

  it('J reaches the company, and L logs a call with it', async () => {
    asLaptop()
    const { user } = openToday(today({ parts: ['deals'], moves: [COO, RAISE] }))
    const tile = within(await screen.findByRole('region', { name: TILE }))
    await user.keyboard('j')
    const coo = tile.getAllByRole('article')[0]
    expect(coo).toHaveAttribute('aria-current', 'true')
    expect(coo).toHaveFocus()
    await user.keyboard('l')
    const panel = await screen.findByRole('dialog', {}, { timeout: 5000 })
    expect(within(panel).getAllByText(/Sample Freight/).length).toBeGreaterThan(0)
  })

  it('Enter on a lead not in HubSpot opens its card', async () => {
    asLaptop()
    const { user } = openToday(today({ parts: ['deals'], moves: [COO, RAISE] }))
    await screen.findByRole('region', { name: TILE })
    await user.keyboard('jj')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent(`/leads/${LEAD_ID}`)
  })

  it('nothing needs you today: the moves still show, last', async () => {
    openToday(
      today({
        tasks: [],
        meetings: [],
        calls: { to_confirm: 0, needs_look: 0 },
        deals: [],
        moves: [COO],
      }),
    )
    expect(await screen.findByText('Nothing needs you today.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: TILE })).toBeInTheDocument()
  })
})
