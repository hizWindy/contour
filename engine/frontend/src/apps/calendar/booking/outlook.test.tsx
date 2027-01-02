/**
 * A card that doesn't wait for Outlook (PLAN-V41 T1-3, choice 7), with an Outlook that takes 2
 * seconds: the card is ready at once, nothing on it locks, and what my calendar says shows under
 * When as it comes, or beside Undo when it comes after the press. The clock moves only when a test
 * says so: it is Tuesday 8 December 2026, 10:15 am in Melbourne.
 *
 * Made-up names only: Northwind, Jo Sample and Sam Sample.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bookingKeys, type ClashCheck, type ClashIn } from '@/api/hooks/bookings'
import { calendarKeys } from '@/api/hooks/calendar'
import { HOLD_MS } from '@/lib/hold'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { refused, sentTo } from '../fake-server'
import { connectionOut, NOW } from '../fixtures'
import { bookingServer, FREE_TIMES_PATH, forgetBookings, type BookingServer } from './fake-server'
import {
  BOOKING_ID,
  BOOKING_WORDS,
  clashOut,
  REVIEW_CLASH,
  draftFor,
  draftOut,
  freeTimesOut,
  JO,
  NORTHWIND_BOOKING,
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
import { pass } from './pass'
import type { BookingStart } from './start'

/** How long this Outlook takes to answer. */
const OUTLOOK_MS = 2000
const ASKED_AFTER_MS = 250

/** From call prep: the company, the person on the call and the free time that was pressed. */
const WITH_JO: BookingStart = {
  source: 'call_prep',
  companyId: '9001',
  companyName: 'Northwind',
  contactId: JO.id,
  who: JO.name,
  startsAt: WED_10,
  minutes: 60,
  placeKind: 'their_office',
}
/** Another client, at the same free time. */
const WITH_SAM: BookingStart = {
  ...WITH_JO,
  companyId: '9003',
  companyName: 'Sample Labs',
  contactId: SAM.id,
  who: SAM.name,
}
const A_MOVE: BookingStart = { source: 'calendar', bookingId: BOOKING_ID }
const EMPTY: BookingStart = { source: 'calendar' }

let server: BookingServer

/** My calendar, as slowly as Outlook answers: the design review is Wednesday at 10:30. */
async function slowCalendar(body: ClashIn): Promise<ClashCheck> {
  await new Promise((resolve) => setTimeout(resolve, OUTLOOK_MS))
  return body.starts_at === WED_10 ? clashOut([REVIEW_CLASH]) : clashOut()
}

function renderPage() {
  const result = renderWithProviders(
    <InFrame>
      <Opener name="With Jo" start={WITH_JO} />
      <Opener name="With Sam" start={WITH_SAM} />
      <Opener name="Move Northwind" start={A_MOVE} />
      <Opener name="Any time" start={EMPTY} />
    </InFrame>,
    { route: '/calendar' },
  )
  return result
}

type User = ReturnType<typeof renderPage>['user']

/** Opens the card. The draft is here, and my calendar is being asked. */
async function openCard(user: User, name: string): Promise<void> {
  await user.click(screen.getByRole('button', { name }))
  await pass(0)
  await pass(0)
}

/** What comes is on the screen a moment later: it is read, and then drawn. */
const DRAWN_MS = 50
/** Outlook's answer, drawn. */
const ANSWERED_MS = OUTLOOK_MS + DRAWN_MS

const card = (): HTMLElement => screen.getByRole('dialog')
const button = (name: string | RegExp): HTMLElement => within(card()).getByRole('button', { name })
/** What the card says of my calendar. */
const calendarSays = (): string =>
  card().querySelector('[data-slot="booking-calendar"]')?.textContent ?? ''
const message = (): string =>
  // "10:00 am" has a space that never breaks.
  (
    document.querySelector('[data-sonner-toast]:not([data-removed="true"])')?.textContent ?? ''
  ).replaceAll('\u00a0', ' ')

