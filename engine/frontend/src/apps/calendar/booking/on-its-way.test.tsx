/**
 * A booking on its way (PLAN-V41 T1-2, choices 2 to 6, `on-its-way.ts`), from the press of "Book
 * it" to its end, with the real card, Calendar's part of the frame and the fake backend. The clock
 * moves only when a test says so: it is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * A booking is a real invite to a client, so most of these prove what is *not* sent: before the 5
 * seconds are over, after Undo, from a closed tab, twice, or for somebody who signed out.
 *
 * Made-up names only: Northwind, Jo Sample, Sam Sample and Pat Sample.
 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookingDraft, BookingDraftIn } from '@/api/hooks/bookings'
import { queryKeys } from '@/api/query'
import { HOLD_MS } from '@/lib/hold'
import { SAMPLE_USER, signedOut } from '@/test/fake-auth'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { refused, WEEK_PATH } from '../fake-server'
import { NOW } from '../fixtures'
import { connectingDone, outside } from '../use-connect'
import { bookingServer, BOOKINGS_PATH, forgetBookings, type BookingServer } from './fake-server'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  bookingOut,
  draftFor,
  inMelbourne,
  JO,
  NEW_BOOKING_ID,
  NORTHWIND_BOOKING,
  PAT,
  reconnectFirst,
  SAM,
  THU_2,
  THU_3,
  WED_10,
  WED_11,
  whenLabel,
} from './fixtures'
import { UNDO_GUARD_MS } from './hold-undo'
import { InFrame, Opener } from './in-frame'
import { ASK_AGAIN_MS, ASK_FOR_MS, forgetOnItsWay, LATE_CHECK_MS } from './on-its-way'
import { pass } from './pass'
import type { BookingStart } from './start'
import type * as Kept from './unsent'
import { unsentOf } from './unsent'

const ME = SAMPLE_USER.id
const DAY_MS = 24 * 60 * 60_000
const WED_AT_10 = 'Wed 9 Dec, 10:00 am'
const IN_PAST = { ready: false, problems: [{ code: 'in_past', words: BOOKING_WORDS.inPast }] }
/** The server kept the booking: its 503 names it. */
const REFUSED = "Outlook didn't answer just now. Try again in a minute."
function problem(status: number, code: string, detail: string, bookingId: string | null): Response {
  return Response.json(
    {
      title: 'Outlook said no',
      status,
      detail,
      code,
      ...(bookingId === null ? {} : { booking_id: bookingId }),
    },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )
}
const outlookRefused = (bookingId: string | null): Response =>
  problem(503, 'outlook_unavailable', REFUSED, bookingId)

let server: BookingServer

const AT_WED_10: BookingStart = {
  source: 'calendar',
  companyId: '9001',
  companyName: 'Northwind',
  startsAt: WED_10,
}
const AT_THU_2: BookingStart = { ...AT_WED_10, startsAt: THU_2 }
const A_MOVE: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }

function Page({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <Link to="/calendar">Go to Calendar</Link>
      <Link to="/companies">Go to Companies</Link>
      <label>
        Notes <textarea />
      </label>
      <Opener name="Wednesday at 10" start={AT_WED_10} />
      <Opener name="Thursday at 2" start={AT_THU_2} />
      <Opener name="Any time" start={{ source: 'calendar' }} />
      <Opener name="Move Northwind" start={A_MOVE} />
    </>
  )
}

function renderApp(path = '/calendar') {
  const router = createMemoryRouter(
    [
      {
        element: (
          <InFrame>
            <Outlet />
          </InFrame>
        ),
        children: [
          { path: '/calendar', element: <Page title="Calendar" /> },
          { path: '/companies', element: <Page title="Companies" /> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

type User = ReturnType<typeof renderApp>['user']

/** The page is there: who is signed in is known, and so is what this browser kept. */
async function started(path?: string): Promise<ReturnType<typeof renderApp>> {
  const app = renderApp(path)
  await pass(0)
  await pass(0)
  return app
}

const theCard = (): HTMLElement | null => screen.queryByRole('dialog')

async function openCard(user: User, name = 'Wednesday at 10'): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name }))
  // Its first check is here, and the press that opened it is over.
  await pass(500)
  return screen.getByRole('dialog')
}

const inCard = (name: string | RegExp): HTMLElement =>
  within(screen.getByRole('dialog')).getByRole('button', { name })

/** Each message on the screen, as it reads. */
function messages(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')]
    .filter((one) => one.dataset.removed !== 'true')
    .map((one) =>
      [
        one.querySelector('[data-title]')?.textContent,
        // (What only a screen reader hears is left out.)
        ...[...one.querySelectorAll('[data-slot="booking-message"] > span:not(.sr-only)')].map(
          (line) => line.textContent,
        ),
      ]
        .filter(Boolean)
        .join(' | ')
        // "10:00 am" has a space that never breaks.
        .replaceAll('\u00a0', ' '),
    )
}

/** The toaster draws, and takes one away, a moment after it is told. */
const DRAWN_MS = 50

/** The same once they are drawn. */
async function shown(): Promise<string[]> {
  await pass(DRAWN_MS)
  return messages()
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name })
const acts = (name: string): HTMLElement[] => screen.queryAllByRole('button', { name })

/** Asks the draft as the server does, after this long. */
function slowly(ms: number, over: Partial<BookingDraft> = {}) {
  return async (body: BookingDraftIn): Promise<BookingDraft> => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    return draftFor(body, over)
  }
}

