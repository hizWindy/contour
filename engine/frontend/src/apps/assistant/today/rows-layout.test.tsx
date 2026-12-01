/**
 * Where a Today row's buttons go (the PLAN-V29 M1 browser check, T5-6): beside its words only once
 * the row's own card leaves the words room, never by the screen's width alone. Each part is a
 * container (`@container`), and the row asks its card's width: 20rem for one short button, 36rem
 * for two or three. Before, a row went side by side at the screen's `sm` width, so in Today's
 * narrow column on a laptop a deal line's words got 0px at 1024, 31px at 1280 and 95px at 1440.
 *
 * jsdom draws no layout, so this reads the classes that decide it; the widths themselves were
 * checked in a real browser at 1024, 1280, 1440 and 390px. Made-up names only.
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
import { amberStep, deal, SAMPLE, step, TEST_NOW, today } from './fixtures'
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

/** Jo Sample, who sees every part: tasks, meetings, pre-reads, calls, deals and her picks. */
const JO = signedInAs('staff', [
  'companies.companies',
  'companies.call_logs',
  'companies.meetings',
  'companies.research',
  'companies.deals',
])

/** A row of every kind: two or three buttons, or one short one. */
const SEVERAL = new Set(['task', 'step', 'deal'])
const ONE = new Set(['meeting', 'pre-read', 'calls', 'pick'])

function openEveryKind() {
  mockApi({
    [TODAY]: today({
      parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
      pre_reads: [
        {
          form_id: '7a1c2b3d-1111-2222-3333-444444444444',
          title: 'Design review',
          starts_at: '2026-11-20T14:00:00+11:00',
          company: SAMPLE,
          sent_by: 'Sam Sample',
        },
      ],
      deal_steps: [step(), amberStep()],
      deals: [deal()],
    }),
    [OPTIONS]: options(),
    [PICKS]: picksPage(),
  })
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
  it('go side by side only in a card wide enough for their buttons, never by the screen alone', async () => {
    size()
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    openEveryKind()
    await screen.findByRole('region', { name: 'Worth a call this month' })

    const parts = [...document.querySelectorAll('[data-slot="today-part"]')]
    expect(parts.length).toBe(6)
    for (const part of parts) expect(part).toHaveClass('@container')

    const rows = [...document.querySelectorAll<HTMLElement>('article[data-row]')]
    const kinds = new Set(rows.map((row) => (row.dataset.row ?? '').split(':')[0]))
    expect(kinds).toEqual(new Set([...SEVERAL, ...ONE]))
    for (const row of rows) {
      const kind = (row.dataset.row ?? '').split(':')[0] ?? ''
      const [, buttons] = row.children
      // Never side by side by the screen's width alone.
      expect([...row.classList].filter((name) => /^[a-z0-9]+:flex-row$/.test(name))).toEqual([])
      expect(row).toHaveClass('flex-col')
      const card = SEVERAL.has(kind) ? '@xl' : '@xs'
      expect(row, row.dataset.row).toHaveClass(`sm:${card}:flex-row`, `sm:${card}:items-center`)
      expect(buttons, row.dataset.row).toHaveClass(`sm:${card}:shrink-0`)
    }
  })
})
