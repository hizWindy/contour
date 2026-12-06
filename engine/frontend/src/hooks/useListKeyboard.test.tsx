/**
 * The list keys (`useListKeyboard`) when a key is held down. The browser sends one keydown, then
 * repeats while the key stays down. J and K keep moving on each repeat, like the arrows. A page's
 * own letter runs once per press: the PLAN-V33 T3-5 check held D on Tasks, and each repeat ticked
 * the next task done in HubSpot, because the focus moves on to the next row after each Done. Today
 * has the same keys. Made-up names only.
 */
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { CallNoteOptions } from '@/api/types'
import { TEST_NOW, today } from '@/apps/assistant/today/fixtures'
import TodayPage from '@/apps/assistant/today'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { useListKeyboard } from './useListKeyboard'

const ROWS = ['t1', 't2', 't3', 't4', 't5']

function focusRow(id: string): void {
  document.querySelector<HTMLElement>(`[data-row="${id}"]`)?.focus()
}

/**
 * Five rows, wired as Today and Tasks wire theirs: J and K move the active row and its focus, and
 * D ticks the active row done, so it leaves and the next row takes the focus.
 */
function TaskList({ ticked }: { ticked: string[] }) {
  const [rows, setRows] = useState(ROWS)
  const [activeId, setActiveId] = useState<string | null>(null)
  useListKeyboard({
    ids: rows,
    activeId,
    onActiveChange: (id) => {
      setActiveId(id)
      focusRow(id)
    },
    letters: {
      d: (id) => {
        ticked.push(id)
        const next = rows[rows.indexOf(id) + 1] ?? null
        setRows(rows.filter((row) => row !== id))
        setActiveId(next)
        if (next) focusRow(next)
      },
    },
  })
  return (
    <ul>
      {rows.map((id) => (
        <li key={id} data-row={id} tabIndex={-1} aria-current={id === activeId || undefined}>
          {id}
        </li>
      ))}
    </ul>
  )
}

function active(): string | null {
  return document.querySelector('[aria-current="true"]')?.textContent ?? null
}

describe('a held key', () => {
  it('a held D runs once: its repeats tick nothing more', async () => {
    const ticked: string[] = []
    const { user } = renderWithProviders(<TaskList ticked={ticked} />)
    await user.keyboard('j')
    // One press and four repeats, as a browser sends them.
    await user.keyboard('{d>5}')
    expect(ticked).toEqual(['t1'])
    expect(active()).toBe('t2')
    expect(screen.getByText('t2')).toHaveFocus()
  })

  it('D pressed again, not held, runs again', async () => {
    const ticked: string[] = []
    const { user } = renderWithProviders(<TaskList ticked={ticked} />)
    await user.keyboard('j')
    await user.keyboard('d')
    await user.keyboard('d')
    expect(ticked).toEqual(['t1', 't2'])
    expect(active()).toBe('t3')
  })

  it('J and K keep moving while held', async () => {
    const ticked: string[] = []
    const { user } = renderWithProviders(<TaskList ticked={ticked} />)
    await user.keyboard('{j>4}')
    expect(active()).toBe('t4')
    await user.keyboard('{k>2}')
    expect(active()).toBe('t2')
    expect(ticked).toEqual([])
  })
})

describe('on Today', () => {
  const TODAY = '/api/v1/companies/assistant/today'
  const OPTIONS = '/api/v1/companies/call-notes/options'
  const TASKS = '/api/v1/companies/assistant/tasks'

  const options: CallNoteOptions = {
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

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
  })

  it('a held D sends one Done to HubSpot', async () => {
    const done = () => new Response(null, { status: 204 })
    // Tasks only: once t1 is done, Next up is t2, which a repeat of D would tick too.
    const calls = mockApi({
      [TODAY]: today({ meetings: [], deal_steps: [] }),
      [OPTIONS]: options,
      [`${TASKS}/t1/done`]: done,
      [`${TASKS}/t2/done`]: done,
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    const { user } = renderWithProviders(<TodayPage />, { queryClient, route: '/assistant' })
    // Today's bento (PLAN-V33 T4-3): J lands on Next up, the overdue t1, first.
    await screen.findByRole('region', { name: 'Next up' }, { timeout: 5000 })
    const sent = () =>
      calls
        .filter((call) => call.method === 'POST' && call.path.endsWith('/done'))
        .map((call) => call.path)

    await user.keyboard('j')
    await user.keyboard('{d>5}')
    await waitFor(() => {
      expect(sent()).toEqual([`${TASKS}/t1/done`])
    })
    // Nothing more goes after a pause: the repeats sent nothing.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(sent()).toEqual([`${TASKS}/t1/done`])
  })
})