// A few tests open page after page: slow on a busy computer. One that runs out of time also takes
// the clock from every test after it.
vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  connectingDone()
  forgetBookings()
  server = bookingServer({ draft: (body) => draftFor(body), bookings: [NORTHWIND_BOOKING] })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('the press', () => {
  it('closes the card at once, and sends nothing before the 5 seconds are over', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([`Booking Northwind, ${WED_AT_10}`])
    expect(document.querySelector('[data-slot="booking-seconds"]')).toHaveTextContent('5')
    // The button that opened the card has the focus again.
    expect(screen.getByRole('button', { name: 'Wednesday at 10' })).toHaveFocus()

    await pass(HOLD_MS - DRAWN_MS - 1)
    expect(server.booked()).toEqual([])
    expect(document.querySelector('[data-slot="booking-seconds"]')).toHaveTextContent('1')
    await pass(1)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      starts_at: WED_10,
      ends_at: WED_11,
      company_id: '9001',
      contact_id: JO.id,
      title: 'Contour and Northwind',
    })
    await pass(0)
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_AT_10}`])
    // Good news goes by itself, and nothing of it is kept in this browser.
    expect(unsentOf(ME)).toEqual([])
    await pass(10_000)
    expect(await shown()).toEqual([])
    expect(server.booked()).toHaveLength(1)
  })

  it('counts as one when it is a double press, wherever the second one lands', async () => {
    const { user } = await started()
    await openCard(user)
    const bookIt = inCard('Book it')
    fireEvent.click(bookIt)
    // On the card's own button again (it fades for 0.15 seconds), on Undo, and on what opened it.
    fireEvent.click(bookIt)
    await pass(DRAWN_MS)
    fireEvent.click(button('Undo'))
    fireEvent.click(button('Wednesday at 10'))
    fireEvent.keyDown(button('Wednesday at 10'), { key: 'Enter' })
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([`Booking Northwind, ${WED_AT_10}`])

    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.bookings()).toHaveLength(2)
  })

  it('takes a real press of Undo once the first 0.4 seconds are over', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(UNDO_GUARD_MS)
    await user.click(button('Undo'))
    await pass(HOLD_MS * 3)
    expect(server.booked()).toEqual([])
    expect(await shown()).toEqual([])
    // What was typed is kept while its card is open, and for no longer (T1-6).
    expect(unsentOf(ME)).toMatchObject([{ state: 'waiting' }])
    await user.keyboard('{Escape}')
    expect(unsentOf(ME)).toEqual([])
  })

  it('of Enter twice in one go books once', async () => {
    const { user } = await started()
    await openCard(user)
    const card = screen.getByRole('dialog').querySelector('[data-slot="booking-flow"]')
    expect(card).toHaveFocus()
    await user.keyboard('{Enter}{Enter}')
    expect(theCard()).toBeNull()
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    // And the double Enter on what opens the card only opens it.
    screen.getByRole('button', { name: 'Thursday at 2' }).focus()
    await user.keyboard('{Enter}{Enter}')
    await pass(HOLD_MS + 1000)
    expect(theCard()).not.toBeNull()
    expect(server.booked()).toHaveLength(1)
  })
})

describe('Undo', () => {
  it('brings back every value, a typed title too, and the same key still books once', async () => {
    server.set({
      draft: (body) =>
        body.contact_id
          ? draftFor(body)
          : draftFor(body, {
              ready: false,
              contact: null,
              contact_choices: [JO, SAM, PAT],
              problems: [{ code: 'contact_unclear', words: BOOKING_WORDS.whichOne }],
            }),
    })
    const { user } = await started()
    await openCard(user)
    const card = screen.getByRole('dialog')
    await user.click(within(card).getByRole('button', { name: /^Sam Sample/ }))
    fireEvent.change(within(card).getByLabelText('Day'), { target: { value: '2026-12-11' } })
    fireEvent.change(within(card).getByLabelText('Time'), { target: { value: '15:30' } })
    await user.click(within(card).getByRole('combobox', { name: 'Length' }))
    await user.click(screen.getByRole('option', { name: '45 minutes' }))
    await user.click(within(card).getByRole('radio', { name: 'Other' }))
    fireEvent.change(within(card).getByLabelText('Place or link'), {
      target: { value: 'The cafe on Sample Street' },
    })
    fireEvent.change(within(card).getByLabelText('Title'), {
      target: { value: 'Floor plans with Sam' },
    })
    await user.click(within(card).getByRole('switch', { name: 'Also log in HubSpot' }))
    await pass(500)
    await user.click(inCard('Book it'))
    const [kept] = unsentOf(ME)
    await pass(1000)
    await user.click(button('Undo'))
    await pass(500)

    const back = screen.getByRole('dialog', { name: 'Book a meeting: Northwind' })
    expect(within(back).getByText('Sam Sample')).toBeVisible()
    expect(within(back).getByLabelText('Day')).toHaveValue('2026-12-11')
    expect(within(back).getByLabelText('Time')).toHaveValue('15:30')
    expect(within(back).getByRole('combobox', { name: 'Length' })).toHaveTextContent('45 minutes')
    expect(within(back).getByRole('radio', { name: 'Other' })).toBeChecked()
    expect(within(back).getByLabelText('Place or link')).toHaveValue('The cafe on Sample Street')
    expect(within(back).getByLabelText('Title')).toHaveValue('Floor plans with Sam')
    expect(within(back).getByRole('switch', { name: 'Also log in HubSpot' })).not.toBeChecked()
    // It came back because of Undo, so there is no reason to read.
    expect(back.querySelector('[data-slot="booking-reason"]')).toBeNull()
    expect(back.querySelector('[data-slot="booking-flow"]')).toHaveFocus()
    await pass(HOLD_MS * 2)
    expect(server.booked()).toEqual([])

    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(server.booked()).toEqual([
      {
        send_key: kept?.key,
        source: 'calendar',
        source_ref: null,
        title: 'Floor plans with Sam',
        starts_at: inMelbourne('2026-12-11', '15:30'),
        ends_at: inMelbourne('2026-12-11', '16:15'),
        place_kind: 'other',
        place: 'The cafe on Sample Street',
        company_id: '9001',
        contact_id: SAM.id,
        deal_id: null,
        log_to_hubspot: false,
      },
    ])
  })

  it('takes the first press only: a second one doesn’t touch the card that came back', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    const undo = button('Undo')
    fireEvent.click(undo)
    await pass(0)
    fireEvent.click(undo)
    // The second press of the double press lands on the page beside the card, or on the card.
    fireEvent.click(inCard('Book it'))
    await pass(HOLD_MS * 2)
    expect(theCard()).not.toBeNull()
    expect(server.booked()).toEqual([])
  })

  it('is Esc too, for the newest one, and never while somebody types', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    await user.click(screen.getByLabelText(/^Notes/))
    await user.keyboard('{Escape}')
    expect(acts('Undo')).toHaveLength(1)
    act(() => {
      screen.getByLabelText(/^Notes/).blur()
    })
    await user.keyboard('{Escape}')
    await pass(500)
    expect(theCard()).not.toBeNull()
    // Esc once more closes the card, and nothing was ever sent.
    await user.keyboard('{Escape}')
    await pass(HOLD_MS * 2)
    expect(theCard()).toBeNull()
    expect(server.booked()).toEqual([])
  })
})

describe('the check', () => {
  it('sends the times of the newest one, when the time was changed just before the press', async () => {
    server.set({ draft: slowly(300) })
    const { user } = await started()
    await openCard(user)
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    // At once: the check of the new time hasn't even been asked for.
    await user.click(inCard('Book it'))
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual(['Booking Northwind'])
    await pass(300)
    const at2 = inMelbourne('2026-12-09', '14:00')
    expect(await shown()).toEqual([`Booking Northwind, ${whenLabel(at2)}`])
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({
      starts_at: at2,
      ends_at: inMelbourne('2026-12-09', '15:00'),
    })
  })

  it('is waited for after the 5 seconds, and the booking goes as it arrives', async () => {
    const { user } = await started()
    await openCard(user)
    server.set({ draft: slowly(7000) })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(await shown()).toEqual(['Booking Northwind | Checking the time…'])
    expect(server.booked()).toEqual([])
    expect(acts('Undo')).toHaveLength(1)
    await pass(2000 - DRAWN_MS - 1)
    expect(server.booked()).toEqual([])
    await pass(1)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]?.starts_at).toBe(inMelbourne('2026-12-09', '14:00'))
  })

  it('can still be stopped while it is waited for', async () => {
    const { user } = await started()
    await openCard(user)
    server.set({ draft: slowly(9000) })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    await user.click(inCard('Book it'))
    await pass(HOLD_MS + 1000)
    await user.click(button('Undo'))
    await pass(20_000)
    expect(server.booked()).toEqual([])
    expect(within(screen.getByRole('dialog')).getByLabelText('Time')).toHaveValue('14:00')
  })

  it('that never comes is something to fix after 10 more seconds', async () => {
    const { user } = await started()
    await openCard(user)
    server.set({ draft: () => new Promise<BookingDraft>(() => undefined) })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    await user.click(inCard('Book it'))
    await pass(HOLD_MS + LATE_CHECK_MS - 1)
    expect(theCard()).toBeNull()
    await pass(1)
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(back.querySelector('[data-slot="booking-reason"]')).toHaveTextContent(
      "Not booked yet. The time couldn't be checked. Try again in a moment.",
    )
    expect(within(back).getByLabelText('Time')).toHaveValue('14:00')
    await pass(60_000)
    expect(server.booked()).toEqual([])
  })

  it('that failed is asked again while there is time', async () => {
    const { user } = await started()
    await openCard(user)
    let asked = 0
    server.set({
      draft: (body) => {
        asked += 1
        return asked === 1 ? outlookRefused(null) : draftFor(body)
      },
    })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(asked).toBe(2)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]?.starts_at).toBe(inMelbourne('2026-12-09', '14:00'))
  })

  it('with something to fix brings the card back at once, with the reason and everything typed', async () => {
    const { user } = await started()
    await openCard(user)
    server.set({ draft: slowly(300, IN_PAST) })
    const card = screen.getByRole('dialog')
    fireEvent.change(within(card).getByLabelText('Title'), { target: { value: 'Floor plans' } })
    fireEvent.change(within(card).getByLabelText('Time'), { target: { value: '07:00' } })
    await user.click(inCard('Book it'))
    expect(theCard()).toBeNull()
    await pass(300)
    await pass(0)

    const back = screen.getByRole('dialog')
    expect(within(back).getByRole('alert')).toHaveTextContent(
      `Not booked yet. ${BOOKING_WORDS.inPast}`,
    )
    expect(within(back).getByLabelText('Time')).toHaveValue('07:00')
    expect(within(back).getByLabelText('Title')).toHaveValue('Floor plans')
    expect(await shown()).toEqual([])
    await pass(HOLD_MS * 4)
    expect(server.booked()).toEqual([])
  })
})

describe('something to fix, elsewhere', () => {
  async function toFixElsewhere(): Promise<User> {
    const { user } = await started()
    await openCard(user)
    server.set({ draft: slowly(3000, IN_PAST) })
    const card = screen.getByRole('dialog')
    fireEvent.change(within(card).getByLabelText('Title'), { target: { value: 'Floor plans' } })
    fireEvent.change(within(card).getByLabelText('Time'), { target: { value: '07:00' } })
    await user.click(inCard('Book it'))
    // A press on the page counts again after the first 0.4 seconds.
    await pass(UNDO_GUARD_MS)
    return user
  }

  it('on another page the message says it, and Open brings the card', async () => {
    const user = await toFixElsewhere()
    await user.click(screen.getByRole('link', { name: 'Go to Companies' }))
    await pass(3000)
    expect(screen.getByRole('heading', { name: 'Companies' })).toBeVisible()
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([
      `Not booked yet. | Northwind, ${whenLabel(inMelbourne('2026-12-09', '07:00'))} | ${BOOKING_WORDS.inPast}`,
    ])
    // It stays until it is used: nothing else would say that the meeting isn't booked.
    await pass(10 * 60_000)
    expect(await shown()).toHaveLength(1)

    await user.click(button('Open'))
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(within(back).getByRole('alert')).toHaveTextContent(BOOKING_WORDS.inPast)
    expect(within(back).getByLabelText('Title')).toHaveValue('Floor plans')
    expect(screen.getByText('Companies')).toBeInTheDocument()
    expect(await shown()).toEqual([])
    expect(server.booked()).toEqual([])
  })

  it('on the same page too, while somebody types: a card would take the rest of their words', async () => {
    const user = await toFixElsewhere()
    await user.type(screen.getByLabelText(/^Notes/), 'Call them on')
    await pass(3000)
    expect(theCard()).toBeNull()
    expect(screen.getByLabelText(/^Notes/)).toHaveFocus()
    expect((await shown())[0]).toMatch(/^Not booked yet\./)
    expect(acts('Open')).toHaveLength(1)
  })

  it('and while another card is open: nothing typed is ever covered', async () => {
    const user = await toFixElsewhere()
    await user.click(screen.getByRole('button', { name: 'Thursday at 2' }))
    await pass(3500)
    // Still the one card, the new one.
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(within(screen.getByRole('dialog')).getByLabelText('Time')).toHaveValue('14:00')
    expect((await shown())[0]).toMatch(/^Not booked yet\./)
  })
})

describe('the rest of the page', () => {
  it('may change in the 5 seconds: the booking still goes', async () => {
    const { user, router } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(2000)
    await user.click(screen.getByRole('link', { name: 'Go to Companies' }))
    expect(router.state.location.pathname).toBe('/companies')
    expect(await shown()).toEqual([`Booking Northwind, ${WED_AT_10}`])
    await pass(3000)
    await pass(0)
    expect(server.booked()).toHaveLength(1)
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_AT_10}`])
    await user.click(button('Open Calendar'))
    expect(router.state.location.pathname).toBe('/calendar')
  })

  it('may have changed by the time of Undo: the card comes back where the person is', async () => {
    const { user, router } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    await user.click(screen.getByRole('link', { name: 'Go to Companies' }))
    await user.click(button('Undo'))
    await pass(500)
    expect(router.state.location.pathname).toBe('/companies')
    expect(screen.getByRole('dialog', { name: 'Book a meeting: Northwind' })).toBeVisible()
    // It closes onto the page, since what opened it is gone.
    await user.keyboard('{Escape}')
    await pass(500)
    expect(theCard()).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(server.booked()).toEqual([])
  })

  it('may book another meeting: each has its own message, Undo and end', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(2000)
    await openCard(user, 'Thursday at 2')
    await user.click(inCard('Book it'))
    expect(await shown()).toEqual([
      `Booking Northwind, ${whenLabel(THU_2)}`,
      `Booking Northwind, ${WED_AT_10}`,
    ])
    await pass(1000)
    // The newest one's Undo: only that one stops.
    const [newest] = acts('Undo')
    if (!newest) throw new Error('No Undo')
    await user.click(newest)
    await pass(HOLD_MS)
    expect(server.booked().map((body) => body.starts_at)).toEqual([WED_10])
  })
})

