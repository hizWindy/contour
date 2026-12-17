/**
 * Status updates on a phone (PLAN-V38 "Screen sizes", T3-3's "Done when" at 390px): one draft at a
 * time ("Draft 1 of 2"), each with its own save in the bar at the bottom; Edit from the bottom;
 * Keep the old one confirms it; and the last one ends on "You're ready for tomorrow." with "Back to
 * Today". Made-up names only (Sam Sample, Northwind).
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HOLD_MS } from '@/lib/hold'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asPhone } from '@/test/screen'
import { CONTOSO, NORTHWIND } from './fixtures'
import StatusUpdatesPage from './index'
import { AFTERNOON, BASE, onTheDayBefore, serveUpdates, writes } from './test-server'

function open() {
  asPhone()
  const server = serveUpdates()
  const view = renderWithProviders(<StatusUpdatesPage />, {
    queryClient: server.queryClient,
    route: '/strategy-meeting/updates',
  })
  return { ...server, ...view }
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The bar pinned at the bottom: the count, and the draft's own button. */
function bar(): HTMLElement {
  return screen.getByRole('region', { name: 'Save your updates' })
}

describe('Status updates on a phone', () => {
  it('shows one draft at a time, and saves each with its own button', async () => {
    startManualClock()
    vi.setSystemTime(AFTERNOON)
    const { calls, user } = open()
    expect(await screen.findByText('Draft 1 of 2')).toBeVisible()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 3, name: 'Northwind Traders' })).toBeVisible()
    expect(within(bar()).getByText('2 of 4 ready')).toBeVisible()

    await user.click(within(bar()).getByRole('button', { name: 'Save to HubSpot' }))
    expect(await within(bar()).findByRole('button', { name: 'Undo' })).toHaveFocus()
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(writes(calls)).toEqual(['POST /preview', 'POST /save'])
    })
    expect(calls.find((call) => call.path === `${BASE}/save`)?.body).toEqual({
      items: [{ project_id: NORTHWIND, version: 1, write_id: 'write-01' }],
    })

    // The next one, as the second of this visit's two.
    expect(await screen.findByText('Draft 2 of 2')).toBeVisible()
    expect(screen.getByRole('heading', { level: 3, name: 'Contoso Pharmaceuticals' })).toBeVisible()
    const next = within(bar()).getByRole('button', { name: 'Save to HubSpot' })
    await waitFor(() => {
      expect(next).toHaveFocus()
    })
    await user.click(next)
    await within(bar()).findByRole('button', { name: 'Undo' })
    await wait(HOLD_MS)
    expect(
      await screen.findByRole('heading', { level: 2, name: "You're ready for tomorrow." }),
    ).toBeVisible()
    expect(screen.getByText('All 4 of your key projects are up to date.')).toBeVisible()
    const back = screen.getByRole('link', { name: 'Back to Today' })
    expect(back).toHaveAttribute('href', '/assistant')
    expect(back).toHaveFocus()
    expect(within(bar()).getByText('Saved to HubSpot at 4:12 pm')).toBeVisible()
    expect(writes(calls)).toEqual(['POST /preview', 'POST /save', 'POST /preview', 'POST /save'])
    expect(calls.filter((call) => call.path === `${BASE}/save`).at(-1)?.body).toEqual({
      items: [{ project_id: CONTOSO, version: 1, write_id: 'write-02' }],
    })
  })

  it('steps to the next draft and back, so one can wait for later', async () => {
    onTheDayBefore()
    const { user } = open()
    await screen.findByText('Draft 1 of 2')
    expect(screen.getByRole('button', { name: 'Previous draft' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Next draft' }))
    expect(await screen.findByText('Draft 2 of 2')).toBeVisible()
    expect(screen.getByRole('heading', { level: 3, name: 'Contoso Pharmaceuticals' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Previous draft' }))
    expect(await screen.findByText('Draft 1 of 2')).toBeVisible()
  })

  it('brings Edit up from the bottom, and says the change goes with this update', async () => {
    onTheDayBefore()
    const { user } = open()
    await screen.findByText('Draft 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit the update' })
    expect(sheet.closest('[data-slot="bottom-sheet"]') ?? sheet).toBeInTheDocument()
    expect(
      within(sheet).getByText(
        'Nothing goes to HubSpot yet. Your changes go with this update when you save it.',
      ),
    ).toBeVisible()
    expect(within(sheet).getByRole('textbox', { name: 'Status update' })).toHaveFocus()
  })

  it('confirms the old update with one tap of Keep the old one', async () => {
    startManualClock()
    vi.setSystemTime(AFTERNOON)
    const { calls, user } = open()
    await screen.findByText('Draft 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Keep the old one' }))
    await within(bar()).findByRole('button', { name: 'Undo' })
    expect(
      within(bar()).getAllByText('Confirming in 5 s. Nothing has been saved yet.'),
    ).toHaveLength(2)
    expect(writes(calls)).toEqual([`PATCH /${NORTHWIND}`, 'POST /preview'])
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      version: 1,
      choice: 'keep_old',
    })
    await wait(HOLD_MS)
    expect(await screen.findByText('Draft 2 of 2')).toBeVisible()
  })
})
