/**
 * "Free times" in call prep (PLAN-V35 T6-5, choice 41), against the fake backend
 * (`fake-server.ts`): 3 slots for a connected person, "Connect Outlook calendar" for one who
 * isn't, and one press that opens the booking card filled with the contact being called. Then
 * every other state: no tick, Calendar off, a Viewer, no free time, and Outlook not answering.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { outlookDown, refused, sentTo, START_PATH } from '../fake-server'
import { MICROSOFT_ADDRESS, NOW } from '../fixtures'
import { connectingDone, outside } from '../use-connect'
import { bookingServer, FREE_TIMES_PATH } from './fake-server'
import { COMPANY, freeTimesOut, JO, noFreeTimes, WED_10, WED_11, WED_LABEL } from './fixtures'
import { FreeTimesBox } from './free-times-box'

const LAZY = 5000

function renderBox(
  props: Partial<Parameters<typeof FreeTimesBox>[0]> = {},
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <FreeTimesBox
      companyKey={COMPANY.id}
      companyName={COMPANY.name}
      person={{ id: JO.id, name: JO.name }}
      {...props}
    />,
  )
}

const box = (): HTMLElement | null => document.querySelector('[data-slot="free-times"]')

async function shown(): Promise<HTMLElement> {
  return waitFor(() => {
    const found = box()
    if (!found || found.querySelector('[data-slot="pending"]')) throw new Error('Not shown yet')
    return found
  })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  asLaptop()
  connectingDone()
})

afterEach(() => {
  connectingDone()
  toast.dismiss()
})

describe('Free times in call prep', () => {
  it('shows my 3 free times as buttons, each named for what it does', async () => {
    const server = bookingServer()
    renderBox()
    const times = await shown()
    expect(within(times).getByRole('heading', { level: 3, name: 'Free times' })).toBeVisible()
    expect(within(times).getByText('Your next free times. Press one to book it.')).toBeVisible()
    expect(
      within(times)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Wed 9 Dec, 10:00 am', 'Thu 10 Dec, 2:00 pm', 'Fri 11 Dec, 9:30 am'])
    expect(within(times).getByRole('button', { name: 'Book Wed 9 Dec, 10:00 am' })).toHaveAttribute(
      'aria-haspopup',
      'dialog',
    )
    // One read, for a meeting at their office, of the length the Calendar setting says.
    expect(sentTo(server, 'GET', FREE_TIMES_PATH).map((call) => call.search.toString())).toEqual([
      'place_kind=their_office',
    ])
  })

  it('opens the booking card with the time, the company and the person on the call, in one press', async () => {
    const server = bookingServer()
    const { user } = renderBox()
    const times = await shown()
    const wednesday = within(times).getByRole('button', { name: 'Book Wed 9 Dec, 10:00 am' })
    await user.click(wednesday)

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Book a meeting: Northwind' },
      { timeout: LAZY },
    )
    expect(await within(dialog).findByText(WED_LABEL)).toBeVisible()
    expect(within(dialog).getByText('Jo Sample')).toBeVisible()
    // What the card asked: ids and the time, never a name's email.
    expect(server.drafts()).toEqual([
      {
        company_id: COMPANY.id,
        contact_id: JO.id,
        starts_at: WED_10,
        minutes: 60,
        place_kind: 'their_office',
      },
    ])

    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    // The toast offers the Calendar tab, since the rep is still on the call's page.
    expect(screen.getByRole('button', { name: 'Open Calendar' })).toBeVisible()
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      source: 'call_prep',
      company_id: COMPANY.id,
      contact_id: JO.id,
      starts_at: WED_10,
    })
    expect(Date.parse(server.booked()[0]?.ends_at ?? '')).toBe(Date.parse(WED_11))
    // The card is gone, and the focus is back in the box.
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(box()?.contains(document.activeElement)).toBe(true)
    })
    // The times were read again after the booking.
    await waitFor(() => {
      expect(sentTo(server, 'GET', FREE_TIMES_PATH).length).toBeGreaterThan(1)
    })
  })

  it('starts the card with the company only on a cold call, and with no company for a lead not in HubSpot', async () => {
    const server = bookingServer()
    const { user, unmount } = renderBox({ person: null })
    await user.click(within(await shown()).getByRole('button', { name: /^Book Thu/ }))
    await screen.findByRole('dialog', { name: 'Book a meeting: Northwind' }, { timeout: LAZY })
    await waitFor(() => {
      expect(server.drafts()[0]).toMatchObject({ company_id: COMPANY.id })
    })
    expect(server.drafts()[0]).not.toHaveProperty('contact_id')
    unmount()

    const lead = renderBox({ companyKey: 'lead:12', companyName: 'Sample Logistics Pty Ltd' })
    await lead.user.click(within(await shown()).getByRole('button', { name: /^Book Thu/ }))
    await screen.findByRole(
      'dialog',
      { name: 'Book a meeting: Sample Logistics Pty Ltd' },
      { timeout: LAZY },
    )
    await waitFor(() => {
      expect(server.drafts().at(-1)).toMatchObject({ contact_id: JO.id })
    })
    expect(server.drafts().at(-1)).not.toHaveProperty('company_id')
  })

  it('says "Connect Outlook calendar" to someone who isn’t connected, and the button connects', async () => {
    const leave = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const server = bookingServer({ freeTimes: noFreeTimes('not_connected') })
    const { user } = renderBox()
    const times = await shown()
    expect(
      within(times).getByText('Connect your Outlook calendar to see your free times here.'),
    ).toBeVisible()
    expect(within(times).queryByRole('button', { name: /^Book / })).toBeNull()
    await user.click(within(times).getByRole('button', { name: 'Connect Outlook calendar' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', START_PATH)).toHaveLength(1)
    })
    // The browser goes to Microsoft's own address.
    await waitFor(() => {
      expect(leave).toHaveBeenCalledWith(MICROSOFT_ADDRESS)
    })
  })

  it('says the server’s words when the saved sign-in ran out', async () => {
    bookingServer({ freeTimes: noFreeTimes('reconnect') })
    renderBox()
    const times = await shown()
    expect(within(times).getByText('Connect your Outlook calendar again.')).toBeVisible()
    expect(within(times).getByRole('button', { name: 'Connect Outlook calendar' })).toBeVisible()
  })

  it('draws nothing and asks nothing without the Calendar tick', async () => {
    const server = bookingServer({ features: ['companies.call_prep'] })
    renderBox()
    await waitFor(() => {
      expect(sentTo(server, 'GET', '/api/v1/auth/me').length).toBeGreaterThan(0)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(box()).toBeNull()
    expect(sentTo(server, 'GET', FREE_TIMES_PATH)).toEqual([])
  })

  it('draws nothing while Calendar is switched off', async () => {
    bookingServer({ freeTimes: noFreeTimes('off') })
    renderBox()
    await waitFor(() => {
      expect(box()).toBeNull()
    })
  })

  it('draws nothing when the backend has no Calendar at all', async () => {
    const server = bookingServer({
      freeTimes: refused(404, 'not_found', 'Not found', 'Not on this backend.'),
    })
    renderBox()
    await waitFor(() => {
      expect(sentTo(server, 'GET', FREE_TIMES_PATH).length).toBeGreaterThan(0)
    })
    await waitFor(() => {
      expect(box()).toBeNull()
    })
  })

  it('shows a Viewer the times as words, with nothing to press', async () => {
    bookingServer({ role: 'viewer' })
    renderBox()
    const times = await shown()
    expect(within(times).getByText('Your next free times.')).toBeVisible()
    expect(
      within(times)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Wed 9 Dec, 10:00 am', 'Thu 10 Dec, 2:00 pm', 'Fri 11 Dec, 9:30 am'])
    expect(within(times).queryByRole('button')).toBeNull()
  })

  it('says so when there is no free time', async () => {
    bookingServer({ freeTimes: freeTimesOut({ slots: [] }) })
    renderBox()
    expect(
      within(await shown()).getByText('No free times in the next 5 working days.'),
    ).toBeVisible()
  })

  it('says Outlook didn’t answer, with Try again', async () => {
    const server = bookingServer({ freeTimes: outlookDown() })
    const { user } = renderBox()
    const times = await shown()
    expect(
      within(times).getByText("Outlook didn't answer, so your free times aren't here."),
    ).toBeVisible()
    server.set({ freeTimes: freeTimesOut() })
    await user.click(within(times).getByRole('button', { name: 'Try again' }))
    expect(await within(times).findByRole('button', { name: /^Book Wed/ })).toBeVisible()
  })

  it('opens the card as a sheet from the bottom on a phone', async () => {
    asPhone()
    bookingServer()
    const { user } = renderBox()
    await user.click(within(await shown()).getByRole('button', { name: /^Book Fri/ }))
    const sheet = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: LAZY })
    expect(sheet).toHaveAttribute('data-slot', 'bottom-sheet')
  })
})