describe('how it ends', () => {
  async function sent(name?: string): Promise<User> {
    const { user } = await started()
    await openCard(user, name)
    await user.click(inCard(/^(Book|Move) it/))
    await pass(HOLD_MS)
    await pass(0)
    return user
  }

  it('Outlook refused it, and the server kept it: Try again sends the same booking', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const user = await sent()
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | ${REFUSED} | It waits in Calendar.`,
    ])
    expect(theCard()).toBeNull()
    // The server has it, so this browser keeps nothing of it.
    expect(unsentOf(ME)).toEqual([])

    server.set({ book: bookingOut() })
    await user.click(button('Try again'))
    await pass(0)
    expect((await shown())[0]).toMatch(/^Booked\. The invite is on its way\./)
    const [first, second, ...more] = server.booked()
    expect(more).toEqual([])
    expect(second).toEqual(first)
  })

  it('Outlook said no, and nothing is kept: the card comes back, and nobody has to wonder', async () => {
    server.set({ book: () => outlookRefused(null) })
    await sent()
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(within(back).getByRole('alert')).toHaveTextContent(`Not booked yet. ${REFUSED}`)
    expect(await shown()).toEqual([])
    // The same card again, once Outlook is back: one booking, under the same key.
    server.set({ book: bookingOut() })
    fireEvent.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect((await shown())[0]).toMatch(/^Booked\. The invite is on its way\./)
    const [first, second, ...more] = server.booked()
    expect(more).toEqual([])
    expect(second).toEqual(first)
  })

  it('the same on another page: the message says why, with Open and no Try again', async () => {
    server.set({ book: () => outlookRefused(null) })
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(UNDO_GUARD_MS)
    await user.click(screen.getByRole('link', { name: 'Go to Companies' }))
    await pass(HOLD_MS)
    await pass(0)
    expect(await shown()).toEqual([`Not booked yet. | Northwind, ${WED_AT_10} | ${REFUSED}`])
    expect(acts('Try again')).toEqual([])
    await user.click(button('Open'))
    await pass(500)
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(
      `Not booked yet. ${REFUSED}`,
    )
  })

  it('the server keeps it while Outlook must be connected again: it says that, and that it waits', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const user = await sent()
    await pass(DRAWN_MS)
    server.set({
      book: () =>
        problem(409, 'outlook_reconnect', 'Connect your Outlook calendar again.', NEW_BOOKING_ID),
    })
    await user.click(button('Try again'))
    await pass(0)
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | Connect your Outlook calendar again. | It waits in Calendar.`,
    ])
  })

  it('a lost answer to Try again doesn’t forget that the server kept it', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const user = await sent()
    await pass(DRAWN_MS)
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    await user.click(button('Try again'))
    await pass(0)
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | Contour didn't hear back. You can try again: nothing is booked twice. | It waits in Calendar.`,
    ])
    expect(unsentOf(ME)).toEqual([])
  })

  it('Outlook hasn’t confirmed it yet: the same, and the server’s "Press Finish" isn’t said', async () => {
    server.set({
      book: bookingOut({ status: 'sending', needs_finish: true, error: BOOKING_WORDS.timedOut }),
    })
    const user = await sent()
    expect(await shown()).toEqual([
      'Not confirmed yet. | Northwind, Wed 9 Dec, 10:00 am | It waits in Calendar.',
    ])
    await user.click(button('Try again'))
    await pass(0)
    const keys = server.booked().map((body) => body.send_key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
  })

  it('a lost answer books once: Try again is the same booking, and says it was booked', async () => {
    server.set({ lost: ({ path }) => path.endsWith('/bookings') })
    const user = await sent()
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | Contour didn't hear back. You can try again: nothing is booked twice.`,
    ])
    server.set({ lost: () => false })
    await user.click(button('Try again'))
    await pass(0)
    expect(await shown()).toEqual([
      `This meeting with Northwind was already booked: ${WED_AT_10}. Nothing new was sent.`,
    ])
    const keys = server.booked().map((body) => body.send_key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
    // One booking at the server, beside the week's own.
    expect(server.bookings().map((one) => one.id)).toEqual([BOOKING_ID, NEW_BOOKING_ID])
  })

  it('a double press of Try again sends it once', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    await sent()
    await pass(DRAWN_MS)
    server.set({ book: bookingOut() })
    const again = button('Try again')
    fireEvent.click(again)
    fireEvent.click(again)
    await pass(0)
    expect(server.booked()).toHaveLength(2)
  })

  it('in Outlook without HubSpot’s half: it says so, and Finish sends only that', async () => {
    server.set({
      book: bookingOut({
        needs_finish: true,
        hubspot_state: 'failed',
        error: BOOKING_WORDS.hubspotMissing,
      }),
    })
    const user = await sent()
    expect(await shown()).toEqual([
      `Booked in Outlook. HubSpot is still missing it. | Northwind, Wed 9 Dec, 10:00 am | ${BOOKING_WORDS.hubspotMissing}`,
    ])
    await user.click(button('Finish'))
    await pass(0)
    expect((await shown())[0]).toMatch(/^Booked\. The invite is on its way\./)
    expect(server.booked()).toHaveLength(1)
    expect(server.wrote('finish')).toHaveLength(1)
  })

  it('finished in "Bookings to finish" meanwhile: the message goes', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const { user, queryClient } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect(await shown()).toHaveLength(1)
    act(() => {
      queryClient.setQueryData(['calendar', 'booking', NEW_BOOKING_ID], bookingOut())
    })
    await pass(300)
    expect(await shown()).toEqual([])
  })

  it('refused for something to fix: the card comes back, and it was checked again', async () => {
    server.set({
      book: () => refused(409, 'in_past', 'That time has passed', BOOKING_WORDS.inPast),
    })
    await sent()
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(within(back).getByRole('alert')).toHaveTextContent(
      `Not booked yet. That time has passed. ${BOOKING_WORDS.inPast}`,
    )
    expect(await shown()).toEqual([])
    expect(server.drafts().length).toBeGreaterThan(1)
  })

  it('booked before with this key, and cancelled since: it says so, and books nothing', async () => {
    server.set({ book: bookingOut({ status: 'cancelled' }) })
    await sent()
    await pass(DRAWN_MS)
    expect(
      screen.getByText('This meeting was cancelled.').closest('[data-sonner-toast]'),
    ).toHaveTextContent('Book a new one from Calendar.')
  })

  it('a move works the same way, under its own key', async () => {
    const { user } = await started()
    await openCard(user, 'Move Northwind')
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Day'), {
      target: { value: '2026-12-10' },
    })
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Time'), {
      target: { value: '14:00' },
    })
    await user.click(inCard('Move it'))
    expect(theCard()).toBeNull()
    await pass(0)
    expect(await shown()).toEqual([`Moving Northwind to ${whenLabel(THU_2)}`])
    await pass(HOLD_MS - DRAWN_MS - 1)
    expect(server.wrote('move')).toEqual([])

    // No answer: nobody knows, so the same move can be sent again.
    server.set({ move: () => Promise.reject(new TypeError('Failed to fetch')) })
    await pass(1)
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${whenLabel(THU_2)} | Contour didn't hear back. You can try again: nothing is booked twice.`,
    ])
    server.set({
      move: { ...NORTHWIND_BOOKING, status: 'moved', starts_at: THU_2, ends_at: THU_3 },
    })
    await user.click(button('Try again'))
    await pass(0)
    expect((await shown())[0]).toMatch(/^Moved\. Outlook told the guest\./)
    const [first, second, ...more] = server.wrote('move').map((call) => call.body)
    expect(more).toEqual([])
    expect(first).toMatchObject({ starts_at: THU_2, ends_at: THU_3 })
    expect(second).toEqual(first)
    expect(server.booked()).toEqual([])
  })

  it('a move that Outlook refuses for good: the card comes back, and the meeting is free', async () => {
    const { user } = await started()
    await openCard(user, 'Move Northwind')
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Day'), {
      target: { value: '2026-12-10' },
    })
    const NOT_TAKEN = "Outlook didn't accept the request."
    server.set({ move: () => problem(503, 'outlook_unavailable', NOT_TAKEN, null) })
    await user.click(inCard('Move it'))
    await pass(HOLD_MS)
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(within(back).getByRole('alert')).toHaveTextContent(`Not moved yet. ${NOT_TAKEN}`)
    expect(within(back).getByLabelText('Day')).toHaveValue('2026-12-10')
    // Closed, nothing of it is left: no message, and nothing for the next page to offer.
    await user.keyboard('{Escape}')
    await pass(1000)
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([])
    expect(unsentOf(ME)).toEqual([])
  })
})

