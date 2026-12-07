/**
 * Calendar in the profile menu (PLAN-V35 T6-2, choice 40): "Connect Outlook calendar", or who is
 * connected and Disconnect, with the part the frame draws for them. Against the fake backend
 * (`fake-server.ts`). The rows are drawn in a menu as the profile menu draws them, with the
 * frame's part beside it. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { renderWithProviders } from '@/test/render'
import { CalendarAccountItems } from './account-items'
import { closeDisconnect } from './disconnect-store'
import {
  calendarServer,
  CONNECTION_PATH,
  refused,
  sentTo,
  START_PATH,
  type CalendarServerOptions,
} from './fake-server'
import { MICROSOFT_ADDRESS, NOT_CONNECTED, OFF, RECONNECT } from './fixtures'
import { CalendarFrame } from './frame'
import { connectingDone, outside } from './use-connect'

function renderMenu() {
  return renderWithProviders(
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <CalendarAccountItems />
          <DropdownMenuItem>Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CalendarFrame />
    </>,
  )
}

/** Opens the menu once the frame's read is in, as a person would: the app has been open a moment. */
async function openMenu(options: CalendarServerOptions = {}) {
  const server = calendarServer(options)
  const view = renderMenu()
  await waitFor(() => {
    expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(1)
  })
  await view.user.click(screen.getByRole('button', { name: 'Account' }))
  const menu = await screen.findByRole('menu')
  return { ...view, server, menu }
}

const rows = (menu: HTMLElement): string[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((row) => row.textContent)

beforeEach(() => {
  connectingDone()
  closeDisconnect()
})

afterEach(() => {
  connectingDone()
  closeDisconnect()
  toast.dismiss()
})

describe('Calendar in the profile menu', () => {
  it('offers Connect to someone not connected, and the sign-in starts though the menu has closed', async () => {
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user, server, menu } = await openMenu({ connection: NOT_CONNECTED })

    await waitFor(() => {
      expect(rows(menu)).toEqual(['Connect Outlook calendar', 'Sign out'])
    })
    await user.click(within(menu).getByRole('menuitem', { name: 'Connect Outlook calendar' }))

    await waitFor(() => {
      expect(go).toHaveBeenCalledWith(MICROSOFT_ADDRESS)
    })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(sentTo(server, 'POST', START_PATH)).toHaveLength(1)
  })

  it('says a refusal in the server’s words, and opens nothing', async () => {
    const go = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const { user, menu } = await openMenu({
      connection: NOT_CONNECTED,
      start: () =>
        refused(
          409,
          'calendar_off',
          "Calendar isn't set up yet",
          "An admin needs to add Contour's Microsoft app.",
        ),
    })

    await user.click(
      await within(menu).findByRole('menuitem', { name: 'Connect Outlook calendar' }),
    )

    expect(
      await screen.findByText("An admin needs to add Contour's Microsoft app."),
    ).toBeInTheDocument()
    expect(go).not.toHaveBeenCalled()
  })

  it('says who is connected, and Disconnect asks first', async () => {
    const { user, server, menu } = await openMenu()

    await waitFor(() => {
      expect(rows(menu)).toEqual(['Disconnect Outlook calendar', 'Sign out'])
    })
    expect(menu.querySelector('[data-slot="outlook-state"]')).toHaveTextContent(
      'Outlook connected as jo.sample@example.test',
    )
    await user.click(within(menu).getByRole('menuitem', { name: 'Disconnect Outlook calendar' }))

    const card = await screen.findByRole('alertdialog', {
      name: 'Disconnect your Outlook calendar?',
    })
    expect(card).toHaveTextContent('Contour deletes your saved Microsoft sign-in.')
    expect(card).toHaveTextContent('Meetings already booked stay in Outlook.')
    // Nothing is sent until the person says so.
    expect(sentTo(server, 'DELETE', CONNECTION_PATH)).toHaveLength(0)

    await user.click(within(card).getByRole('button', { name: 'Disconnect' }))

    expect(await screen.findByText('Outlook calendar disconnected.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(sentTo(server, 'DELETE', CONNECTION_PATH)).toHaveLength(1)

    // The menu now offers Connect.
    await user.click(screen.getByRole('button', { name: 'Account' }))
    const again = await screen.findByRole('menu')
    await waitFor(() => {
      expect(rows(again)).toEqual(['Connect Outlook calendar', 'Sign out'])
    })
  })

  it('sends nothing when the person cancels', async () => {
    const { user, server, menu } = await openMenu()

    await user.click(
      await within(menu).findByRole('menuitem', { name: 'Disconnect Outlook calendar' }),
    )
    const card = await screen.findByRole('alertdialog')
    await user.click(within(card).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(sentTo(server, 'DELETE', CONNECTION_PATH)).toHaveLength(0)
  })

  it('keeps the card open and says why when Disconnect fails', async () => {
    const { user, server, menu } = await openMenu({
      disconnect: () =>
        refused(500, 'server_error', 'Something went wrong on our side', 'Try again in a minute.'),
    })

    await user.click(
      await within(menu).findByRole('menuitem', { name: 'Disconnect Outlook calendar' }),
    )
    const card = await screen.findByRole('alertdialog')
    await user.click(within(card).getByRole('button', { name: 'Disconnect' }))

    expect(await screen.findByText('Something went wrong on our side')).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Disconnect' })).toBeEnabled()
    expect(sentTo(server, 'DELETE', CONNECTION_PATH)).toHaveLength(1)
  })

  it('says Outlook needs a new sign-in when Microsoft refused the saved one', async () => {
    const { menu } = await openMenu({ connection: RECONNECT })

    await waitFor(() => {
      expect(rows(menu)).toEqual(['Connect Outlook calendar', 'Sign out'])
    })
    expect(menu.querySelector('[data-slot="outlook-state"]')).toHaveTextContent(
      'Outlook needs a new sign-in.',
    )
  })

  it('has no row while Calendar is off: no button that could not work', async () => {
    const { menu } = await openMenu({ connection: OFF })

    expect(rows(menu)).toEqual(['Sign out'])
    expect(menu.querySelector('[data-slot="outlook-state"]')).toBeNull()
  })

  it('shows a Viewer whether Outlook is connected, and no row that changes it', async () => {
    const { menu } = await openMenu({ role: 'viewer' })

    await waitFor(() => {
      expect(menu.querySelector('[data-slot="outlook-state"]')).toHaveTextContent(
        'Outlook connected as jo.sample@example.test',
      )
    })
    expect(rows(menu)).toEqual(['Sign out'])
  })

  it('shows a Viewer who is not connected nothing', async () => {
    const { menu } = await openMenu({ role: 'viewer', connection: NOT_CONNECTED })

    expect(rows(menu)).toEqual(['Sign out'])
  })

  it('has no row, and asks for nothing, without the tick', async () => {
    const server = calendarServer({ features: ['companies.companies'] })
    const { user } = renderMenu()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me').length).toBeGreaterThan(0)
    })
    await user.click(screen.getByRole('button', { name: 'Account' }))
    const menu = await screen.findByRole('menu')

    expect(rows(menu)).toEqual(['Sign out'])
    expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(0)
  })

  it('reads whether Outlook is connected once, for the frame and the menu together', async () => {
    const { server, menu } = await openMenu()

    await within(menu).findByRole('menuitem', { name: 'Disconnect Outlook calendar' })
    expect(sentTo(server, 'GET', CONNECTION_PATH)).toHaveLength(1)
  })
})
