/**
 * "Free times" in call prep (PLAN-V35 T6-5, choice 41), against the fake backend
 * (`fake-server.ts`): 3 slots for a connected person, "Connect Outlook calendar" for one who
 * isn't, and one press that opens the booking card filled with the contact being called. While
 * that time is being booked its button is off (PLAN-V41 T1-2), so it is never booked twice. A card
 * that waits to be fixed opens again only on its own client's call (T1-6). Then every other state:
 * no tick, Calendar off, a Viewer, no free time, and Outlook not answering.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample, Sam Sample and Pat Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { outlookDown, refused, sentTo, START_PATH } from '../fake-server'
import { MICROSOFT_ADDRESS, NOW } from '../fixtures'
import { connectingDone, outside } from '../use-connect'
import { bookingServer, forgetBookings, FREE_TIMES_PATH } from './fake-server'
import {
  BOOKING_WORDS,
  COMPANY,
  draftFor,
  freeTimesOut,
  JO,
  noFreeTimes,
  SAM,
  UNDER_WHEN,
  WED_10,
  WED_11,
  WED_LABEL,
} from './fixtures'
import { FreeTimesBox } from './free-times-box'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame } from './in-frame'

const LAZY = 5000

function renderBox(
  props: Partial<Parameters<typeof FreeTimesBox>[0]> = {},
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <InFrame>
      <FreeTimesBox
        companyKey={COMPANY.id}
        companyName={COMPANY.name}
        person={{ id: JO.id, name: JO.name }}
        {...props}
      />
    </InFrame>,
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

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  asLaptop()
  connectingDone()
  forgetBookings()
})

afterEach(() => {
  connectingDone()
  forgetBookings()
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
    expect(await within(dialog).findByText(WED_LABEL, UNDER_WHEN)).toBeVisible()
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
    // The card is gone at once, and the focus is back on the time it came from.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(box()?.contains(document.activeElement)).toBe(true)
    })
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    // The message offers the Calendar tab, since the rep is still on the call's page.
    expect(screen.getByRole('button', { name: 'Open Calendar' })).toBeVisible()
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      source: 'call_prep',
      company_id: COMPANY.id,
      contact_id: JO.id,
      starts_at: WED_10,
    })
    expect(Date.parse(server.booked()[0]?.ends_at ?? '')).toBe(Date.parse(WED_11))
    // The times were read again after the booking.
    await waitFor(() => {
      expect(sentTo(server, 'GET', FREE_TIMES_PATH).length).toBeGreaterThan(1)
    })
  })

  it('is off and says "Booking…" until the booking ends, so a second press books nothing', async () => {
    const server = bookingServer()
    const { user } = renderBox()
    const times = await shown()
    const wednesday = (): HTMLElement =>
      within(times).getByRole('button', { name: /Wed 9 Dec, 10:00 am$/ })
    await user.click(wednesday())
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await within(dialog).findByText(WED_LABEL, UNDER_WHEN)
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))

    expect(wednesday()).toHaveAttribute('aria-disabled', 'true')
    expect(wednesday()).toHaveTextContent('Booking…')
    await pass(UNDO_GUARD_MS)
    await user.click(wednesday())
    fireEvent.click(wednesday())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Another time can be booked meanwhile.
    expect(
      within(times).getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' }),
    ).not.toHaveAttribute('aria-disabled')

    await pass(5000)
    await screen.findByText('Booked. The invite is on its way.')
    expect(server.booked()).toHaveLength(1)
  })

  it('is on again after an Undo, and the card is back with that time', async () => {
    const server = bookingServer()
    const { user } = renderBox()
    const times = await shown()
    await user.click(within(times).getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    await pass(UNDO_GUARD_MS)
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    const back = await screen.findByRole('dialog', { name: 'Book a meeting: Northwind' })
    await waitFor(() => {
      expect(within(back).getByLabelText('Time')).toHaveValue('14:00')
    })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    const thursday = within(times).getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' })
    expect(thursday).not.toHaveAttribute('aria-disabled')
    expect(thursday).toHaveFocus()
    await pass(6000)
    expect(server.booked()).toEqual([])
  })

  it('isn’t offered while another time I picked runs into it, and is back after an Undo', async () => {
    bookingServer({ draft: (body) => draftFor(body) })
    const { user } = renderBox()
    const times = await shown()
    const named = (): string[] =>
      // (A card that is open hides the rest from a screen reader.)
      within(times)
        .queryAllByRole('button', { hidden: true })
        .map((button) => button.textContent)
    await user.click(within(times).getByRole('button', { name: 'Book Wed 9 Dec, 10:00 am' }))
    const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
    await within(dialog).findByText(WED_LABEL, UNDER_WHEN)
    // "Half past would be better." 10:30 to 11:30 takes the second half of that free time.
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '10:30' } })
    await within(dialog).findByText('Wed 9 Dec, 10:30 am', UNDER_WHEN)
    await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
    await pass(UNDO_GUARD_MS)
    expect(named()).toEqual(['Thu 10 Dec, 2:00 pm', 'Fri 11 Dec, 9:30 am'])
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await pass(0)
    expect(named()).toEqual(['Wed 9 Dec, 10:00 am', 'Thu 10 Dec, 2:00 pm', 'Fri 11 Dec, 9:30 am'])
  })

  describe('with a card that waits to be fixed', () => {
    const SAMPLE = { id: '9002', name: 'Sample Logistics Pty Ltd' }
    type Call = Parameters<typeof FreeTimesBox>[0]
    const WITH_JO: Call = { companyKey: COMPANY.id, companyName: COMPANY.name, person: JO }

    function page(call: Call) {
      return (
        <InFrame>
          <label>
            Notes <textarea />
          </label>
          <FreeTimesBox {...call} />
        </InFrame>
      )
    }

    /** Wednesday with Jo was refused while the rep typed notes, so a message keeps its card. */
    async function refusedWithJo(call: Call) {
      const server = bookingServer({
        draft: (body) =>
          draftFor(body, {
            company: body.company_id === SAMPLE.id ? SAMPLE : COMPANY,
            // A cold call: the card asks who it is with.
            ...(body.contact_id
              ? {}
              : {
                  ready: false,
                  contact: null,
                  contact_choices: [JO, SAM],
                  problems: [{ code: 'contact_unclear', words: BOOKING_WORDS.whichOne }],
                }),
          }),
        book: () => refused(409, 'guest_no_email', 'No email for the guest', BOOKING_WORDS.noEmail),
      })
      const app = renderWithProviders(page(call))
      await app.user.click(within(await shown()).getByRole('button', { name: /^Book Wed/ }))
      const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
      if (call.person === null) {
        await app.user.click(await within(dialog).findByRole('button', { name: /^Jo Sample/ }))
      }
      fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'With Jo' } })
      await pass(500)
      await app.user.click(within(dialog).getByRole('button', { name: 'Book it' }))
      await pass(UNDO_GUARD_MS)
      await app.user.type(screen.getByLabelText(/^Notes/), 'They like Wednesday')
      await pass(5000)
      await screen.findByText('Not booked yet.')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      server.set({ book: undefined })
      return { ...app, server }
    }

    async function pressWednesday(user: ReturnType<typeof renderWithProviders>['user']) {
      await user.click(within(await shown()).getByRole('button', { name: /^Book Wed/ }))
      const dialog = await screen.findByRole('dialog', {}, { timeout: LAZY })
      await pass(UNDO_GUARD_MS)
      return dialog
    }

    it.each<[string, Call, { company_id: string; contact_id: string }]>([
      [
        'another client',
        { companyKey: SAMPLE.id, companyName: SAMPLE.name, person: SAM },
        { company_id: SAMPLE.id, contact_id: SAM.id },
      ],
      [
        'somebody else at the same client',
        { ...WITH_JO, person: SAM },
        { company_id: COMPANY.id, contact_id: SAM.id },
      ],
    ])('opens a new card on a call with %s', async (_name, call, invited) => {
      const { user, rerender, server } = await refusedWithJo(WITH_JO)
      rerender(page(call))
      const dialog = await pressWednesday(user)
      expect(dialog).toHaveAccessibleName(`Book a meeting: ${call.companyName}`)
      expect(within(dialog).getByLabelText('Title')).not.toHaveValue('With Jo')
      await user.click(within(dialog).getByRole('button', { name: 'Book it' }))
      await pass(5000)
      await screen.findByText('Booked. The invite is on its way.')
      expect(server.booked().at(-1)).toMatchObject(invited)
      // Jo's own card still waits, in its message.
      expect(screen.getByText('Not booked yet.')).toBeInTheDocument()
    })

    it.each<[string, Call['person']]>([
      ['with the same person', JO],
      ['with nobody known, as it was', null],
    ])('opens that card on a call %s', async (_name, person) => {
      const { user } = await refusedWithJo({ ...WITH_JO, person })
      const dialog = await pressWednesday(user)
      expect(within(dialog).getByLabelText('Title')).toHaveValue('With Jo')
      expect(within(dialog).getByRole('alert')).toHaveTextContent(BOOKING_WORDS.noEmail)
      // It is on the screen, so its message is gone.
      await waitFor(() => {
        expect(document.querySelector('[data-sonner-toast]:not([data-removed="true"])')).toBeNull()
      })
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