/** The tab closes, and another page of the same browser opens later. */
async function closeTab(app: { unmount: () => void }): Promise<void> {
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))
  })
  app.unmount()
  forgetOnItsWay()
  await pass(0)
}

describe('a day that isn’t on the screen (T1-6)', () => {
  async function bookedNextWeek(path: string): Promise<ReturnType<typeof renderApp>> {
    const app = await started(path)
    const card = await openCard(app.user)
    fireEvent.change(within(card).getByLabelText('Day'), { target: { value: '2026-12-16' } })
    await pass(500)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect((await shown())[0]).toMatch(
      /^Booked\. The invite is on its way\. \| Northwind, Wed 16 Dec/,
    )
    return app
  }

  it('has "Show it" on Calendar, which changes the days and takes the message away', async () => {
    const app = await bookedNextWeek('/calendar?who=team')
    await app.user.click(button('Show it'))
    await pass(0)
    expect(app.router.state.location).toMatchObject({
      pathname: '/calendar',
      search: '?who=team&week=2026-12-14',
    })
    // As with Calendar's own arrows, Back leaves the page.
    expect(app.router.state.historyAction).toBe('REPLACE')
    expect(await shown()).toEqual([])
  })

  it('has none when its day is on the screen', async () => {
    await bookedNextWeek('/calendar?week=2026-12-14')
    expect(acts('Show it')).toEqual([])
    expect(acts('Open Calendar')).toEqual([])
  })

  it('is where "Open Calendar" goes from another page', async () => {
    const app = await bookedNextWeek('/companies')
    await app.user.click(button('Open Calendar'))
    await pass(0)
    expect(app.router.state.location).toMatchObject({
      pathname: '/calendar',
      search: '?week=2026-12-14',
    })
    expect(app.router.state.historyAction).toBe('PUSH')
  })
})

