/**
 * Book a meeting from the Calendar tab (PLAN-V35 T6-4, choices 42 to 44), against the fake backend
 * (`fake-server.ts`). It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - the card: who (the guest's email comes from the server, and only ids go up), when, where, what
 *   the invite says, and the server's problems in plain words;
 * - a clash shows and never blocks; a time that has passed blocks, in the server's words;
 * - "Book it", or Enter, starts the 5-second hold; Undo, Esc or closing sends nothing;
 * - one send under one key: a second send under the same key books nothing new;
 * - every state after the send: booked, Outlook not confirmed yet (Finish), refused (Try again),
 *   no answer at all, HubSpot's half missing, and a refusal the card can fix;
 * - who sees the button: not a Viewer, and not before Outlook is connected;
 * - a phone: the card is a sheet from the bottom.
 *
 * Made-up names only: Northwind, Sample Logistics Pty Ltd, Jo Sample and Pat Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { outlookDown, refused } from '../fake-server'
import { noWeek, NOT_CONNECTED, NOW } from '../fixtures'
import CalendarPage from '../index'
import { connectingDone } from '../use-connect'
import { bookingServer, FREE_TIMES_PATH, type BookingServer } from './fake-server'
import { UNDO_GUARD_MS } from './hold-undo'
import {
  bookingOut,
  BOOKING_WORDS,
  COMPANY,
  draftOut,
  JO,
  NEW_BOOKING_ID,
  PAT,
  THU_2,
  WED_10,
  WED_11,
  WED_LABEL,
} from './fixtures'

const LAZY = 5000

function renderCalendar(path = '/calendar') {
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/', element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

const bookButton = (): Promise<HTMLElement> =>
  screen.findByRole('button', { name: 'Book a meeting' })

async function openCard(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: LAZY })
  // The draft has answered: the time is said.
  await within(dialog).findByText(WED_LABEL)
  return dialog
}

const bookIt = (dialog: HTMLElement): HTMLElement =>
  within(dialog).getByRole('button', { name: 'Book it' })

/** The card's check is over: a change's own draft has come back. */
async function settled(dialog: HTMLElement): Promise<void> {
  await waitFor(() => {
    expect(bookIt(dialog)).toBeEnabled()
  })
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const trouble = (): HTMLElement | null => document.querySelector('[data-slot="booking-trouble"]')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  connectingDone()
})

afterEach(() => {
  connectingDone()
  toast.dismiss()
})

