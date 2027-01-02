/**
 * Book a meeting from the Calendar tab (PLAN-V35 T6-4, choices 42 to 44), against the fake backend
 * (`fake-server.ts`). It is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * - the card: who (the guest's email comes from the server, and only ids go up), when, where, what
 *   the invite says, and the server's problems in plain words;
 * - a clash shows and never blocks; a time that has passed blocks, in the server's words;
 * - "Book it", or Enter, closes the card at once (PLAN-V41 T1-2). The week shows the meeting,
 *   marked, and a message counts the 5 seconds. What happens from the press on, in every case, is
 *   the store's (`on-its-way.test.tsx`);
 * - "Book it" is off only when the card knows that something is missing, never while it checks;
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
import { noWeek, NOT_CONNECTED, NOW } from '../fixtures'
import CalendarPage from '../index'
import { connectingDone } from '../use-connect'
import { bookingServer, forgetBookings, FREE_TIMES_PATH, type BookingServer } from './fake-server'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame } from './in-frame'
import {
  bookingOut,
  BOOKING_WORDS,
  clashOut,
  COMPANY,
  draftFor,
  draftOut,
  freeTimesOut,
  JO,
  PAT,
  REVIEW_CLASH,
  THU_2,
  UNDER_WHEN,
  WED_10,
  WED_11,
  WED_LABEL,
} from './fixtures'

const LAZY = 5000

function renderCalendar(path = '/calendar') {
  const router = createMemoryRouter(
    [
      {
        path: '/calendar',
        element: (
          <InFrame>
            <CalendarPage />
          </InFrame>
        ),
      },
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
  await within(dialog).findByText(WED_LABEL, UNDER_WHEN)
  return dialog
}

const bookIt = (dialog: HTMLElement): HTMLElement =>
  within(dialog).getByRole('button', { name: 'Book it' })

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The message at the foot of the page. */
const message = (): HTMLElement | null =>
  document.querySelector('[data-sonner-toast]:not([data-removed="true"])')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) })
  connectingDone()
  forgetBookings()
})