describe('nobody knows how it ended (T1-6)', () => {
  const NO_ANSWER = "Contour didn't hear back. You can try again: nothing is booked twice."
  const NOT_KNOWN = `Not confirmed yet. | Northwind, ${WED_AT_10} | ${NO_ANSWER}`
  const weekReads = (): string[] =>
    server.sent.filter((call) => call.path === WEEK_PATH).map((call) => call.search.toString())

  /** The connection drops as it goes. */
  async function dropped(path?: string): Promise<ReturnType<typeof renderApp>> {
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    const app = await started(path)
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect(await shown()).toEqual([NOT_KNOWN])
    return app
  }

  const asked = (): number =>
    server.sent.filter((call) => call.method === 'GET' && call.path === BOOKINGS_PATH).length

  it('says "Booked." by itself, once my own list has it', async () => {
    server.set({ lost: ({ method, path }) => method === 'POST' && path === BOOKINGS_PATH })
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect(await shown()).toEqual([NOT_KNOWN])
    await pass(ASK_AGAIN_MS - 100)
    expect(await shown()).toEqual([NOT_KNOWN])
    await pass(200)
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_AT_10}`])
    // It was only looked for: nothing was sent again, and no page asks about it any more.
    expect(server.booked()).toHaveLength(1)
    expect(unsentOf(ME)).toEqual([])
  })

  it('is looked for every 10 seconds for two minutes, then only a person goes on', async () => {
    await dropped()
    const before = asked()
    await pass(ASK_FOR_MS + 1000)
    expect(asked() - before).toBe(ASK_FOR_MS / ASK_AGAIN_MS)
    await pass(ASK_FOR_MS)
    expect(asked() - before).toBe(ASK_FOR_MS / ASK_AGAIN_MS)
    expect(await shown()).toEqual([NOT_KNOWN])
    expect(server.booked()).toHaveLength(1)
  })

  it('is looked for no more once Try again was pressed: that says how it ends', async () => {
    const app = await dropped()
    server.set({ book: undefined })
    await app.user.click(button('Try again'))
    await pass(0)
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_AT_10}`])
    const before = asked()
    await pass(ASK_AGAIN_MS * 2)
    expect(asked()).toBe(before)
  })

  it('says that you’re offline when the browser knows it, and what to do', async () => {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    await pass(HOLD_MS)
    await pass(0)
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | You're offline. Try again once you're back online: nothing is booked twice.`,
    ])
  })

  it('has two buttons: Try again, and Check Calendar, which lets it go', async () => {
    const app = await dropped()
    const message = document.querySelector<HTMLElement>('[data-sonner-toast]')
    if (!message) throw new Error('No message')
    expect(
      within(message)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Try again', 'Check Calendar'])
    await app.user.click(button('Check Calendar'))
    await pass(0)
    expect(await shown()).toEqual([])
    // The week of its time, read from Outlook again.
    expect(app.router.state.location).toMatchObject({
      pathname: '/calendar',
      search: '?week=2026-12-07',
    })
    expect(weekReads()).toEqual(['fresh=true'])
    // It sends nothing more, and no page asks about it again.
    expect(server.booked()).toHaveLength(1)
    expect(unsentOf(ME)).toEqual([])
    await closeTab(app)
    await pass(60_000)
    await started()
    expect(await shown()).toEqual([])
  })

  it('goes to Calendar from another page', async () => {
    const app = await dropped('/companies')
    await app.user.click(button('Check Calendar'))
    await pass(0)
    expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument()
    expect(app.router.state.location.search).toBe('?week=2026-12-07')
    expect(await shown()).toEqual([])
  })

  it('also when the server keeps it: it waits in Calendar, and other cards are free again', async () => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const app = await started('/companies')
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect((await shown())[0]).toMatch(/It waits in Calendar\.$/)
    await app.user.click(button('Check Calendar'))
    await pass(0)
    expect(await shown()).toEqual([])
    expect(app.router.state.location.pathname).toBe('/calendar')
    expect(window.localStorage.getItem(`calendar.unsent-bookings.${ME}`)).toBeNull()
  })

  it('a no to Try again is a reason, and never "Not booked yet.": the first may be there', async () => {
    const { user } = await dropped()
    const noEmail = 'Jo Sample has no email in HubSpot. Add it in HubSpot first.'
    server.set({ book: () => refused(409, 'guest_no_email', 'No email for the guest', noEmail) })
    await user.click(button('Try again'))
    await pass(1000)
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | No email for the guest. ${noEmail}`,
    ])
    // It still sends the very same booking, and the other card for it stays held back.
    expect(unsentOf(ME)).toMatchObject([{ state: 'going', sent: { kind: 'book' } }])
    server.set({ book: undefined })
    await user.click(button('Try again'))
    await pass(0)
    expect((await shown())[0]).toMatch(/^Booked\. The invite is on its way\./)
    const sent = server.booked()
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map((one) => JSON.stringify(one))).size).toBe(1)
    expect(unsentOf(ME)).toEqual([])
  })

  it.each([
    ['another no: the server still keeps it', 'guest_no_email', true],
    ['Outlook’s own no with no booking in it: it doesn’t', 'outlook_unavailable', false],
  ])('kept by the server, then %s', async (_name, code, waits) => {
    server.set({ book: () => outlookRefused(NEW_BOOKING_ID) })
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(0)
    expect((await shown())[0]).toMatch(/It waits in Calendar\.$/)
    server.set({ book: () => problem(409, code, 'The reason.', null) })
    await user.click(button('Try again'))
    await pass(0)
    const [message] = await shown()
    expect(message).toMatch(/^Not confirmed yet\./)
    expect(message).toContain('The reason.')
    expect(message?.endsWith('It waits in Calendar.')).toBe(waits)
  })

  it('a second press of Check Calendar, or one of Try again after it, does nothing', async () => {
    await dropped()
    const [look, again] = [button('Check Calendar'), button('Try again')]
    fireEvent.click(look)
    fireEvent.click(look)
    fireEvent.click(again)
    await pass(1000)
    expect(weekReads()).toEqual(['fresh=true'])
    expect(server.booked()).toHaveLength(1)
  })

  it('a keyboard keeps its place: the focus goes back to where it was', async () => {
    const { user } = await dropped()
    button('Wednesday at 10').focus()
    await user.keyboard('{Alt>}t{/Alt}')
    act(() => {
      button('Check Calendar').focus()
    })
    await user.keyboard('{Enter}')
    await pass(300)
    expect(button('Wednesday at 10')).toHaveFocus()
  })

  it('is asked about for a week from the press, however often a page has asked', async () => {
    let app = await dropped()
    const visits: number[] = []
    for (let day = 1; day <= 8; day += 1) {
      await closeTab(app)
      await pass(DAY_MS)
      app = await started()
      visits.push((await shown()).length)
    }
    expect(visits).toEqual([1, 1, 1, 1, 1, 1, 0, 0])
  })
})

