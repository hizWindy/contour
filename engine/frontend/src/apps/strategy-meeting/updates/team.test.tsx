/**
 * Status updates' team tab (PLAN-V38 T3-3 and T3-4's view): a row for each person, with their
 * role, "2 of 4 ready", a mark in words and when they last saved; Remind, then "Reminded" (and
 * the server's plain words when someone reminded them first); "Check yours" on my own row; and
 * their projects under the row. The tile's "Remind Jo" too. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { JO } from './fixtures'
import StatusUpdatesPage from './index'
import {
  BASE,
  holdCalls,
  onTheDayBefore,
  problem,
  serveUpdates,
  writes,
  type UpdatesServer,
} from './test-server'

function open(options: UpdatesServer = {}, route = '/strategy-meeting/updates?tab=team') {
  const server = serveUpdates(options)
  const view = renderWithProviders(<StatusUpdatesPage />, {
    queryClient: server.queryClient,
    route,
  })
  return { ...server, ...view }
}

function row(name: string): HTMLElement {
  const found = screen
    .getAllByRole('listitem')
    .find(
      (item) =>
        item.getAttribute('data-slot') === 'team-row' && item.textContent?.includes(name) === true,
    )
  if (!found) throw new Error(`No row for ${name}`)
  return found
}

describe("Status updates' team tab", () => {
  it('shows each person: role, how many are ready, a mark, and when they last saved', async () => {
    onTheDayBefore()
    asLaptop()
    open()
    expect(await screen.findByRole('tab', { name: /^The team/, selected: true })).toBeVisible()
    await screen.findByText('Pat Sample')
    const me = row('Sam Sample')
    expect(within(me).getByText('(you)')).toBeVisible()
    expect(within(me).getByText('BD and CR rep')).toBeVisible()
    expect(within(me).getByText('2 of 4 ready')).toBeVisible()
    expect(within(me).getByText('2 drafts to check')).toBeVisible()
    expect(within(me).getByText('Last saved today, 8:40 am')).toBeVisible()
    expect(within(me).queryByRole('button', { name: /^Remind/ })).toBeNull()

    const jo = row('Jo Sample')
    expect(within(jo).getByText('Not started')).toBeVisible()
    expect(within(jo).getByText('Last saved 10 Dec')).toBeVisible()
    expect(within(row('Pat Sample')).getByText('Ready')).toBeVisible()
    expect(within(row('Pat Sample')).getByText('CR rep')).toBeVisible()
    expect(within(row('Lee Sample')).getByText('Nothing saved yet')).toBeVisible()
    expect(
      screen.getByText(
        "AI drafts everyone's updates the day before, so getting ready takes about 2 minutes.",
      ),
    ).toBeVisible()
  })

  it('reminds Jo, and the button becomes "Reminded", keeping the focus', async () => {
    onTheDayBefore()
    asLaptop()
    const { calls, user } = open()
    await screen.findByText('Pat Sample')
    const remind = within(row('Jo Sample')).getByRole('button', { name: 'Remind Jo Sample' })
    remind.focus()
    await user.keyboard('{Enter}')
    const done = await within(row('Jo Sample')).findByRole('status')
    expect(done).toHaveTextContent('Reminded')
    expect(done).toHaveFocus()
    expect(writes(calls)).toEqual(['POST /remind'])
    expect(calls.find((call) => call.path === `${BASE}/remind`)?.body).toEqual({
      person_id: JO.id,
    })
  })

  it('keeps the focus on Remind while it goes, and a second Enter sends nothing', async () => {
    onTheDayBefore()
    asLaptop()
    const hold = holdCalls((call) => call.path === `${BASE}/remind`)
    const { calls, user } = open({ held: hold.held })
    await screen.findByText('Pat Sample')
    const remind = within(row('Jo Sample')).getByRole('button', { name: 'Remind Jo Sample' })
    remind.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(remind).toHaveAttribute('aria-disabled', 'true')
    })
    expect(remind).not.toBeDisabled()
    expect(remind).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(writes(calls)).toEqual(['POST /remind'])

    hold.release()
    const done = await within(row('Jo Sample')).findByRole('status')
    expect(done).toHaveTextContent('Reminded')
    await waitFor(() => {
      expect(done).toHaveFocus()
    })
    expect(writes(calls)).toEqual(['POST /remind'])
  })

  it("says so in the server's words when someone reminded them first", async () => {
    onTheDayBefore()
    asLaptop()
    const words = 'Jo was reminded today already. You can remind them again tomorrow.'
    const { user } = open({ remind: () => problem(409, 'already_reminded', words) })
    await screen.findByText('Pat Sample')
    await user.click(within(row('Jo Sample')).getByRole('button', { name: 'Remind Jo Sample' }))
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(await within(row('Jo Sample')).findByText('Reminded')).toBeVisible()
  })

  it('opens my drafts from "Check yours", and folds the projects under a row', async () => {
    onTheDayBefore()
    asLaptop()
    const { user } = open()
    await screen.findByText('Pat Sample')
    const fold = within(row('Jo Sample')).getByRole('button', { name: "Show Jo's projects" })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    await user.click(fold)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    expect(within(row('Jo Sample')).getByText('Wide World Importers')).toBeVisible()
    // Its section, with its colour mark, as Key projects shows it.
    const section = row('Jo Sample').querySelector('[data-slot=update-section]')
    expect(section).toHaveTextContent('Focus follow-up projects · New head office')
    expect(section?.querySelector('[data-slot=section-mark]')).toHaveAttribute('data-tone', 'focus')
    expect(within(row('Jo Sample')).getByText('Shortlisted two buildings.')).toBeVisible()
    expect(within(row('Jo Sample')).getByText('Draft waiting')).toBeVisible()
    expect(within(row('Jo Sample')).getByText('Updated 24 Nov')).toBeVisible()

    await user.click(within(row('Sam Sample')).getByRole('button', { name: 'Check yours' }))
    expect(await screen.findByRole('tab', { name: /^Your updates/, selected: true })).toBeVisible()
    expect(screen.getByRole('heading', { level: 3, name: 'Northwind Traders' })).toBeVisible()
  })

  it("reminds from the Not started tile: 'Remind Jo', then 'Reminded'", async () => {
    onTheDayBefore()
    asLaptop()
    const { calls, user } = open({}, '/strategy-meeting/updates')
    const tile = await screen.findByRole('region', { name: 'Not started' })
    await user.click(await within(tile).findByRole('button', { name: 'Remind Jo' }))
    expect(await within(tile).findByText('Reminded')).toBeVisible()
    expect(writes(calls)).toEqual(['POST /remind'])
  })

  it('fits a phone: the rows, with the save bar showing only the count', async () => {
    onTheDayBefore()
    asPhone()
    open()
    await screen.findByText('Pat Sample')
    const bar = screen.getByRole('region', { name: 'Save your updates' })
    expect(within(bar).getByText('2 of 4 ready')).toBeVisible()
    await waitFor(() => {
      expect(within(bar).queryByRole('button')).toBeNull()
    })
  })
})
