/**
 * Status updates' count in the side menu (PLAN-V38 choice 1, T3-3): how many of my updates wait
 * for my check, from `GET /strategy-meeting/updates/count`. Nothing with none, nothing asked
 * without either tick, and a save reads it again. Made-up names only (Sam Sample).
 */
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { updatesKeys, updatesSaved } from '@/api/hooks/strategy-updates'
import { renderWithProviders } from '@/test/render'
import { UpdatesToCheck } from '../menu-count'
import { pageAfter, updatesPage } from './fixtures'
import { BASE, sam, serveUpdates } from './test-server'

const COUNT = `${BASE}/count`

function asked(calls: readonly { path: string }[]): string[] {
  return calls.filter((call) => call.path !== '/api/v1/auth/me').map((call) => call.path)
}

describe("Status updates' count in the menu", () => {
  it('counts the updates I have to check, from its own read', async () => {
    const { calls, queryClient } = serveUpdates()
    renderWithProviders(<UpdatesToCheck />, { queryClient })
    expect(await screen.findByText(', 2 updates to check')).toBeInTheDocument()
    expect(asked(calls)).toEqual([COUNT])
  })

  it('reads it again after a save, and shows nothing with none to check', async () => {
    const server = serveUpdates()
    renderWithProviders(<UpdatesToCheck />, { queryClient: server.queryClient })
    await screen.findByText(', 2 updates to check')
    const page = updatesPage()
    server.state.page = pageAfter(
      page,
      page.items.map((item) => item.project_id),
    )
    updatesSaved(server.queryClient)
    await waitFor(() => {
      expect(document.querySelector('[data-slot="menu-count"]')).toBeNull()
    })
    expect(asked(server.calls)).toEqual([COUNT, COUNT])
    expect(server.queryClient.getQueryData(updatesKeys.count())).toEqual({
      meeting_on: '2026-12-22',
      to_check: 0,
    })
  })

  it('asks nothing without a tick', () => {
    const { calls, queryClient } = serveUpdates({ signIn: sam('staff', ['companies.companies']) })
    renderWithProviders(<UpdatesToCheck />, { queryClient })
    expect(document.querySelector('[data-slot="menu-count"]')).toBeNull()
    expect(asked(calls)).toEqual([])
  })
})