describe('a closed tab', () => {
  it('sends nothing, and the next page offers it once, with everything typed and its key', async () => {
    const app = await started()
    await openCard(app.user)
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Title'), {
      target: { value: 'Floor plans' },
    })
    await pass(500)
    await app.user.click(inCard('Book it'))
    const [kept] = unsentOf(ME)
    await pass(2000)
    await closeTab(app)
    await pass(HOLD_MS * 2)
    expect(server.booked()).toEqual([])

    const next = await started('/companies')
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
    await next.user.click(button('Open'))
    await pass(500)
    const back = screen.getByRole('dialog')
    expect(within(back).getByLabelText('Title')).toHaveValue('Floor plans')
    expect(within(back).getByLabelText('Time')).toHaveValue('10:00')
    expect(back.querySelector('[data-slot="booking-reason"]')).toBeNull()
    await next.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    expect(server.booked()[0]).toMatchObject({ send_key: kept?.key, title: 'Floor plans' })
  })

  it('is offered once: a page after that says nothing', async () => {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await closeTab(app)
    await pass(HOLD_MS * 2)
    const next = await started()
    expect(await shown()).toHaveLength(1)
    await closeTab(next)
    await pass(1000)
    await started()
    expect(await shown()).toEqual([])
    expect(server.booked()).toEqual([])
  })

  it('is offered only once its 5 seconds are over', async () => {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(1000)
    await closeTab(app)
    await started()
    expect(await shown()).toEqual([])
    await pass(4000)
    expect(await shown()).toEqual([])
    await pass(2500)
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
  })

  it('that closed while it was sent is asked about, under the same key', async () => {
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await closeTab(app)
    server.set({ book: undefined })
    await pass(3000)
    const next = await started()
    expect(await shown()).toEqual([
      `Not confirmed yet. | Northwind, ${WED_AT_10} | Contour didn't hear back. You can try again: nothing is booked twice.`,
    ])
    await next.user.click(button('Try again'))
    await pass(0)
    expect((await shown())[0]).toMatch(/^Booked\. The invite is on its way\./)
    const keys = server.booked().map((body) => body.send_key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
  })

  it('that closed while it was sent is "Booked." when my own list has it: nobody is asked', async () => {
    server.set({ lost: ({ path }) => path.endsWith('/bookings') })
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await closeTab(app)
    server.set({ lost: () => false })
    await pass(3000)
    await started()
    expect(await shown()).toEqual([`Booked. The invite is on its way. | Northwind, ${WED_AT_10}`])
    expect(server.booked()).toHaveLength(1)
    expect(server.bookings()).toHaveLength(2)
    expect(unsentOf(ME)).toEqual([])
  })

  it('is offered by a tab once it is looked at, never in the background', async () => {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await closeTab(app)
    await pass(HOLD_MS * 2)
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await started()
    expect(await shown()).toEqual([])
    visible.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
  })

  it('kept in the browser’s own memory (Back) doesn’t send it late either', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    })
    await pass(HOLD_MS)
    expect(server.booked()).toEqual([])
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await pass(3000)
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
  })
})