function pick(day: string, time: string): void {
  fireEvent.change(within(card()).getByLabelText('Day'), { target: { value: day } })
  fireEvent.change(within(card()).getByLabelText('Time'), { target: { value: time } })
}

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  forgetBookings()
  server = bookingServer({
    draft: (body) =>
      draftFor(body, { contact: body.contact_id === JO.id || body.booking_id ? JO : null }),
    clash: slowCalendar,
    bookings: [NORTHWIND_BOOKING],
  })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('with an Outlook that takes 2 seconds', () => {
  it('the card is ready at once, and the clash shows under When as it arrives', async () => {
    const { user } = renderPage()
    await user.click(screen.getByRole('button', { name: 'With Jo' }))
    // From the first paint: who, and the button.
    expect(within(card()).getByText('Jo Sample')).toBeVisible()
    expect(button(/^Book it/)).toBeEnabled()
    await pass(0)
    await pass(0)
    // The draft is here: the email, the day and the time. Outlook hasn't answered.
    expect(within(card()).getByText(/jo\.sample@northwind\.example/)).toBeVisible()
    expect(within(card()).getByLabelText('Time')).toHaveValue('10:00')
    expect(button(/^Book it/)).toBeEnabled()
    expect(calendarSays()).toBe('Checking your calendar.')
    expect(server.clashes()).toEqual([
      { starts_at: WED_10, ends_at: WED_11, place_kind: 'their_office' },
    ])
    await pass(OUTLOOK_MS - DRAWN_MS)
    expect(calendarSays()).toBe('Checking your calendar.')
    await pass(2 * DRAWN_MS)
    expect(calendarSays()).toBe(
      'You have another meeting at 10:30 am. Design review. You can still book it.',
    )
    // A clash never stops a booking.
    expect(button(/^Book it/)).toBeEnabled()
  })

  it('a new time or place never turns "Book it" off', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    const everyMoment = async (): Promise<void> => {
      for (let at = 0; at < OUTLOOK_MS + 2 * ASKED_AFTER_MS; at += 50) {
        expect(button(/^Book it/)).toBeEnabled()
        await pass(50)
      }
    }
    pick('2026-12-10', '14:00')
    await everyMoment()
    expect(calendarSays()).toBe('Free in your Outlook.')
    await user.click(within(card()).getByRole('radio', { name: 'Online' }))
    await everyMoment()
    expect(calendarSays()).toBe('Free in your Outlook.')
  })

  it('asks a quarter of a second after the last change, once, for the draft’s own times', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(OUTLOOK_MS)
    expect(server.clashes()).toHaveLength(1)
    pick('2026-12-10', '13:00')
    await pass(ASKED_AFTER_MS - 50)
    pick('2026-12-10', '14:00')
    await pass(ASKED_AFTER_MS - 1)
    expect(server.clashes()).toHaveLength(1)
    await pass(1)
    expect(server.clashes().slice(1)).toEqual([
      { starts_at: THU_2, ends_at: THU_3, place_kind: 'their_office' },
    ])
    // A new place keeps the times: it is asked about in the same way, with no wait for the draft.
    await pass(OUTLOOK_MS)
    server.set({ draft: () => new Promise(() => undefined) })
    await user.click(within(card()).getByRole('radio', { name: 'Online' }))
    expect(calendarSays()).toBe('Checking your calendar.')
    await pass(ASKED_AFTER_MS)
    expect(server.clashes().slice(2)).toEqual([
      { starts_at: THU_2, ends_at: THU_3, place_kind: 'online' },
    ])
  })

  it('never shows the last time’s clash for a new time', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(ANSWERED_MS)
    expect(calendarSays()).toMatch(/^You have another meeting at 10:30 am\./)
    pick('2026-12-10', '14:00')
    expect(calendarSays()).toBe('Checking your calendar.')
  })

  it('says nothing of my calendar while the card has no time', async () => {
    server.set({
      draft: draftOut({
        ready: false,
        contact: null,
        starts_at: null,
        ends_at: null,
        when_label: null,
        problems: [
          { code: 'day_missing', words: 'Which day? Pick the day.' },
          { code: 'time_missing', words: 'What time? Pick the time.' },
        ],
      }),
    })
    const { user } = renderPage()
    await openCard(user, 'Any time')
    await pass(OUTLOOK_MS)
    expect(calendarSays()).toBe('')
    expect(server.clashes()).toEqual([])
    expect(button(/^Book it/)).toBeDisabled()
  })
})