describe('the booking card on a laptop', () => {
  let server: BookingServer

  beforeEach(() => {
    asLaptop()
    server = bookingServer()
  })

  it('opens from "Book a meeting", says who, when and where, and takes the focus', async () => {
    const { user, router } = renderCalendar()
    await user.click(await bookButton())
    expect(router.state.location.search).toBe('?book=1')

    const dialog = await openCard()
    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    })
    // Who: the company, the guest and the guest's email, which only the server knows.
    expect(within(dialog).getByText('Northwind')).toBeVisible()
    expect(within(dialog).getByText('Jo Sample')).toBeVisible()
    expect(within(dialog).getByText('Office Manager · jo.sample@northwind.example')).toBeVisible()
    // When, in the day and time boxes too, and where.
    expect(within(dialog).getByLabelText('Day')).toHaveValue('2026-12-09')
    expect(within(dialog).getByLabelText('Time')).toHaveValue('10:00')
    expect(within(dialog).getByRole('radio', { name: 'Their office' })).toBeChecked()
    expect(within(dialog).getByLabelText('Address')).toHaveValue('Level 3, 1 Sample Street')
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Contour and Northwind')
    expect(dialog.querySelector('[data-slot="booking-invite"]')).toHaveTextContent(
      'Meeting with Contour at your office: Level 3, 1 Sample Street.',
    )
    expect(within(dialog).getByRole('switch', { name: 'Also log in HubSpot' })).toBeChecked()
    expect(bookIt(dialog)).toBeEnabled()

    // Nothing but what is known goes up: no name, and never an email.
    expect(server.drafts()).toEqual([{}])
    expect(JSON.stringify(server.sent.map((call) => call.body))).not.toContain('@')
  })

  it('opens from the address, and closing takes the address back and returns the focus', async () => {
    const { user, router } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(router.state.location.search).toBe('')
    await waitFor(async () => {
      expect(await bookButton()).toHaveFocus()
    })
    expect(server.booked()).toEqual([])
  })

  it('books once after the 5 seconds, with the draft’s own values, then says so and closes', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await user.click(bookIt(dialog))

    // The hold: the fields lock, Undo has the focus, and nothing has gone yet.
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    expect(dialog.querySelector('[data-slot="booking-hold"] [aria-hidden]')).toHaveTextContent(
      /^Booking in \d s\. Nothing has been sent yet\.$/,
    )
    expect(within(dialog).getByLabelText('Title')).toBeDisabled()
    expect(server.booked()).toEqual([])

    await pass(5000)
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(screen.getByText(`${WED_LABEL}. The invite went to Jo Sample.`)).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    const [sent, ...more] = server.booked()
    expect(more).toEqual([])
    expect(sent).toEqual({
      send_key: expect.stringMatching(/^[A-Za-z0-9_.:-]{8,80}$/) as string,
      source: 'calendar',
      source_ref: null,
      title: 'Contour and Northwind',
      starts_at: WED_10,
      ends_at: WED_11,
      place_kind: 'their_office',
      place: 'Level 3, 1 Sample Street',
      company_id: COMPANY.id,
      contact_id: JO.id,
      deal_id: null,
      log_to_hubspot: null,
    })
    // The focus is back on the page's button, and the week is read again.
    await waitFor(async () => {
      expect(await bookButton()).toHaveFocus()
    })
  })

  it('books with Enter on the card, as every review card does', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    expect(await within(dialog).findByRole('button', { name: 'Undo' })).toBeVisible()
    await pass(5000)
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('books once on a double press: the second one lands on Undo and changes nothing', async () => {
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    // A double click: the second press is on Undo, which took the button's place.
    fireEvent.click(bookIt(dialog))
    const undo = within(dialog).getByRole('button', { name: 'Undo' })
    fireEvent.click(undo)
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeVisible()
    // A key held down since the first press never undoes it either.
    fireEvent.keyDown(undo, { key: 'Enter', repeat: true })
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeVisible()
    await pass(5000)
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('books nothing while Enter is held down on the card', async () => {
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    const card = dialog.querySelector<HTMLElement>('[data-slot="booking-flow"]')
    if (!card) throw new Error('No card')
    fireEvent.keyDown(card, { key: 'Enter', repeat: true })
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(bookIt(dialog)).toBeEnabled()
  })

  it('sends nothing after Undo, after Esc in the hold, or when the card is closed', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()

    await user.click(bookIt(dialog))
    await pass(UNDO_GUARD_MS)
    await user.click(within(dialog).getByRole('button', { name: 'Undo' }))
    await pass(6000)
    expect(server.booked()).toEqual([])
    // The card is as it was, with the focus on it again.
    expect(bookIt(dialog)).toBeEnabled()
    expect(within(dialog).getByLabelText('Title')).toBeEnabled()

    // Esc in the hold is Undo: the card stays open.
    await user.click(bookIt(dialog))
    await within(dialog).findByRole('button', { name: 'Undo' })
    await user.keyboard('{Escape}')
    await pass(6000)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(server.booked()).toEqual([])

    // Esc again closes it, and still nothing goes.
    await user.click(bookIt(dialog))
    await pass(UNDO_GUARD_MS)
    await user.click(within(dialog).getByRole('button', { name: 'Undo' }))
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await pass(6000)
    expect(server.booked()).toEqual([])
  })

  it('shows a clash and what it clashes with, and still books', async () => {
    server.set({
      draft: draftOut({
        clashes: [
          {
            title: 'Design review',
            starts_at: '2026-12-08T23:30:00Z',
            ends_at: '2026-12-09T00:30:00Z',
            travel: false,
          },
          { title: 'Site visit', starts_at: '2026-12-08T22:30:00Z', ends_at: WED_10, travel: true },
        ],
        outside_hours: true,
      }),
    })
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    const clash = dialog.querySelector<HTMLElement>('[data-slot="booking-clash"]')
    expect(clash).toHaveTextContent('This time clashes with your calendar. You can still book it.')
    expect(clash).toHaveTextContent('Design review, 10:30 to 11:30 am')
    expect(clash).toHaveTextContent('Site visit, 9:30 to 10:00 am (travel time only)')
    expect(within(dialog).getByText('This is outside your working hours.')).toBeVisible()

    await user.click(bookIt(dialog))
    await pass(5000)
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('says what is missing in the server’s words, and keeps "Book it" off until it is fixed', async () => {
    server.set({
      draft: (body) =>
        body.contact_id === PAT.id
          ? draftOut({
              ready: false,
              contact: PAT,
              problems: [{ code: 'guest_no_email', words: BOOKING_WORDS.noEmail }],
            })
          : body.contact_id === JO.id
            ? draftOut()
            : draftOut({
                ready: false,
                contact: null,
                contact_choices: [JO, PAT],
                starts_at: null,
                ends_at: null,
                when_label: null,
                problems: [
                  { code: 'contact_unclear', words: BOOKING_WORDS.whichOne },
                  { code: 'time_missing', words: BOOKING_WORDS.noTime },
                ],
              }),
    })
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await screen.findByRole('dialog', { name: 'Book a meeting' }, { timeout: LAZY })
    expect(await within(dialog).findByText(BOOKING_WORDS.whichOne)).toBeVisible()
    expect(within(dialog).getByText(BOOKING_WORDS.noTime)).toBeVisible()
    expect(bookIt(dialog)).toBeDisabled()

    // The people to pick from: each with a title and an email, or that there is none.
    const people = within(dialog).getByRole('list', { name: 'Pick the person to invite' })
    expect(within(people).getByText('No title on record · No email in HubSpot')).toBeVisible()
    await user.click(within(people).getByRole('button', { name: /^Pat Sample/ }))
    expect(await within(dialog).findByText(BOOKING_WORDS.noEmail)).toBeVisible()
    expect(bookIt(dialog)).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: 'Change the person' }))
    await user.click(
      await within(dialog).findByRole('button', { name: /^Jo Sample/ }, { timeout: LAZY }),
    )
    await within(dialog).findByText(WED_LABEL)
    await settled(dialog)
    // Only the id went up: the server reads the email from its own copy.
    expect(server.drafts().at(-1)).toEqual({ contact_id: JO.id })
  })

  it('says a guest from another company under Who, and lets the person be changed', async () => {
    const words =
      'Pat Sample is with another company in HubSpot, not Northwind. Pick someone at Northwind, or change the company.'
    server.set({
      draft: draftOut({
        ready: false,
        contact: { ...PAT, email: 'pat.sample@example.test', has_email: true },
        problems: [{ code: 'contact_not_at_company', words }],
      }),
    })
    renderCalendar('/calendar?book=1')
    const dialog = await screen.findByRole('dialog', { name: 'Book a meeting' }, { timeout: LAZY })
    const who = within(dialog).getByRole('region', { name: 'Who' })
    expect(await within(who).findByText(words)).toBeVisible()
    expect(within(who).getByRole('button', { name: 'Change the person' })).toBeEnabled()
    expect(bookIt(dialog)).toBeDisabled()
  })

  it('says a time has passed in the server’s words, and blocks it', async () => {
    server.set({
      draft: draftOut({
        ready: false,
        in_past: true,
        problems: [{ code: 'in_past', words: BOOKING_WORDS.inPast }],
      }),
    })
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    expect(within(dialog).getByText(BOOKING_WORDS.inPast)).toBeVisible()
    expect(bookIt(dialog)).toBeDisabled()
  })

  it('says nobody is invited when there is no guest, and still books', async () => {
    server.set({ draft: draftOut({ contact: null, company: null }) })
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    expect(dialog.querySelector('[data-slot="no-guest"]')).toHaveTextContent(
      'Nobody is invited yet, so no invite goes out. The meeting only goes in your calendar.',
    )
    expect(within(dialog).getByText('No company picked yet.')).toBeVisible()
    server.set({ book: bookingOut({ contact: null, company: null }) })
    await user.click(bookIt(dialog))
    await pass(5000)
    expect(await screen.findByText(`${WED_LABEL}. Nobody was invited.`)).toBeVisible()
    expect(server.booked()[0]).toMatchObject({ company_id: null, contact_id: null })
  })

  it('offers my free times, and a pick asks the draft for that time', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    const times = dialog.querySelector<HTMLElement>('[data-slot="booking-free-times"]')
    if (!times) throw new Error('No free times')
    const picks = await within(times).findAllByRole('button')
    expect(picks.map((pick) => pick.textContent)).toEqual([
      'Wed 9 Dec, 10:00 am',
      'Thu 10 Dec, 2:00 pm',
      'Fri 11 Dec, 9:30 am',
    ])
    // The one the card is on is marked.
    expect(picks.map((pick) => pick.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ])
    expect(server.sent.filter((call) => call.path === FREE_TIMES_PATH)[0]?.search.toString()).toBe(
      'minutes=60&place_kind=their_office',
    )

    const [, thursday] = picks
    if (!thursday) throw new Error('No second free time')
    await user.click(thursday)
    await waitFor(() => {
      expect(server.drafts().at(-1)).toEqual({ starts_at: THU_2 })
    })
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Day')).toHaveValue('2026-12-10')
    })
    expect(within(dialog).getByLabelText('Time')).toHaveValue('14:00')
  })

  it('sends a morning time from the time box as the exact clock time, never as words', async () => {
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    // 6:30 in the morning: the server reads a zero-padded 24-hour time as exact (said aloud,
    // "6:30" is the evening, which booked this 12 hours late).
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '06:30' } })
    await waitFor(() => {
      expect(server.drafts().at(-1)).toEqual({ day: '2026-12-09', time: '06:30' })
    })
    // A browser that adds seconds still sends hours and minutes only.
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '01:15:00' } })
    await waitFor(() => {
      expect(server.drafts().at(-1)).toEqual({ day: '2026-12-09', time: '01:15' })
    })
  })

  it('asks the draft again as the day, the time, the length, the place and the title change', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await user.click(within(dialog).getByRole('radio', { name: 'Online' }))
    await waitFor(() => {
      expect(server.drafts().at(-1)).toEqual({ place_kind: 'online' })
    })
    // Online has no address box.
    expect(within(dialog).queryByLabelText('Address')).not.toBeInTheDocument()

    const title = within(dialog).getByLabelText('Title')
    await user.clear(title)
    await user.type(title, 'Fit-out chat')
    await waitFor(() => {
      expect(server.drafts().at(-1)).toEqual({ place_kind: 'online', title: 'Fit-out chat' })
    })

    await user.click(within(dialog).getByRole('switch', { name: 'Also log in HubSpot' }))
    await settled(dialog)
    await user.click(bookIt(dialog))
    await pass(5000)
    await screen.findByText('Meeting booked.')
    expect(server.booked()[0]).toMatchObject({ log_to_hubspot: false })
  })
})

