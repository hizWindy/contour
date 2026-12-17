/**
 * A card's quick changes by keyboard, on a laptop and on a phone (PLAN-V38 T3-5): "Don't fill",
 * "Fill it", "Keep the old one" and "Use the draft" keep the keyboard's focus.
 *
 * - **While a change is on its way,** the pressed button is marked as off (`aria-disabled`), never
 *   `disabled`: Chrome drops a disabled button's focus to the page itself, so a second Enter did
 *   nothing. A second press meanwhile sends nothing more.
 * - **Once the card comes back,** the same button says the other word, with the focus still on it.
 * - **On a phone,** "Keep the old one" confirms the old update at once, so Undo takes the focus
 *   for the 5 seconds, as each hold does.
 *
 * Made-up names only (Sam Sample, Northwind).
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { NORTHWIND } from './fixtures'
import StatusUpdatesPage from './index'
import { BASE, onTheDayBefore, serveUpdates, slowChanges, writes } from './test-server'

function open(size: 'laptop' | 'phone') {
  if (size === 'laptop') asLaptop()
  else asPhone()
  onTheDayBefore()
  const changes = slowChanges()
  const server = serveUpdates({ slow: changes.slow })
  const view = renderWithProviders(<StatusUpdatesPage />, {
    queryClient: server.queryClient,
    route: '/strategy-meeting/updates',
  })
  return { ...server, ...view, release: changes.release }
}

/** Northwind's card: the first of the drafts, and the phone's "Draft 1 of 2". */
async function northwindCard(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
  return heading.closest('article') as HTMLElement
}

function changesSent(calls: readonly Call[]): unknown[] {
  return calls.filter((call) => call.method === 'PATCH').map((call) => call.body)
}

/**
 * Enter on the focused button, and its change waits on the way: the button keeps the focus,
 * marked as off and never `disabled`, and a second Enter sends nothing more.
 */
async function pressWhileItWaits(user: UserEvent, button: HTMLElement, calls: readonly Call[]) {
  expect(button).toHaveFocus()
  const before = changesSent(calls).length
  await user.keyboard('{Enter}')
  await waitFor(() => {
    expect(button).toHaveAttribute('aria-disabled', 'true')
  })
  expect(button).not.toBeDisabled()
  expect(button).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(changesSent(calls)).toHaveLength(before + 1)
}

/** The change has come back: the same button, with its new words, still has the focus. */
async function cameBack(button: HTMLElement, name: string, card: HTMLElement) {
  const now = await within(card).findByRole('button', { name })
  expect(now).toBe(button)
  await waitFor(() => {
    expect(now).not.toHaveAttribute('aria-disabled')
  })
  expect(now).toHaveFocus()
}

describe("A card's quick changes keep the keyboard's focus", () => {
  it('on a laptop: "Don\'t fill", then "Fill it"', async () => {
    const { calls, user, release } = open('laptop')
    const card = await northwindCard()
    const button = within(card).getByRole('button', { name: "Don't fill: Contract by" })
    button.focus()

    await pressWhileItWaits(user, button, calls)
    expect(changesSent(calls).at(-1)).toEqual({
      version: 1,
      fills: [{ field: 'close_date', fill: false }],
    })
    release()
    await cameBack(button, 'Fill it: Contract by', card)
    expect(within(card).getByText('Contract by stays empty.')).toBeVisible()

    await pressWhileItWaits(user, button, calls)
    expect(changesSent(calls).at(-1)).toEqual({
      version: 2,
      fills: [{ field: 'close_date', fill: true }],
    })
    release()
    await cameBack(button, "Don't fill: Contract by", card)
    expect(writes(calls)).toEqual([`PATCH /${NORTHWIND}`, `PATCH /${NORTHWIND}`])
  })

  it('on a laptop: "Keep the old one", then "Use the draft"', async () => {
    const { calls, user, release } = open('laptop')
    const card = await northwindCard()
    const button = within(card).getByRole('button', { name: 'Keep the old one' })
    button.focus()

    await pressWhileItWaits(user, button, calls)
    expect(changesSent(calls).at(-1)).toEqual({ version: 1, choice: 'keep_old' })
    release()
    await cameBack(button, 'Use the draft', card)
    expect(within(card).getByText('Keeping the old update')).toBeVisible()

    await pressWhileItWaits(user, button, calls)
    expect(changesSent(calls).at(-1)).toEqual({ version: 2, choice: 'draft' })
    release()
    await cameBack(button, 'Keep the old one', card)
    expect(within(card).getByText('Will be saved')).toBeVisible()
  })

  it('on a phone: "Don\'t fill", then "Fill it"', async () => {
    const { calls, user, release } = open('phone')
    expect(await screen.findByText('Draft 1 of 2')).toBeVisible()
    const card = await northwindCard()
    const button = within(card).getByRole('button', { name: "Don't fill: Contract by" })
    button.focus()

    await pressWhileItWaits(user, button, calls)
    release()
    await cameBack(button, 'Fill it: Contract by', card)
    await pressWhileItWaits(user, button, calls)
    release()
    await cameBack(button, "Don't fill: Contract by", card)
    expect(screen.getByText('Draft 1 of 2')).toBeVisible()
  })

  it('on a phone: "Keep the old one" holds with Undo, then "Use the draft"', async () => {
    const { calls, user, release } = open('phone')
    const card = await northwindCard()
    const button = within(card).getByRole('button', { name: 'Keep the old one' })
    button.focus()

    await pressWhileItWaits(user, button, calls)
    release()
    // A phone confirms the old update at once: Undo takes the focus for the 5 seconds.
    const bar = screen.getByRole('region', { name: 'Save your updates' })
    expect(await within(bar).findByRole('button', { name: 'Undo' })).toHaveFocus()
    expect(within(card).getByRole('button', { name: 'Use the draft' })).toBe(button)
    await user.keyboard('{Escape}')
    expect(await within(bar).findByRole('button', { name: 'Confirm the old update' })).toHaveFocus()
    expect(writes(calls)).toEqual([`PATCH /${NORTHWIND}`, 'POST /preview'])

    button.focus()
    await pressWhileItWaits(user, button, calls)
    expect(changesSent(calls).at(-1)).toEqual({ version: 2, choice: 'draft' })
    release()
    await cameBack(button, 'Keep the old one', card)
    expect(writes(calls)).toEqual([`PATCH /${NORTHWIND}`, 'POST /preview', `PATCH /${NORTHWIND}`])
    expect(calls.some((call) => call.path === `${BASE}/save`)).toBe(false)
  })
})