describe('a move', () => {
  it('asks with its own booking, so it never clashes with itself', async () => {
    const { user } = renderPage()
    await openCard(user, 'Move Northwind')
    pick('2026-12-09', '10:00')
    await pass(ASKED_AFTER_MS)
    expect(server.clashes().length).toBeGreaterThan(0)
    expect(server.clashes().every((one) => one.booking_id === BOOKING_ID)).toBe(true)
    await user.click(button(/^Move it/))
    await pass(OUTLOOK_MS)
    // The store asks the same question: the answer on its way is used, and nothing asks twice.
    expect(server.clashes().filter((one) => one.starts_at === WED_10)).toHaveLength(1)
  })
})

describe('a clash that arrives after the press', () => {
  it('shows in the message, next to Undo, and stays to the end', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(UNDO_GUARD_MS)
    await user.click(button(/^Book it/))
    await pass(1000)
    expect(message()).toContain(`Booking Northwind, ${whenLabel(WED_10)}`)
    expect(message()).not.toContain('another meeting')
    await pass(OUTLOOK_MS - 1000)
    // With the sign it has on the card: never by its colour alone.
    const clash = screen.getByText('You have another meeting at 10:30 am.')
    expect(clash.parentElement?.querySelector('svg')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
    // The card had asked already: the answer is the one that was on its way.
    expect(server.clashes()).toHaveLength(1)
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    await pass(DRAWN_MS)
    expect(message()).toContain('Booked. The invite is on its way.')
    expect(message()).toContain('You have another meeting at 10:30 am.')
  })

  it('is about the time that is sent, when it was changed just before the press', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(OUTLOOK_MS)
    server.set({
      clash: (body) =>
        clashOut(body.starts_at === THU_2 ? [{ ...REVIEW_CLASH, starts_at: THU_2 }] : []),
    })
    pick('2026-12-10', '14:00')
    await user.click(button(/^Book it/))
    await pass(300)
    expect(server.clashes().at(-1)).toMatchObject({ starts_at: THU_2 })
    expect(message()).toContain('You have another meeting at 2:00 pm.')
  })

  it('isn’t said again when the card had shown it', async () => {
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(ANSWERED_MS)
    expect(calendarSays()).toMatch(/^You have another meeting at 10:30 am\./)
    await user.click(button(/^Book it/))
    await pass(HOLD_MS)
    await pass(DRAWN_MS)
    expect(message()).toContain('Booked. The invite is on its way.')
    expect(message()).not.toContain('another meeting')
    expect(server.booked()).toHaveLength(1)
  })

  it('never waits for it: with no answer in the 5 seconds the booking goes', async () => {
    server.set({ clash: () => new Promise(() => undefined) })
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(UNDO_GUARD_MS)
    await user.click(button(/^Book it/))
    await pass(HOLD_MS)
    expect(server.booked()).toHaveLength(1)
    await pass(DRAWN_MS)
    expect(message()).toContain('Booked. The invite is on its way.')
  })
})