describe('what can happen after the send', () => {
  let server: BookingServer

  beforeEach(() => {
    asLaptop()
    server = bookingServer()
  })

  async function send(): Promise<{
    dialog: HTMLElement
    user: ReturnType<typeof renderCalendar>['user']
  }> {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await user.click(bookIt(dialog))
    await pass(5000)
    return { dialog, user }
  }

  it('Outlook has not confirmed yet: the card stays and says so, and Finish sends what is missing', async () => {
    server.set({
      book: bookingOut({ status: 'sending', needs_finish: true, error: BOOKING_WORDS.timedOut }),
    })
    const { dialog, user } = await send()
    await waitFor(() => {
      expect(trouble()).toHaveAttribute('data-state', 'sending')
    })
    expect(trouble()).toHaveTextContent(
      `Outlook hasn't confirmed this meeting yet. ${BOOKING_WORDS.timedOut}`,
    )
    expect(screen.queryByText('Meeting booked.')).not.toBeInTheDocument()
    // The fields stay locked: the server kept the first try.
    expect(within(dialog).getByLabelText('Title')).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: 'Finish' }))
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.wrote('finish').map((call) => call.path)).toEqual([
      `/api/v1/calendar/bookings/${NEW_BOOKING_ID}/finish`,
    ])
    // Still one booking: Finish is not a second send.
    expect(server.booked()).toHaveLength(1)
  })

  it('Outlook refused: no invite went, and Try again sends the same key', async () => {
    let tries = 0
    server.set({
      book: () => {
        tries += 1
        return tries === 1 ? outlookDown() : bookingOut()
      },
    })
    const { dialog, user } = await send()
    await waitFor(() => {
      expect(trouble()).toHaveAttribute('data-state', 'failed')
    })
    expect(trouble()).toHaveTextContent(
      "The meeting wasn't booked. Outlook didn't answer just now. Try again in a minute.",
    )
    expect(within(dialog).getByLabelText('Title')).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    const keys = server.booked().map((body) => body.send_key)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })

  it('a second send under the same key books nothing new, and says so', async () => {
    // The first answer is lost on the way back: the meeting is booked, and the card can't know.
    let lost = false
    server.set({
      book: () => {
        if (lost) return bookingOut()
        lost = true
        throw new TypeError('Failed to fetch')
      },
    })
    const { dialog, user } = await send()
    await waitFor(() => {
      expect(trouble()).toHaveTextContent(
        "Contour didn't hear back. The meeting may or may not be booked. Try again: the same meeting is never booked twice.",
      )
    })
    // The server did book it: the same key now answers with that booking.
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    await screen.findByText('Meeting booked.')
    toast.dismiss()

    // The same key a third time, as a double press would send it: 200, and nothing new.
    const [first] = server.booked()
    if (!first) throw new Error('Nothing was sent')
    const again = await fetch(
      new Request('http://localhost/api/v1/calendar/bookings', {
        method: 'POST',
        body: JSON.stringify(first),
      }),
    )
    expect(again.status).toBe(200)
    expect(server.bookings()).toHaveLength(1)
  })

  it('booked in Outlook but not in HubSpot: said, with Finish', async () => {
    server.set({
      book: bookingOut({
        needs_finish: true,
        hubspot_state: 'failed',
        error: BOOKING_WORDS.hubspotMissing,
      }),
    })
    const { dialog, user } = await send()
    await waitFor(() => {
      expect(trouble()).toHaveAttribute('data-state', 'booked')
    })
    expect(trouble()).toHaveTextContent(
      `Booked in Outlook. HubSpot is still missing it. ${BOOKING_WORDS.hubspotMissing}`,
    )
    await user.click(within(dialog).getByRole('button', { name: 'Finish' }))
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
  })

  it('a refusal the card can fix opens the card again, with the server’s sentence', async () => {
    server.set({
      book: () => refused(409, 'in_past', 'That time has passed', BOOKING_WORDS.inPast),
    })
    const { dialog } = await send()
    const box = await waitFor(() => {
      const found = dialog.querySelector<HTMLElement>('[data-slot="booking-refused"]')
      if (!found) throw new Error('No refusal yet')
      return found
    })
    expect(box).toHaveTextContent(`That time has passed. ${BOOKING_WORDS.inPast}`)
    expect(trouble()).toBeNull()
    // The card can be changed again, and it was checked again.
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Title')).toBeEnabled()
    })
    expect(server.drafts().length).toBeGreaterThan(1)
    expect(screen.queryByText('Meeting booked.')).not.toBeInTheDocument()
  })
})

