/**
 * Kinder words (PLAN-V36 T3-2, choice 10): a Drop shows as "Not now", the Discard tier as "D", and
 * its action ("Do not list" in Levi's words) as "Not now". Only the words change: the stored values
 * stay `drop` and `discard`. `screen-words.test.ts` checks no page says the old words; this file
 * checks where the new ones show: the one list, an old run's feed line and the Research list.
 * Made-up names only: Northwind.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { RunEvent } from '@/api/types'
import { queryKeys } from '@/api/query'
import ResearchPage from '@/apps/research/index'
import { meAnswer, reportPage, reportRow, signedInAs } from '@/apps/research/test-reports'
import { describeEvent } from '@/hooks/run-events'
import { RESULT_LABELS, TIER_ACTIONS, TIER_LABELS, resultLabel } from '@/lib/labels'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'

describe('the one word list', () => {
  it('says Not now and D, and keeps the stored values', () => {
    expect(RESULT_LABELS.drop).toBe('Not now')
    expect(resultLabel('drop')).toBe('Not now')
    expect(TIER_LABELS.discard).toBe('D')
    expect(TIER_ACTIONS.discard).toBe('Not now')
    // The keys are the stored values: filters, addresses and old runs read the same.
    expect(Object.keys(RESULT_LABELS)).toEqual(['pass', 'director_review', 'watch', 'drop'])
    expect(Object.keys(TIER_LABELS)).toEqual(['A', 'B', 'C', 'discard'])
  })
})

describe("an old run's feed", () => {
  it('words a Drop saved before the change as Not now, since the website writes the line', () => {
    const event = {
      seq: 9,
      type: 'company_done',
      created_at: '2026-10-26T04:00:00Z',
      data: { name: 'Northwind', result: 'drop', score: 9, cost_usd: '0.40' },
    } as unknown as RunEvent
    expect(describeEvent(event).message).toBe('Northwind: Not now, score 9, US$0.40.')
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('the Research list on %s', (_, width) => {
  it('shows a Drop in tier D as "Not now · D"', async () => {
    width()
    mockApi({
      '/api/v1/auth/me': meAnswer('staff', ['companies.companies', 'companies.research']),
      '/api/v1/companies/research/reports': reportPage(
        [reportRow({ result: 'drop', tier: 'discard', score: 12 })],
        { total: 1 },
      ),
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      queryKeys.auth.me(),
      signedInAs('staff', ['companies.companies', 'companies.research']),
    )
    renderWithProviders(
      <Routes>
        <Route path="/research" element={<ResearchPage />} />
      </Routes>,
      { route: '/research', queryClient },
    )
    const table = await screen.findByRole('table', { name: 'Research reports' })
    await waitFor(() => {
      expect(within(table).queryAllByRole('link').length).toBeGreaterThan(0)
    })
    const [row] = within(table).getAllByRole('row').slice(1)
    expect(row).toHaveTextContent(/Not now.*D/)
    expect(row?.textContent).not.toMatch(/Drop|Discard|Do not list/)
  })
})
