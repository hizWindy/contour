/**
 * Admin, Settings' groups in a test (PLAN-V37 T3-2): from 1024px a side list of links ("Settings
 * groups"), under it one list to pick from ("Settings group"). These read and open an entry the
 * same way at either width, so a test can run on a laptop and a phone.
 *
 *     asPhone()
 *     const { user } = renderWithProviders(<AdminSettingsTab />)
 *     expect(await settingsEntries(user)).toEqual(['Money', 'Calendar', 'Names the mic learned'])
 *     await openSettingsEntry(user, 'Calendar')
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { expect } from 'vitest'

/** The side list, or null under 1024px. */
function sideList(): HTMLElement | null {
  return screen.queryByRole('navigation', { name: 'Settings groups' })
}

/** Waits for the settings to load: the side list, or the one list. */
async function loaded(): Promise<void> {
  await waitFor(() => {
    expect(sideList() ?? screen.queryByRole('combobox', { name: 'Settings group' })).not.toBeNull()
  })
}

/** Every entry's name, in order: the groups, then the names the mic learned and the server's. */
export async function settingsEntries(user: UserEvent): Promise<string[]> {
  await loaded()
  const side = sideList()
  if (side) {
    return within(side)
      .getAllByRole('link')
      .map((link) => link.textContent ?? '')
  }
  await user.click(screen.getByRole('combobox', { name: 'Settings group' }))
  const names = screen.getAllByRole('option').map((option) => option.textContent ?? '')
  await user.keyboard('{Escape}')
  return names
}

/**
 * Opens one entry by its name, as a person would. It waits for the entry: AI tasks shows once
 * the page knows the Platform admin is signed in.
 */
export async function openSettingsEntry(user: UserEvent, name: string): Promise<void> {
  await loaded()
  const side = sideList()
  if (side) {
    await user.click(await within(side).findByRole('link', { name }))
    return
  }
  await user.click(screen.getByRole('combobox', { name: 'Settings group' }))
  await user.click(await screen.findByRole('option', { name }))
}