describe('a card that came back (T1-6)', () => {
  /** Undo brought it back, and its title was changed in it. */
  async function back(): Promise<ReturnType<typeof renderApp>> {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await pass(1000)
    await app.user.click(button('Undo'))
    await pass(500)
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Title'), {
      target: { value: 'Test fit walk-through' },
    })
    await pass(500)
    return app
  }
  const OFFER = ["Your booking with Northwind wasn't sent."]

  it('is kept in this browser until it closes', async () => {
    const { user } = await back()
    expect(unsentOf(ME)).toMatchObject([
      { state: 'waiting', sent: null, fields: { title: 'Test fit walk-through' } },
    ])
    // No message beside the open card, however long it is there.
    await pass(2 * 60 * 60_000)
    expect(await shown()).toEqual([])
    await user.keyboard('{Escape}')
    await pass(1000)
    expect(theCard()).toBeNull()
    expect(unsentOf(ME)).toEqual([])
  })

  it('or until it is sent again, under the same key', async () => {
    const { user } = await back()
    const [kept] = unsentOf(ME)
    await user.click(inCard('Book it'))
    expect(unsentOf(ME)).toMatchObject([{ key: kept?.key, state: 'going' }])
    await pass(HOLD_MS)
    await pass(1000)
    expect(server.booked()).toMatchObject([{ send_key: kept?.key, title: 'Test fit walk-through' }])
    expect(unsentOf(ME)).toEqual([])
  })

  it('"Connect Outlook calendar" in it loses nothing: it is offered again after Microsoft', async () => {
    const left = vi.spyOn(outside, 'go').mockImplementation(() => undefined)
    const app = await started()
    await openCard(app.user)
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Title'), {
      target: { value: 'Test fit walk-through' },
    })
    await pass(500)
    // Microsoft ends the saved sign-in, which only the send finds out.
    server.set({
      book: () =>
        refused(409, 'outlook_reconnect', 'Outlook needs reconnecting', BOOKING_WORDS.connectAgain),
      clash: () => reconnectFirst(),
    })
    await app.user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(1000)
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(
      `Not booked yet. ${BOOKING_WORDS.connectAgain}`,
    )
    await app.user.click(inCard('Connect Outlook calendar'))
    await pass(0)
    expect(left).toHaveBeenCalledOnce()
    await closeTab(app)
    await pass(30_000)

    server.set({ book: undefined, clash: undefined })
    const { user } = await started()
    expect(await shown()).toEqual(OFFER)
    await user.click(button('Open'))
    await pass(500)
    expect(within(screen.getByRole('dialog')).getByLabelText('Title')).toHaveValue(
      'Test fit walk-through',
    )
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(server.booked()).toMatchObject([
      { title: 'Test fit walk-through' },
      { title: 'Test fit walk-through' },
    ])
    left.mockRestore()
  })

  it('a tab that closes with it open: the next page offers it as it was left', async () => {
    await closeTab(await back())
    await pass(3000)
    const { user } = await started()
    expect(await shown()).toEqual(OFFER)
    await user.click(button('Open'))
    await pass(500)
    expect(within(screen.getByRole('dialog')).getByLabelText('Title')).toHaveValue(
      'Test fit walk-through',
    )
  })
})