afterEach(() => {
  connectingDone()
  forgetBookings()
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

  it('closes at once, shows the meeting on the week, and books it once after the 5 seconds', async () => {
    const { user, router } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await user.click(bookIt(dialog))

    // At once: the card is gone, and so is the address that opened it.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    // The message counts the 5 seconds beside Undo, and nothing has gone yet.
    expect(await screen.findByText(`Booking Northwind, ${WED_LABEL}`)).toBeVisible()
    expect(message()).toHaveTextContent('Booking in 5 s. Nothing has been sent yet.')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
    // The week has it, marked.
    const onTheWeek = await screen.findByRole('button', { name: /^Contour and Northwind/ })
    expect(onTheWeek).toHaveTextContent('Booking…')
    // The focus is back on the page's own button.
    await waitFor(async () => {
      expect(await bookButton()).toHaveFocus()
    })
    expect(server.booked()).toEqual([])

    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    // No longer marked, and in the same place.
    expect(
      await screen.findByRole('button', { name: /^Contour and Northwind/ }),
    ).not.toHaveTextContent('Booking…')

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
  })

  it('books with Enter on the card, as every review card does', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    })
    // The press that opened the card isn't the one that books.
    await pass(UNDO_GUARD_MS)
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('books once on a double Enter: the second one lands on "Book a meeting" and opens nothing', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    await openCard()
    await pass(UNDO_GUARD_MS)
    await user.keyboard('{Enter}')
    await waitFor(async () => {
      expect(await bookButton()).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // A key held down since then changes nothing either.
    fireEvent.keyDown(await bookButton(), { key: 'Enter', repeat: true })
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('books nothing while Enter is held down on the card', async () => {
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    const card = dialog.querySelector<HTMLElement>('[data-slot="booking-flow"]')
    if (!card) throw new Error('No card')
    await pass(UNDO_GUARD_MS)
    fireEvent.keyDown(card, { key: 'Enter', repeat: true })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(bookIt(dialog)).toBeEnabled()
  })

  it('sends nothing after Undo, after Esc in the 5 seconds, or when the card is closed', async () => {
    const { user } = renderCalendar('/calendar?book=1')
    await user.click(bookIt(await openCard()))
    await pass(UNDO_GUARD_MS)
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    // The card is back as it was, and the week no longer has the meeting.
    const back = await openCard()
    await waitFor(() => {
      expect(back.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    })
    expect(document.querySelector('[data-on-its-way]')).toBeNull()
    await pass(6000)
    expect(server.booked()).toEqual([])

    // Esc in the 5 seconds is Undo: the card comes back.
    await user.click(bookIt(back))
    await screen.findByRole('button', { name: 'Undo' })
    await pass(UNDO_GUARD_MS)
    await user.keyboard('{Escape}')
    await openCard()
    await pass(6000)
    expect(server.booked()).toEqual([])

    // Esc again closes it, and still nothing goes. The focus is back on the page's own button.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await waitFor(async () => {
      expect(await bookButton()).toHaveFocus()
    })
    await pass(6000)
    expect(server.booked()).toEqual([])
  })

  it('shows a clash and what it clashes with, and still books', async () => {
    server.set({
      draft: draftOut({ outside_hours: true }),
      clash: clashOut([
        REVIEW_CLASH,
        { title: 'Site visit', starts_at: '2026-12-08T22:30:00Z', ends_at: WED_10, travel: true },
      ]),
    })
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    // My calendar is asked on its own (PLAN-V41 T1-3, `outlook.test.tsx`), and says it under When.
    const clash = await within(dialog).findByText('You have 2 other meetings then.')
    expect(clash.closest('[data-slot="booking-calendar"]')).toHaveTextContent(
      'You have 2 other meetings then. Design review at 10:30 am, Site visit at 9:30 am. You can still book it.',
    )
    expect(within(dialog).getByText('This is outside your working hours.')).toBeVisible()

    await user.click(bookIt(dialog))
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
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
    await within(dialog).findByText(WED_LABEL, UNDER_WHEN)
    expect(bookIt(dialog)).toBeEnabled()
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
    // Never an invite that didn't go.
    expect(await screen.findByText('Booked. Nobody was invited.')).toBeVisible()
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
    // Asked for as the card opened, so with no length: the server takes the one in Settings.
    expect(
      server.sent
        .filter((call) => call.path === FREE_TIMES_PATH)
        .map((call) => call.search.toString()),
    ).toEqual(['place_kind=their_office'])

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

  /** The server's free times: a picked day's own, else the week's. */
  function timesOfTheDay(search: URLSearchParams) {
    const day = search.get('day')
    if (day === null) return freeTimesOut()
    return freeTimesOut({
      slots: ['10:00 am', '2:00 pm'].map((time, index) => ({
        day,
        starts_at: `${day}T0${String(index)}:00:00Z`,
        ends_at: `${day}T0${String(index + 1)}:00:00Z`,
        label: `On ${day}, ${time}`,
      })),
    })
  }

  it('offers the times of the day that was picked first, and asks again only for another day (T2-11)', async () => {
    server.set({ freeTimes: timesOfTheDay })
    const asked = (): (string | null)[] =>
      server.sent
        .filter((call) => call.path === FREE_TIMES_PATH)
        .map((call) => call.search.get('day'))
    // A day two weeks ahead, pressed on the calendar.
    renderCalendar('/calendar?book=2026-12-23')
    const dialog = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: LAZY })
    const first = await within(dialog).findByRole('button', { name: 'On 2026-12-23, 10:00 am' })
    expect(asked()).toEqual(['2026-12-23'])

    // A free time that is pressed, and then a time of day by hand, move nothing on the card.
    fireEvent.click(first)
    await pass(1000)
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '15:30' } })
    await pass(1000)
    expect(asked()).toEqual(['2026-12-23'])
    expect(first).toBeVisible()

    // Another day by hand: one question, a moment after the last key.
    const day = within(dialog).getByLabelText('Day')
    fireEvent.change(day, { target: { value: '2027-01-01' } })
    fireEvent.change(day, { target: { value: '2027-01-14' } })
    expect(
      await within(dialog).findByRole('button', { name: 'On 2027-01-14, 2:00 pm' }),
    ).toBeVisible()
    expect(asked()).toEqual(['2026-12-23', '2027-01-14'])
  })

  it('offers that day’s times again after an Undo (T2-11)', async () => {
    server.set({ freeTimes: timesOfTheDay })
    const { user } = renderCalendar('/calendar?book=2026-12-23')
    const dialog = await screen.findByRole('dialog', { name: /^Book a meeting/ }, { timeout: LAZY })
    const first = { name: 'On 2026-12-23, 10:00 am' }
    await user.click(await within(dialog).findByRole('button', first))
    await pass(1000)
    await user.click(bookIt(dialog))
    await pass(UNDO_GUARD_MS)
    await user.click(await screen.findByRole('button', { name: 'Undo' }))

    const again = await screen.findByRole('dialog', { name: /^Book a meeting/ })
    expect(await within(again).findByRole('button', first)).toHaveAttribute('aria-pressed', 'true')
    expect(within(again).getByRole('button', { name: 'On 2026-12-23, 2:00 pm' })).toBeVisible()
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
    await user.click(bookIt(dialog))
    await pass(5000)
    await screen.findByText('Booked. The invite is on its way.')
    expect(server.booked()[0]).toMatchObject({ log_to_hubspot: false })
  })

  it('never turns "Book it" off while a change is checked', async () => {
    // Each check takes 2 seconds from here.
    const { user } = renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    server.set({
      draft: async (body) => {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        return draftFor(body)
      },
    })
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '14:00' } })
    expect(bookIt(dialog)).toBeEnabled()
    await user.click(within(dialog).getByRole('radio', { name: 'Online' }))
    expect(bookIt(dialog)).toBeEnabled()
    await pass(1000)
    expect(bookIt(dialog)).toBeEnabled()
    // The time it checked before isn't said for the new one.
    expect(within(dialog).queryByText(WED_LABEL, UNDER_WHEN)).not.toBeInTheDocument()
    expect(within(dialog).getByText('Checking your calendar.')).toBeVisible()
    await pass(1500)
    expect(await within(dialog).findByText('Wed 9 Dec, 2:00 pm')).toBeVisible()
    expect(bookIt(dialog)).toBeEnabled()
  })

  it('turns "Book it" off at once when the day or the time is emptied', async () => {
    renderCalendar('/calendar?book=1')
    const dialog = await openCard()
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '' } })
    expect(bookIt(dialog)).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '15:00' } })
    expect(bookIt(dialog)).toBeEnabled()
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
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await pass(5000)
    expect(await screen.findByText('Booked. The invite is on its way.')).toBeVisible()
    expect(server.booked()).toHaveLength(1)
  })

  it('lays the four places out two by two, with nothing to swipe to', async () => {
    // Four places in a row are wider than a phone's card, and the last was off its edge.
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
    ).toEqual(['Their office', 'Our office', 'Online', 'Other'])
    await user.click(within(places).getByRole('radio', { name: 'Other' }))
    expect(within(places).getByRole('radio', { name: 'Other' })).toBeChecked()
  })
})
