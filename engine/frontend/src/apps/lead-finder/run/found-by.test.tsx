/**
 * "Found by: " in a run's feed (PLAN-V34 T2-4, choice 19, "Words on screen"): under a company's
 * "Researching ..." line, what found it, in the backend's words from `company_started`'s
 * `found_by`. Nothing shows for a company nothing found (typed, the watchlist) or in an old run.
 * Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { RunEvent } from '@/api/types'
import { FakeEventSource } from '@/test/fake-event-source'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { run, RUN_A, STAFF } from '../reset-delete/fixtures'
import { FOUND_BY, foundByLine } from './found-by'
import RunPage from './index'

function event(seq: number, type: RunEvent['type'], data: Record<string, unknown>): RunEvent {
  return { seq, type, created_at: '2026-12-06T03:00:00Z', data } as unknown as RunEvent
}

function started(seq: number, data: Record<string, unknown>): RunEvent {
  return event(seq, 'company_started', data)
}

describe('foundByLine', () => {
  it('says "Found by: " and the backend’s words', () => {
    expect(FOUND_BY).toBe('Found by: ')
    expect(
      foundByLine(started(1, { name: 'Northwind Advisory', found_by: 'Energy transition, Perth' })),
    ).toBe('Found by: Energy transition, Perth')
    expect(
      foundByLine(started(2, { name: 'Sample Logistics', found_by: 'Property Daily, Melbourne' })),
    ).toBe('Found by: Property Daily, Melbourne')
  })

  it('says nothing when nothing found the company, or in a run from before PLAN-V34', () => {
    for (const found_by of ['', '   ', null, undefined, 42]) {
      expect(foundByLine(started(1, { name: 'Northwind Advisory', found_by }))).toBeNull()
    }
    expect(foundByLine(started(1, { name: 'Northwind Advisory' }))).toBeNull()
    // Only a company's start says it.
    expect(
      foundByLine(event(1, 'company_done', { name: 'Northwind Advisory', found_by: 'Perth' })),
    ).toBeNull()
  })
})

describe('a run’s feed', () => {
  it('shows "Found by: " under the company it found, and nothing under a typed one', async () => {
    mockApi({
      '/api/v1/auth/me': STAFF,
      [`/api/v1/runs/${RUN_A}`]: run(RUN_A, { status: 'running', finished_at: null }),
      '/api/v1/lead-finder/leads': { total: 0, items: [] },
    })
    renderWithProviders(
      <Routes>
        <Route path="/runs/:runId" element={<RunPage />} />
      </Routes>,
      { route: `/runs/${RUN_A}` },
    )
    await waitFor(() => {
      expect(FakeEventSource.instances.length).toBeGreaterThan(0)
    })
    const source = FakeEventSource.last()
    act(() => {
      source.emitOpen()
      source.emitMessage(event(1, 'run_started', { mode: 'discovery', rules_version: 'r1' }))
      source.emitMessage(
        started(2, {
          name: 'Northwind Advisory',
          origin: 'web',
          found_by: 'Energy transition, Perth',
        }),
      )
      source.emitMessage(started(3, { name: 'Sample Logistics', origin: 'typed', found_by: '' }))
    })

    const feed = await screen.findByRole('list', { name: 'Run events' })
    const found = (await within(feed).findByText('Researching Northwind Advisory')).closest('li')
    expect(found).not.toBeNull()
    expect(
      within(found as HTMLElement).getByText('Found by: Energy transition, Perth'),
    ).toBeInTheDocument()

    const typed = within(feed).getByText('Researching Sample Logistics').closest('li')
    expect(typed).not.toBeNull()
    expect(typed).not.toHaveTextContent(FOUND_BY.trim())
    expect(within(feed).getAllByText(/^Found by: /)).toHaveLength(1)
  })
})
