/**
 * Where a Today row's buttons go (the PLAN-V29 M1 browser check, T5-6; PLAN-V33 T4-3's tiles):
 * beside its words only once the row's own tile leaves the words room, never by the screen's width
 * alone. Each tile is a container (`@container`), and a row with buttons asks its tile's width:
 * 36rem. Your day's meetings ask it too, though they have one button: the time takes a column of
 * their narrow tile. Before, a row went side by side at the screen's `sm` width, so in Today's
 * narrow column on a laptop a deal line's words got 0px at 1024, 31px at 1280 and 95px at 1440.
 *
 * jsdom draws no layout, so this reads the classes that decide it; `scripts/today-page.js` checks
 * the widths in a real browser at 1440, 1280 and 390px. Made-up names only.
 */
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions } from '@/api/types'
import { PICKS, picksPage } from '@/apps/research/test-accounts'
import { signedInAs } from '@/apps/research/test-reports'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { showOnScreen } from '../voice/on-screen'
import { bentoDay, TEST_NOW } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const OPTIONS = '/api/v1/companies/call-notes/options'

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

/** Jo Sample, who sees every tile: tasks, meetings, pre-reads, calls, deals and her picks. */
const JO = signedInAs('staff', [
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.research',
  'companies.deals',
])

function openEveryTile() {
  mockApi({ [TODAY]: bentoDay(), [OPTIONS]: options(), [PICKS]: picksPage() })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), JO)
  return renderWithProviders(<TodayPage />, { queryClient, route: '/assistant' })
}

afterEach(() => {
  showOnScreen(null)
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])("Today's rows, on %s", (_width, size) => {
  it('go side by side only in a tile wide enough for their buttons, never by the screen alone', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openEveryTile()
    await screen.findByRole('region', { name: 'Worth a call this month' })
    // Log a call comes once the call notes switches are in.
    await screen.findAllByRole('button', { name: /^Log a call: Northwind/ })

    const tiles = [...document.querySelectorAll('[data-slot="today-tile"]')]
    expect(tiles).toHaveLength(6)
    for (const tile of tiles) expect(tile).toHaveClass('@container')

    // Next up's item is its own shape: its buttons always sit under its words.
    const rows = [...document.querySelectorAll<HTMLElement>('article[data-row]')].filter(
      (row) => row.dataset.row !== 'next-up',
    )
    const withButtons = rows.filter((row) => row.children.length > 1)
    const kinds = new Set(withButtons.map((row) => (row.dataset.row ?? '').split(':')[0]))
    expect(kinds).toEqual(new Set(['meeting', 'move', 'pick']))
    for (const row of rows) {
      // Never side by side by the screen's width alone.
      expect([...row.classList].filter((name) => /^[a-z0-9]+:flex-row$/.test(name))).toEqual([])
      expect(row).toHaveClass('flex-col', 'sm:@xl:flex-row', 'sm:@xl:items-center')
    }
    for (const row of withButtons) {
      const [, buttons] = row.children
      expect(buttons, row.dataset.row).toHaveClass('sm:@xl:shrink-0')
    }
  })
})