describe('two open tabs', () => {
  /** A second tab of this browser: it shares the storage, and has its own copy of the code. */
  async function otherTab(): Promise<typeof Kept> {
    vi.resetModules()
    return import('./unsent')
  }

  it('the other one never offers a booking that is still on its way here', async () => {
    const { user } = await started()
    await openCard(user)
    server.set({ book: () => new Promise(() => undefined) })
    await user.click(inCard('Book it'))
    const other = await otherTab()
    const offered = (): number => other.takeUnsent(ME, (one) => one.until <= Date.now()).length
    expect(offered()).toBe(0)
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    // It is being sent, and the server may take its time.
    expect(offered()).toBe(0)
    await pass(100_000)
    expect(offered()).toBe(0)
  })

  it('only one of them offers it, so it is booked once', async () => {
    const app = await started()
    await openCard(app.user)
    await app.user.click(inCard('Book it'))
    await closeTab(app)
    await pass(HOLD_MS * 2)
    const other = await otherTab()
    expect(other.takeUnsent(ME, () => true)).toHaveLength(1)
    await started()
    expect(await shown()).toEqual([])
  })

  it('one that slept through the 5 seconds lets go of what the other has offered', async () => {
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    const other = await otherTab()
    // The computer wakes an hour later: the other tab is looked at first.
    expect(other.takeUnsent(ME, () => true)).toHaveLength(1)
    await pass(HOLD_MS)
    expect(server.booked()).toEqual([])
    expect(await shown()).toEqual([])
  })
})

describe('whose it is', () => {
  const signedInAs = (id: string) => ({
    state: 'signed_in' as const,
    user: {
      ...SAMPLE_USER,
      id,
      role: 'staff' as const,
      apps: ['calendar'],
      features: ['calendar.book'],
    },
  })

  it('a sign-out in the 5 seconds stops it, and only that person is offered it again', async () => {
    const { user, queryClient } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), { state: 'signed_out', reason: null })
    })
    await pass(HOLD_MS * 2)
    expect(server.booked()).toEqual([])
    expect(await shown()).toEqual([])

    // A colleague signs in on the same computer.
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs('user-sam'))
    })
    await pass(5000)
    expect(await shown()).toEqual([])

    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs(ME))
    })
    await pass(5000)
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
    expect(server.booked()).toEqual([])
  })

  it('a sign-in that ran out by the time it goes keeps it for that person', async () => {
    server.set({ book: () => signedOut() })
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    // The server took nothing. The login page says the rest.
    expect(await shown()).toEqual([])
    expect(unsentOf(ME)).toMatchObject([{ name: 'Northwind', sent: null }])
  })

  it('one that nobody knows about stays so when the sign-in runs out on Try again', async () => {
    server.set({ book: () => Promise.reject(new TypeError('Failed to fetch')) })
    const { user } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    await pass(DRAWN_MS)
    server.set({ book: () => signedOut() })
    await user.click(button('Try again'))
    await pass(300)
    expect(await shown()).toEqual([])
    // It may be booked, so the next page never says that it wasn't sent.
    expect(unsentOf(ME)).toMatchObject([{ name: 'Northwind', sent: { kind: 'book' } }])
  })

  it.each(['staff', 'viewer'] as const)(
    'on a shared computer, what a colleague left goes after a week, as a %s opens a page',
    async (role) => {
      const app = await started()
      await openCard(app.user)
      await app.user.click(inCard('Book it'))
      await pass(1000)
      await closeTab(app)
      // It was Sam's, and Sam never signs in here again.
      const [mine, sams] = [ME, 'user-sam'].map((id) => `calendar.unsent-bookings.${id}`)
      window.localStorage.setItem(sams ?? '', window.localStorage.getItem(mine ?? '') ?? '')
      window.localStorage.removeItem(mine ?? '')
      server.set({ role })

      await pass(6 * DAY_MS)
      await closeTab(await started())
      expect(window.localStorage.getItem(sams ?? '')).toContain('Northwind')
      await pass(2 * DAY_MS)
      await started()
      expect(window.localStorage.getItem(sams ?? '')).toBeNull()
      expect(await shown()).toEqual([])
    },
  )

  it('a card that came back goes with the person who signs out', async () => {
    const { user, queryClient } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(1000)
    await user.click(button('Undo'))
    await pass(500)
    expect(theCard()).not.toBeNull()
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs('user-sam'))
    })
    await pass(5000)
    expect(theCard()).toBeNull()
    expect(await shown()).toEqual([])
    // It waits for them, and for nobody else.
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs(ME))
    })
    await pass(5000)
    expect(await shown()).toEqual(["Your booking with Northwind wasn't sent."])
  })

  it('one that was on its way when they signed out is followed to its end, and never said to another', async () => {
    let answer: (booking: ReturnType<typeof bookingOut>) => void = () => undefined
    server.set({
      book: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    })
    const { user, queryClient } = await started()
    await openCard(user)
    await user.click(inCard('Book it'))
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs('user-sam'))
    })
    expect(unsentOf(ME)).toHaveLength(1)
    answer(bookingOut())
    await pass(300)
    expect(await shown()).toEqual([])
    // Booked: there is nothing to offer them again.
    expect(unsentOf(ME)).toEqual([])
  })
})
