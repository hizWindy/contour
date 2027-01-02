/**
 * "Booked, but Outlook gave no Teams link." (PLAN-V41 T2-8, choice 23), from the press of "Book it"
 * to the end of its message, with the real card, Calendar's part of the frame and the fake backend:
 *
 * - **It is booked,** once, and the message says what is missing, with the way to add it.
 * - **It waits to be used,** long after any other message has gone.
 * - **It never outlives what it says:** it goes once the meeting has its link, moved or was called
 *   off, and nobody else who signs in on this computer sees it.
 *
 * The clock moves only when a test says so: it is Tuesday 8 December 2026, 10:15 am in Melbourne.
 * Made-up names only: Northwind and Jo Sample.
 */
import { act, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Booking } from '@/api/hooks/bookings'
import { queryKeys } from '@/api/query'
import { HOLD_MS } from '@/lib/hold'
import { SAMPLE_USER } from '@/test/fake-auth'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { NOW } from '../fixtures'
import { bookingServer, forgetBookings, type BookingServer } from './fake-server'
import {
  bookingOut,
  draftFor,
  NEW_BOOKING_ID,
  NO_TEAMS_LINK,
  ON_TEAMS,
  THU_2,
  THU_3,
  WED_10,
  WED_LABEL,
} from './fixtures'
import { InFrame, Opener } from './in-frame'
import { labelOf, messageOf, type Message } from './message-words'
import { pass } from './pass'
import { meetingOf } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type { OnItsWay } from './way'

const START: BookingStart = {
  source: 'calendar',
  companyId: '9001',
  companyName: 'Northwind',
  startsAt: WED_10,
}
const SAID = 'Booked, but Outlook gave no Teams link. | Northwind, Wed 9 Dec, 10:00 am'
/** The toaster draws, and takes one away, a moment after it is told. */
const DRAWN_MS = 500
const MINUTE = 60_000

let server: BookingServer

/** Books Wednesday at 10, and waits for its end. */
async function book() {
  const { user, queryClient } = renderWithProviders(
    <InFrame>
      <Opener name="Open the card" start={START} />
    </InFrame>,
  )
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Open the card' }))
  await pass(DRAWN_MS)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Book it' }))
  await pass(HOLD_MS)
  await pass(DRAWN_MS)
  return { user, queryClient }
}