describe('who can book', () => {
  beforeEach(() => {
    asLaptop()
  })

  it('a Viewer sees the week and no "Book a meeting"', async () => {
    bookingServer({ role: 'viewer' })
    renderCalendar('/calendar?book=1')
    await screen.findByRole('button', { name: /^Northwind fit-out meeting/ })
    expect(screen.queryByRole('button', { name: 'Book a meeting' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('someone not connected sees Connect, not "Book a meeting"', async () => {
    bookingServer({ connection: NOT_CONNECTED, week: noWeek('not_connected') })
    renderCalendar()
    await screen.findAllByRole('button', { name: 'Connect Outlook calendar' })
    expect(screen.queryByRole('button', { name: 'Book a meeting' })).not.toBeInTheDocument()
  })

  it('a card opened without Outlook says to connect, with the button', async () => {
    bookingServer({
      connection: NOT_CONNECTED,
      week: noWeek('not_connected'),
      draft: draftOut({
        state: 'not_connected',
        ready: false,
        contact: null,
        company: null,
        starts_at: null,
        ends_at: null,
        when_label: null,
        problems: [{ code: 'outlook_not_connected', words: BOOKING_WORDS.connectFirst }],
      }),
    })
    renderCalendar('/calendar?book=1')
    const dialog = await screen.findByRole('dialog', { name: 'Book a meeting' }, { timeout: LAZY })
    expect(await within(dialog).findByText(BOOKING_WORDS.connectFirst)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Connect Outlook calendar' })).toBeVisible()
    expect(bookIt(dialog)).toBeDisabled()
    // No free times are asked for without Outlook.
    expect(dialog.querySelector('[data-slot="booking-free-times"]')).toBeNull()
  })
})

describe('the booking card on a phone', () => {
  beforeEach(() => {
    asPhone()
  })

  it('is a sheet from the bottom, and books the same way', async () => {
    const server = bookingServer()
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    expect(dialog).toHaveAttribute('data-slot', 'bottom-sheet')
    await user.click(bookIt(dialog))
    await pass(5000)
    expect(await screen.findByText('Meeting booked.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('lays the four places out two by two, with nothing to swipe to', async () => {
    // Four places in a row are wider than a phone's card: "Somewhere else" was off its edge.
    bookingServer()
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    const places = within(dialog).getByRole('radiogroup', { name: 'Where' })
    expect(places).toHaveClass('max-sm:grid', 'max-sm:grid-cols-2', 'max-sm:w-full')
    expect(places).not.toHaveClass('overflow-x-auto')
    expect(
      within(places)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Their office', 'Our office', 'Online', 'Somewhere else'])
    await user.click(within(places).getByRole('radio', { name: 'Somewhere else' }))
    expect(within(places).getByRole('radio', { name: 'Somewhere else' })).toBeChecked()
  })
})