describe('while another booking of mine is on its way (T1-6)', () => {
  /** The free times that the card offers, as they read. */
  const offered = (): string[] =>
    [...card().querySelectorAll('[data-slot="booking-free-times"] button')].map(
      (time) => time.textContent,
    )
  const NORTHWIND_THEN = "You're booking Northwind at 10:00 am. You can still book this."

  /** Northwind is pressed for Wednesday at 10:00, and the next card is open at the same time. */
  async function next(): Promise<User> {
    server.set({
      clash: clashOut(),
      draft: (body) =>
        draftFor(
          body,
          body.contact_id === SAM.id
            ? { company: { id: '9003', name: 'Sample Labs' }, contact: SAM }
            : { contact: JO },
        ),
    })
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(UNDO_GUARD_MS)
    expect(offered()).toHaveLength(3)
    await user.click(button(/^Book it/))
    await pass(UNDO_GUARD_MS)
    await openCard(user, 'With Sam')
    await pass(UNDO_GUARD_MS)
    return user
  }

  it('its time isn’t offered, and the card says so when it is picked. It can still be booked', async () => {
    const user = await next()
    expect(offered()).toEqual([whenLabel(THU_2), 'Fri 11 Dec, 9:30 am'])
    expect(calendarSays()).toBe(NORTHWIND_THEN)
    expect(card().querySelector('[data-slot="booking-calendar"]')).toHaveAttribute(
      'data-look',
      'clash',
    )
    expect(button(/^Book it/)).toBeEnabled()
    await user.click(button(/^Book it/))
    await pass(HOLD_MS)
    await pass(DRAWN_MS)
    expect(server.booked().map((body) => body.contact_id)).toEqual([JO.id, SAM.id])
    // The card had said it, so the message doesn't.
    expect(message()).not.toContain("You're booking")
  })

  it('a part of it counts too, and another time is free', async () => {
    await next()
    pick('2026-12-09', '10:30')
    await pass(500)
    expect(calendarSays()).toBe(NORTHWIND_THEN)
    pick('2026-12-09', '11:00')
    await pass(500)
    expect(calendarSays()).toBe('Free in your Outlook.')
  })

  it('once it is undone its time is free again, and offered', async () => {
    const user = await next()
    await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
    await pass(DRAWN_MS)
    // Northwind's card is back, over this one.
    const [sams] = document.querySelectorAll('[data-slot="booking-flow"]')
    expect(sams?.querySelector('[data-slot="booking-calendar"]')).toHaveTextContent(
      'Free in your Outlook.',
    )
    expect(sams?.querySelectorAll('[data-slot="booking-free-times"] button')).toHaveLength(3)
  })

  it('once it is booked the card says so, with no moment of "Free in your Outlook."', async () => {
    await next()
    expect(calendarSays()).toBe(NORTHWIND_THEN)
    const line = card().querySelector('[data-slot="booking-calendar"]')
    const said = new Set<string>()
    const watching = new MutationObserver(() => said.add(line?.textContent ?? ''))
    if (line) watching.observe(line, { childList: true, subtree: true, characterData: true })
    // My calendar is read again after the booking, and takes its time.
    const mine = clashOut([
      { title: 'Contour and Northwind', starts_at: WED_10, ends_at: WED_11, travel: false },
    ])
    server.set({
      clash: async () => {
        await new Promise((resolve) => setTimeout(resolve, OUTLOOK_MS))
        return mine
      },
    })
    await pass(HOLD_MS)
    await pass(ANSWERED_MS)
    watching.disconnect()
    expect(calendarSays()).toBe(
      'You have another meeting at 10:00 am. Contour and Northwind. You can still book it.',
    )
    expect([...said]).not.toContain('Free in your Outlook.')
  })

  it('a card that is pressed before it says so: the message does, next to Undo', async () => {
    const user = await next()
    pick('2026-12-10', '14:00')
    await pass(500)
    pick('2026-12-09', '10:00')
    await user.click(button(/^Book it/))
    await pass(300)
    expect(message()).toContain("You're booking Northwind at 10:00 am.")
  })
})