/** Each message on the screen: its title, then its lines. */
function messages(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')]
    .filter((one) => one.dataset.removed !== 'true')
    .map((one) =>
      [
        one.querySelector('[data-title]')?.textContent,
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

const toOutlook = (): HTMLElement => screen.getByRole('link', { name: /^Open in Outlook/ })

beforeEach(() => {
  startManualClock()
  vi.setSystemTime(new Date(NOW))
  asLaptop()
  forgetBookings()
  server = bookingServer({ draft: (body) => draftFor(body), book: bookingOut(NO_TEAMS_LINK) })
})

afterEach(() => {
  forgetBookings()
  toast.dismiss()
})

describe('the message', () => {
  it('says it, and waits with the way to Outlook, in a new tab', async () => {
    const { user } = await book()
    expect(messages()).toEqual([SAID])
    expect(toOutlook()).toHaveAttribute('href', bookingOut().outlook_link)
    expect(toOutlook()).toHaveAttribute('target', '_blank')
    expect(toOutlook()).toHaveAttribute('rel', 'noreferrer')
    await pass(10 * MINUTE)
    expect(messages()).toEqual([SAID])

    await user.click(toOutlook())
    await pass(DRAWN_MS)
    expect(messages()).toEqual([])
    expect(server.booked()).toHaveLength(1)
  })

  it('comes after Finish, when HubSpot’s half was missing too', async () => {
    server.set({
      book: bookingOut({ ...NO_TEAMS_LINK, needs_finish: true, hubspot_state: 'failed' }),
      finish: bookingOut(NO_TEAMS_LINK),
    })
    const { user } = await book()
    expect(messages()[0]).toMatch(/^Booked in Outlook\. HubSpot is still missing it\./)
    await user.click(screen.getByRole('button', { name: 'Finish' }))
    await pass(DRAWN_MS)
    expect(messages()).toEqual([SAID])
  })

  it('of a booking with its link is the usual one, and goes by itself', async () => {
    server.set({ book: bookingOut(ON_TEAMS) })
    await book()
    expect(messages()[0]).toMatch(/^Booked\. The invite is on its way\./)
    await pass(MINUTE)
    expect(messages()).toEqual([])
  })

  it.each<[string, Partial<Booking>]>([
    ['it has its link', ON_TEAMS],
    ['it was called off', { ...NO_TEAMS_LINK, status: 'cancelled' }],
    ['it moved', { ...NO_TEAMS_LINK, status: 'moved', starts_at: THU_2, ends_at: THU_3 }],
  ])('goes once %s', async (_name, now) => {
    const { queryClient } = await book()
    await pass(5 * MINUTE)
    expect(messages()).toEqual([SAID])
    act(() => {
      queryClient.setQueryData(['calendar', 'booking', NEW_BOOKING_ID], bookingOut(now))
    })
    await pass(DRAWN_MS)
    expect(messages()).toEqual([])
  })

  it.each([
    ['signs out', { state: 'signed_out' as const, reason: null, detail: null }],
    [
      'gives the computer to somebody else',
      { state: 'signed_in' as const, user: { ...SAMPLE_USER, id: 'user-sam', role: 'staff' } },
    ],
  ])('goes when the person %s, however late', async (_name, signIn) => {
    const { queryClient } = await book()
    await pass(5 * MINUTE)
    expect(messages()).toEqual([SAID])
    act(() => {
      queryClient.setQueryData(queryKeys.auth.me(), signIn)
    })
    await pass(DRAWN_MS)
    expect(messages()).toEqual([])
  })
})

describe('its words', () => {
  const CLASH = 'You have another meeting at 10:30 am.'
  const WHO = 'Northwind, Wed 9 Dec, 10:00 am'
  const way = (changes: Partial<OnItsWay>): OnItsWay => ({
    key: 'key-1',
    start: START,
    fields: fieldsFrom(START),
    moving: false,
    meeting: meetingOf(START, fieldsFrom(START)),
    phase: 'booked',
    name: 'Northwind',
    when: 'Wed 9 Dec, 10:00 am',
    check: null,
    clash: null,
    booking: bookingOut(NO_TEAMS_LINK),
    bookingId: NEW_BOOKING_ID,
    kept: false,
    repeated: false,
    why: null,
    ...changes,
  })
  const NOWHERE = { booking: bookingOut({ ...NO_TEAMS_LINK, outlook_link: null }) }

  it.each<[string, Partial<OnItsWay>, boolean, Partial<Message>]>([
    [
      'booked',
      { clash: CLASH },
      true,
      {
        tone: 'warning',
        title: 'Booked, but Outlook gave no Teams link.',
        lines: [WHO, CLASH],
        act: 'outlook',
        href: 'https://outlook.office.com/calendar/item/sample',
        stays: true,
        letsGo: true,
      },
    ],
    [
      'moved',
      { moving: true },
      true,
      { title: 'Moved, but Outlook gave no Teams link.', lines: [WHO], act: 'outlook' },
    ],
    [
      'booked by this key before: it says so, and what is missing',
      { repeated: true },
      true,
      {
        title: `This meeting with Northwind was already booked: ${WED_LABEL}. Nothing new was sent.`,
        lines: ['Outlook gave no Teams link. You can add one in Outlook.'],
        act: 'outlook',
      },
    ],
    [
      'with no page of its own in Outlook: Calendar has its brief',
      NOWHERE,
      false,
      { title: 'Booked, but Outlook gave no Teams link.', act: 'calendar', stays: true },
    ],
    [
      'the same on Calendar: with nothing to press, it never waits',
      NOWHERE,
      true,
      { act: null, stays: false },
    ],
  ])('%s', (_name, changes, onCalendar, expected) => {
    expect(messageOf(way(changes), onCalendar)).toMatchObject(expected)
  })

  it('name its button as the plan does', () => {
    expect(labelOf('outlook')).toBe('Open in Outlook')
  })
})