describe('Outlook must be connected again', () => {
  it('the card says so at its top with the way to, and "Book it" is off', async () => {
    server.set({ clash: reconnectFirst() })
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(DRAWN_MS)
    expect(within(card()).getByText(BOOKING_WORDS.connectAgain)).toBeVisible()
    expect(button('Connect Outlook calendar')).toBeVisible()
    expect(button(/^Book it/)).toBeDisabled()
    // Said once: neither the calendar's line nor the free times say it again.
    expect(calendarSays()).toBe('')
    expect(within(card()).queryByText('Or pick a free time')).toBeNull()
  })

  it('found after the press, it brings the card back with the reason, and nothing is sent', async () => {
    server.set({
      clash: async () => {
        await new Promise((resolve) => setTimeout(resolve, OUTLOOK_MS))
        return reconnectFirst()
      },
    })
    const { user } = renderPage()
    await openCard(user, 'With Jo')
    await pass(UNDO_GUARD_MS)
    await user.click(button(/^Book it/))
    await pass(OUTLOOK_MS)
    expect(within(card()).getByRole('alert')).toHaveTextContent(
      `Not booked yet. ${BOOKING_WORDS.connectAgain}`,
    )
    expect(button('Connect Outlook calendar')).toBeVisible()
    expect(within(card()).getAllByText(new RegExp(BOOKING_WORDS.connectAgain))).toHaveLength(1)
    await pass(HOLD_MS * 2)
    expect(server.booked()).toEqual([])
  })
})

it('Outlook didn’t answer: the card says so, and still books', async () => {
  server.set({
    clash: () => refused(503, 'outlook_unavailable', "Outlook can't be reached", 'Try again.'),
  })
  const { user } = renderPage()
  await openCard(user, 'With Jo')
  await pass(UNDO_GUARD_MS)
  expect(calendarSays()).toBe("Outlook didn't answer, so your calendar wasn't checked.")
  // The server had asked Outlook again already, so the website asks once.
  expect(server.clashes()).toHaveLength(1)
  await user.click(button(/^Book it/))
  await pass(HOLD_MS)
  expect(server.booked()).toHaveLength(1)
  expect(message()).not.toContain("wasn't checked")
})

describe('my free times', () => {
  it('are asked for as the card opens, not after the first check, and once', async () => {
    server.set({ draft: () => new Promise(() => undefined) })
    const { user } = renderPage()
    await openCard(user, 'Any time')
    expect(sentTo(server, 'GET', FREE_TIMES_PATH)).toHaveLength(1)
    expect(button('Wed 9 Dec, 10:00 am')).toBeVisible()
  })

  it('aren’t asked for again by the first check, whose length is the one in Settings', async () => {
    const { user } = renderPage()
    await openCard(user, 'Any time')
    await pass(1000)
    expect(server.drafts().length).toBeGreaterThan(0)
    expect(sentTo(server, 'GET', FREE_TIMES_PATH)).toHaveLength(1)
  })

  it('of a move wait for its meeting’s own length', async () => {
    server.set({ draft: (body) => draftFor(body, { minutes: 90 }) })
    const { user } = renderPage()
    await openCard(user, 'Move Northwind')
    expect(
      sentTo(server, 'GET', FREE_TIMES_PATH).map((call) => call.search.get('minutes')),
    ).toEqual(['90'])
  })

  it('aren’t asked for while my Outlook isn’t connected', async () => {
    server.set({
      draft: draftOut({
        state: 'not_connected',
        ready: false,
        problems: [{ code: 'outlook_not_connected', words: BOOKING_WORDS.connectFirst }],
      }),
    })
    const { user, queryClient } = renderPage()
    // The frame read it as the page opened.
    queryClient.setQueryData(calendarKeys.connection(), connectionOut({ state: 'not_connected' }))
    await openCard(user, 'Any time')
    expect(sentTo(server, 'GET', FREE_TIMES_PATH)).toEqual([])
    expect(server.clashes()).toEqual([])
    expect(within(card()).queryByText('Or pick a free time')).toBeNull()
  })

  it('that call prep has read already are on the card at once, with no second read', async () => {
    const { user, queryClient } = renderPage()
    queryClient.setQueryData(bookingKeys.freeTimes(60, 'their_office'), freeTimesOut())
    server.set({ draft: () => new Promise(() => undefined) })
    await user.click(screen.getByRole('button', { name: 'With Jo' }))
    expect(button('Thu 10 Dec, 2:00 pm')).toBeVisible()
    await pass(0)
    expect(sentTo(server, 'GET', FREE_TIMES_PATH)).toEqual([])
  })
})
